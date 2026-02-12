import { Plugin } from "obsidian";
import {
	RemarkableOcrSettings,
	DEFAULT_SETTINGS,
	ProcessedFileState,
	PluginData,
} from "./types";
import { RemarkableOcrSettingTab } from "./settings-tab";
import { processAll, processCurrentFile } from "./processor";

export default class RemarkableOcrPlugin extends Plugin {
	settings: RemarkableOcrSettings = DEFAULT_SETTINGS;
	processedFiles: Record<string, ProcessedFileState> = {};

	async onload() {
		await this.loadSettings();

		this.addSettingTab(new RemarkableOcrSettingTab(this.app, this));

		this.addCommand({
			id: "process-all",
			name: "Process all new/changed PDFs",
			callback: () => processAll(this),
		});

		this.addCommand({
			id: "process-current",
			name: "Process current file's PDF",
			callback: () => processCurrentFile(this),
		});

		this.addCommand({
			id: "reset-state",
			name: "Reset processing state",
			callback: async () => {
				this.processedFiles = {};
				await this.saveData({
					settings: this.settings,
					processedFiles: {},
				} satisfies PluginData);
			},
		});

		if (this.settings.autoProcessOnLoad) {
			// Delay to let the vault fully load
			this.app.workspace.onLayoutReady(() => {
				processAll(this);
			});
		}
	}

	async loadSettings() {
		const data: PluginData | null = await this.loadData();
		this.settings = Object.assign({}, DEFAULT_SETTINGS, data?.settings);
		this.processedFiles = data?.processedFiles ?? {};
	}

	async saveSettings() {
		await this.saveData({
			settings: this.settings,
			processedFiles: this.processedFiles,
		} satisfies PluginData);
	}
}
