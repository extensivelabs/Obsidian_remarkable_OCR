import { App, PluginSettingTab, Setting } from "obsidian";
import { FALLBACK_MODELS, fetchAvailableModels, type ModelOption } from "./models";
import type RemarkableOcrPlugin from "./main";
import { processAll } from "./processor";
import type { PdfEmbedMode } from "./types";

export class RemarkableOcrSettingTab extends PluginSettingTab {
	plugin: RemarkableOcrPlugin;
	private lastFetchedWithKey: string | null = null;
	private apiKeyFetchTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(app: App, plugin: RemarkableOcrPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Anthropic API key")
			.setDesc("Your Anthropic API key for Claude.")
			.addText((text) =>
				text
					.setPlaceholder("sk-ant-...")
					.setValue(this.plugin.settings.anthropicApiKey)
					.then((t) => (t.inputEl.type = "password"))
					.onChange(async (value) => {
						const keyChanged = value !== this.plugin.settings.anthropicApiKey;
						if (value !== this.plugin.settings.anthropicApiKey) {
							this.plugin.cachedModels = null;
							this.lastFetchedWithKey = null;
						}
						this.plugin.settings.anthropicApiKey = value;
						await this.plugin.saveSettings();
						if (keyChanged) {
							this.scheduleModelRefresh();
						}
					}),
			);

		this.addModelDropdown(
			new Setting(containerEl)
				.setName("OCR model")
				.setDesc("Claude model to use for transcription."),
			this.plugin.settings.model,
			async (value) => {
				this.plugin.settings.model = value;
				await this.plugin.saveSettings();
			},
		);

		new Setting(containerEl)
			.setName("Remarkable folder path")
			.setDesc("Vault-relative path to the remarkable sync folder.")
			.addText((text) =>
				text
					.setPlaceholder("3 - Ressources/remarkable")
					.setValue(this.plugin.settings.remarkableFolderPath)
					.onChange(async (value) => {
						this.plugin.settings.remarkableFolderPath = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Exclude folders")
			.setDesc(
				"Comma-separated vault-relative folder paths to skip during scanning. " +
				"Case-insensitive prefix match (e.g. '3 - Ressources/remarkable/Archive').",
			)
			.addText((text) =>
				text
					.setPlaceholder("path/to/folder1, path/to/folder2")
					.setValue(this.plugin.settings.excludeFolders.join(", "))
					.onChange(async (value) => {
						this.plugin.settings.excludeFolders = value
							.split(",")
							.map((s) => s.trim())
							.filter((s) => s.length > 0);
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Max PDF size (KB)")
			.setDesc("PDFs larger than this are skipped. Default 2048 = 2 MB.")
			.addText((text) =>
				text
					.setPlaceholder("2048")
					.setValue(String(this.plugin.settings.maxPdfSizeKb))
					.onChange(async (value) => {
						const num = parseInt(value, 10);
						if (!isNaN(num) && num > 0) {
							this.plugin.settings.maxPdfSizeKb = num;
							await this.plugin.saveSettings();
						}
					}),
			);

		new Setting(containerEl)
			.setName("PDF embed mode")
			.setDesc(
				"Controls when the original PDF is embedded at the bottom of transcribed notes. " +
				"Smart mode omits the embed when all content is text-only.",
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("smart", "Smart (omit for text-only)")
					.addOption("always", "Always keep")
					.addOption("never", "Never include")
					.setValue(this.plugin.settings.pdfEmbedMode)
					.onChange(async (value) => {
						this.plugin.settings.pdfEmbedMode = value as PdfEmbedMode;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Auto-process on load")
			.setDesc("Automatically scan and process new/changed PDFs when the plugin loads.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.autoProcessOnLoad)
					.onChange(async (value) => {
						this.plugin.settings.autoProcessOnLoad = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName("Classification").setHeading();

		new Setting(containerEl)
			.setName("LLM pre-classification")
			.setDesc(
				"Use an LLM to classify PDFs before OCR. " +
				"Without this, only frontmatter and file-size filtering is used.",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enableLlmClassification)
					.onChange(async (value) => {
						this.plugin.settings.enableLlmClassification = value;
						await this.plugin.saveSettings();
					}),
			);

		this.addModelDropdown(
			new Setting(containerEl)
				.setName("Classification model")
				.setDesc("Model used for pre-OCR classification (cheaper model recommended)."),
			this.plugin.settings.classificationModel,
			async (value) => {
				this.plugin.settings.classificationModel = value;
				await this.plugin.saveSettings();
			},
		);

		new Setting(containerEl).setName("Auto-filing").setHeading();

		new Setting(containerEl)
			.setName("Enable auto-filing")
			.setDesc(
				"After OCR, use an LLM to classify and move notes into the appropriate vault folder.",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enableAutoFiling)
					.onChange(async (value) => {
						this.plugin.settings.enableAutoFiling = value;
						await this.plugin.saveSettings();
					}),
			);

		this.addModelDropdown(
			new Setting(containerEl)
				.setName("Filing model")
				.setDesc("Model used for auto-filing classification."),
			this.plugin.settings.filingModel,
			async (value) => {
				this.plugin.settings.filingModel = value;
				await this.plugin.saveSettings();
			},
		);

		new Setting(containerEl)
			.setName("Default filing folder")
			.setDesc("Fallback folder when auto-filing confidence is low.")
			.addText((text) =>
				text
					.setPlaceholder("0 - Inbox")
					.setValue(this.plugin.settings.defaultFilingFolder)
					.onChange(async (value) => {
						this.plugin.settings.defaultFilingFolder = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName("Logging").setHeading();

		new Setting(containerEl)
			.setName("Log folder")
			.setDesc(
				"Vault-relative folder path for processing logs. " +
				"Leave empty to disable logging. Each run creates a timestamped markdown file.",
			)
			.addText((text) =>
				text
					.setPlaceholder("remarkable-logs")
					.setValue(this.plugin.settings.logFolderPath)
					.onChange(async (value) => {
						this.plugin.settings.logFolderPath = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName("Actions").setHeading();

		new Setting(containerEl)
			.setName("Process now")
			.setDesc("Scan the remarkable folder and process all new/changed PDFs.")
			.addButton((button) =>
				button.setButtonText("Process all").onClick(async () => {
					button.setDisabled(true);
					button.setButtonText("Processing...");
					try {
						await processAll(this.plugin);
					} finally {
						button.setDisabled(false);
						button.setButtonText("Process all");
						this.display();
					}
				}),
			);

		new Setting(containerEl)
			.setName("Reset processing state")
			.setDesc("Clear all processing state. Next run will re-process all PDFs.")
			.addButton((button) =>
				button
					.setButtonText("Reset state")
					.setWarning()
					.onClick(async () => {
						this.plugin.processedFiles = {};
						await this.plugin.saveData({
							settings: this.plugin.settings,
							processedFiles: {},
						});
						this.display();
					}),
			);

		const fileCount = Object.keys(this.plugin.processedFiles).length;
		if (fileCount > 0) {
			let totalInput = 0;
			let totalOutput = 0;
			let skippedCount = 0;
			for (const state of Object.values(this.plugin.processedFiles)) {
				totalInput += state.inputTokens;
				totalOutput += state.outputTokens;
				if (state.skipReason) skippedCount++;
			}

			new Setting(containerEl).setName("Processing stats").setHeading();
			containerEl.createEl("p", {
				text: `Files processed: ${fileCount - skippedCount}`,
			});
			containerEl.createEl("p", {
				text: `Files skipped (classified): ${skippedCount}`,
			});
			containerEl.createEl("p", {
				text: `Total input tokens: ${totalInput.toLocaleString()}`,
			});
			containerEl.createEl("p", {
				text: `Total output tokens: ${totalOutput.toLocaleString()}`,
			});
		}

		this.fetchModelsIfNeeded();
	}

	private addModelDropdown(
		setting: Setting,
		currentValue: string,
		onChange: (value: string) => Promise<void>,
	): void {
		setting.addDropdown((dropdown) => {
			for (const model of this.getModelOptions(currentValue)) {
				dropdown.addOption(model.id, model.name);
			}

			dropdown.setValue(currentValue).onChange(async (value) => {
				await onChange(value);
			});
		});
	}

	private getModelOptions(currentValue: string): ModelOption[] {
		const models = this.plugin.cachedModels ?? FALLBACK_MODELS;

		if (!currentValue || models.some((model) => model.id === currentValue)) {
			return models;
		}

		return [...models, { id: currentValue, name: currentValue }];
	}

	private fetchModelsIfNeeded(): void {
		const apiKey = this.plugin.settings.anthropicApiKey;
		if (!apiKey || apiKey === this.lastFetchedWithKey) return;

		this.lastFetchedWithKey = apiKey;
		void fetchAvailableModels(apiKey).then((models) => {
			this.plugin.cachedModels = models;
			this.display();
		});
	}

	private scheduleModelRefresh(): void {
		if (this.apiKeyFetchTimer) {
			clearTimeout(this.apiKeyFetchTimer);
		}

		this.apiKeyFetchTimer = setTimeout(() => {
			this.apiKeyFetchTimer = null;
			if (!this.plugin.settings.anthropicApiKey) {
				this.display();
				return;
			}

			this.fetchModelsIfNeeded();
		}, 300);
	}
}
