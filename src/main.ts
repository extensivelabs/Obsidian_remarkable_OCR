import { Plugin, TFile } from "obsidian";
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
	private debounceTimer: ReturnType<typeof setTimeout> | null = null;
	private processing = false;

	async onload() {
		await this.loadSettings();

		this.addSettingTab(new RemarkableOcrSettingTab(this.app, this));

		const statusBarItem = this.addStatusBarItem();
		statusBarItem.addClass("mod-clickable");
		statusBarItem.setText("OCR");
		statusBarItem.addEventListener("click", () => { void processAll(this); });

		this.addCommand({
			id: "process-all",
			name: "Process all new/changed PDFs",
			callback: () => { void processAll(this); },
		});

		this.addCommand({
			id: "process-current",
			name: "Process current file's PDF",
			callback: () => { void processCurrentFile(this); },
		});

		this.addCommand({
			id: "reset-state",
			name: "Reset processing state",
			callback: () => {
				this.processedFiles = {};
				void this.saveData({
					settings: this.settings,
					processedFiles: {},
				} satisfies PluginData);
			},
		});

		if (this.settings.autoProcessOnLoad) {
			this.registerWatchEvents();
		}
	}

	private registerWatchEvents() {
		const folderPath = this.settings.remarkableFolderPath;
		if (!folderPath) return;

		const folderPrefix = folderPath.endsWith("/") ? folderPath : folderPath + "/";

		const scheduleProcessing = (file: TFile) => {
			if (!file.path.startsWith(folderPrefix)) return;
			if (file.extension !== "pdf") return;
			if (this.debounceTimer) clearTimeout(this.debounceTimer);
			this.debounceTimer = setTimeout(() => {
				if (!this.processing) {
					this.processing = true;
					void processAll(this).finally(() => { this.processing = false; });
				}
			}, 10_000);
		};

		this.registerEvent(this.app.vault.on("create", (file) => {
			if (file instanceof TFile) scheduleProcessing(file);
		}));
		this.registerEvent(this.app.vault.on("modify", (file) => {
			if (file instanceof TFile) scheduleProcessing(file);
		}));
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
