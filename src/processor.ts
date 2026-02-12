import { Notice, TFile } from "obsidian";
import type RemarkableOcrPlugin from "./main";
import { ProcessingResult, ProcessedFileState, PdfFileInfo, LogEntry, SkipReason } from "./types";
import { scanFolder, getChangedFiles } from "./scanner";
import { processFile } from "./ocr-processor";
import { updateMarkdownFile } from "./markdown-writer";
import { classifyFile, classifyFileWithLlm, formatSkipReason } from "./classifier";
import { generateFolderMap, classifyDestination, moveFileWithAttachments } from "./filer";
import { writeProcessingLog } from "./log-writer";

export async function processAll(
	plugin: RemarkableOcrPlugin,
): Promise<ProcessingResult> {
	const { settings } = plugin;
	const result: ProcessingResult = {
		processed: 0,
		skipped: 0,
		errors: 0,
		totalInputTokens: 0,
		totalOutputTokens: 0,
	};

	if (!settings.anthropicApiKey) {
		new Notice("Remarkable OCR: Please set your Anthropic API key in settings.");
		return result;
	}

	const allFiles = await scanFolder(plugin.app.vault, settings.remarkableFolderPath, settings.excludeFolders);
	if (allFiles.length === 0) {
		new Notice(
			`Remarkable OCR: No PDF files found in "${settings.remarkableFolderPath}".`,
		);
		return result;
	}

	const changedFiles = getChangedFiles(allFiles, plugin.processedFiles);
	result.skipped = allFiles.length - changedFiles.length;

	if (changedFiles.length === 0) {
		new Notice("Remarkable OCR: All files are up to date.");
		return result;
	}

	// Pre-compute folder map once if auto-filing is enabled
	const folderMap = settings.enableAutoFiling
		? generateFolderMap(plugin.app.vault, [settings.remarkableFolderPath])
		: "";

	new Notice(
		`Remarkable OCR: Processing ${changedFiles.length} file(s)...`,
	);

	const logEntries: LogEntry[] = [];

	for (let i = 0; i < changedFiles.length; i++) {
		const file = changedFiles[i];
		const fileName = file.pdfPath.split("/").pop() ?? file.pdfPath;

		try {
			new Notice(
				`Remarkable OCR: Processing ${i + 1}/${changedFiles.length}: ${fileName}`,
			);

			const fileResult = await processSingleFile(plugin, file, folderMap);

			if (fileResult.skipped) {
				result.skipped++;
				logEntries.push({
					file: file.pdfPath,
					action: "skipped",
					reason: fileResult.skipReason
						? formatSkipReason(fileResult.skipReason, file, settings)
						: "unknown",
					inputTokens: fileResult.inputTokens,
					outputTokens: fileResult.outputTokens,
				});
			} else {
				result.processed++;
				logEntries.push({
					file: file.pdfPath,
					action: "processed",
					reason: "ocr_complete",
					contentType: fileResult.contentType,
					filedTo: fileResult.filedTo,
					inputTokens: fileResult.inputTokens,
					outputTokens: fileResult.outputTokens,
				});
			}
			result.totalInputTokens += fileResult.inputTokens;
			result.totalOutputTokens += fileResult.outputTokens;
		} catch (err) {
			result.errors++;
			const msg = err instanceof Error ? err.message : String(err);
			console.error(`Remarkable OCR: Error processing ${fileName}:`, err);
			new Notice(`Remarkable OCR: Error processing ${fileName}: ${msg}`);
			logEntries.push({
				file: file.pdfPath,
				action: "error",
				reason: msg,
				inputTokens: 0,
				outputTokens: 0,
			});
		}
	}

	await plugin.saveData({
		settings: plugin.settings,
		processedFiles: plugin.processedFiles,
	});

	if (settings.logFolderPath) {
		try {
			await writeProcessingLog(plugin.app.vault, settings.logFolderPath, logEntries);
		} catch (err) {
			console.error("Remarkable OCR: Failed to write processing log:", err);
		}
	}

	const summary = `Remarkable OCR: Done. ${result.processed} processed, ${result.skipped} skipped, ${result.errors} errors.`;
	new Notice(summary);
	console.log(summary, {
		inputTokens: result.totalInputTokens,
		outputTokens: result.totalOutputTokens,
	});

	return result;
}

interface SingleFileResult {
	skipped: boolean;
	skipReason?: SkipReason;
	contentType?: string;
	filedTo?: string;
	inputTokens: number;
	outputTokens: number;
}

async function processSingleFile(
	plugin: RemarkableOcrPlugin,
	file: PdfFileInfo,
	folderMap: string,
): Promise<SingleFileResult> {
	const { vault } = plugin.app;
	const { settings } = plugin;
	let totalInput = 0;
	let totalOutput = 0;

	// Stage 1: Classify
	const fastResult = classifyFile(file, settings);
	if (fastResult.decision === "skip") {
		plugin.processedFiles[file.pdfPath] = {
			path: file.pdfPath,
			mtimeMs: file.mtimeMs,
			size: file.size,
			processedAt: new Date().toISOString(),
			modelUsed: "",
			inputTokens: 0,
			outputTokens: 0,
			skipReason: fastResult.skipReason,
		};
		return { skipped: true, skipReason: fastResult.skipReason, inputTokens: 0, outputTokens: 0 };
	}

	const pdfFile = vault.getAbstractFileByPath(file.pdfPath);
	if (!(pdfFile instanceof TFile)) {
		throw new Error(`PDF file not found: ${file.pdfPath}`);
	}

	const pdfData = await vault.readBinary(pdfFile);

	// Optional LLM classification
	if (settings.enableLlmClassification) {
		const llmResult = await classifyFileWithLlm(
			settings.anthropicApiKey,
			settings.classificationModel,
			pdfData,
		);
		totalInput += llmResult.inputTokens;
		totalOutput += llmResult.outputTokens;

		if (llmResult.decision === "skip") {
			plugin.processedFiles[file.pdfPath] = {
				path: file.pdfPath,
				mtimeMs: file.mtimeMs,
				size: file.size,
				processedAt: new Date().toISOString(),
				modelUsed: settings.classificationModel,
				inputTokens: totalInput,
				outputTokens: totalOutput,
				skipReason: llmResult.skipReason,
			};
			return { skipped: true, skipReason: llmResult.skipReason, inputTokens: totalInput, outputTokens: totalOutput };
		}
	}

	// Stage 2: OCR (includes content type classification)
	const ocrResult = await processFile(
		settings.anthropicApiKey,
		settings.model,
		pdfData,
	);
	totalInput += ocrResult.inputTokens;
	totalOutput += ocrResult.outputTokens;

	// Stage 3: Write markdown (content-type-aware embed)
	let mdPath = file.mdPath;
	if (!mdPath) {
		const parts = file.pdfPath.split("/");
		if (parts.length >= 3 && parts[parts.length - 2] === "attachments") {
			// Default to Pattern B: .../Folder/attachments/Note.pdf → .../Folder/Note.md
			const basename = parts[parts.length - 1].replace(/\.pdf$/, "");
			mdPath = parts.slice(0, -2).join("/") + "/" + basename + ".md";
		} else {
			mdPath = file.pdfPath.replace(/\.pdf$/, ".md");
		}
	}

	await updateMarkdownFile(
		vault,
		mdPath,
		file.pdfPath,
		ocrResult.markdown,
		settings,
		ocrResult.contentType,
	);

	// Stage 4: Auto-file (optional)
	let filedTo: string | undefined;
	if (settings.enableAutoFiling && folderMap) {
		try {
			const title = mdPath.split("/").pop()?.replace(/\.md$/, "") ?? "";
			const filingResult = await classifyDestination(
				settings.anthropicApiKey,
				settings.filingModel,
				ocrResult.markdown,
				folderMap,
				title,
			);
			totalInput += filingResult.inputTokens;
			totalOutput += filingResult.outputTokens;

			const filingFolder =
				filingResult.targetFolder &&
				(filingResult.confidence === "high" || filingResult.confidence === "medium")
					? filingResult.targetFolder
					: settings.defaultFilingFolder;

			if (filingFolder) {
				const newMdPath = await moveFileWithAttachments(
					vault,
					mdPath,
					file.pdfPath,
					filingFolder,
				);
				filedTo = filingFolder;
				mdPath = newMdPath;
				console.log(
					`Remarkable OCR: Filed "${title}" to "${filingFolder}" (${filingResult.confidence}: ${filingResult.reasoning})`,
				);
			}
		} catch (err) {
			console.error("Remarkable OCR: Auto-filing error:", err);
		}
	}

	// Update state
	const state: ProcessedFileState = {
		path: file.pdfPath,
		mtimeMs: file.mtimeMs,
		size: file.size,
		processedAt: new Date().toISOString(),
		modelUsed: ocrResult.model,
		inputTokens: totalInput,
		outputTokens: totalOutput,
		contentType: ocrResult.contentType,
		filedTo,
	};
	plugin.processedFiles[file.pdfPath] = state;

	return { skipped: false, contentType: ocrResult.contentType, filedTo, inputTokens: totalInput, outputTokens: totalOutput };
}

export async function processCurrentFile(
	plugin: RemarkableOcrPlugin,
): Promise<void> {
	const activeFile = plugin.app.workspace.getActiveFile();
	if (!activeFile) {
		new Notice("Remarkable OCR: No active file.");
		return;
	}

	if (!plugin.settings.anthropicApiKey) {
		new Notice("Remarkable OCR: Please set your Anthropic API key in settings.");
		return;
	}

	let pdfPath: string | null = null;

	if (activeFile.extension === "md") {
		const stem = activeFile.basename;
		const parentPath = activeFile.parent?.path ?? "";

		// Pattern B: Folder/NoteName.md → Folder/attachments/NoteName.pdf
		const attachmentsPathB =
			parentPath === "" || parentPath === "/"
				? `attachments/${stem}.pdf`
				: `${parentPath}/attachments/${stem}.pdf`;
		// Pattern A: NoteName.md → NoteName/attachments/NoteName.pdf
		const attachmentsPathA =
			parentPath === "" || parentPath === "/"
				? `${stem}/attachments/${stem}.pdf`
				: `${parentPath}/${stem}/attachments/${stem}.pdf`;

		if (plugin.app.vault.getAbstractFileByPath(attachmentsPathB)) {
			pdfPath = attachmentsPathB;
		} else if (plugin.app.vault.getAbstractFileByPath(attachmentsPathA)) {
			pdfPath = attachmentsPathA;
		}
	} else if (activeFile.extension === "pdf") {
		pdfPath = activeFile.path;
	}

	if (!pdfPath) {
		new Notice("Remarkable OCR: Could not find a PDF associated with this file.");
		return;
	}

	const pdfFile = plugin.app.vault.getAbstractFileByPath(pdfPath);
	if (!(pdfFile instanceof TFile)) {
		new Notice(`Remarkable OCR: PDF not found: ${pdfPath}`);
		return;
	}

	const fileInfo: PdfFileInfo = {
		pdfPath,
		mdPath: activeFile.extension === "md" ? activeFile.path : null,
		mtimeMs: pdfFile.stat.mtime,
		size: pdfFile.stat.size,
	};

	new Notice(`Remarkable OCR: Processing ${pdfFile.basename}...`);

	const folderMap = plugin.settings.enableAutoFiling
		? generateFolderMap(plugin.app.vault, [plugin.settings.remarkableFolderPath])
		: "";

	try {
		await processSingleFile(plugin, fileInfo, folderMap);
		await plugin.saveData({
			settings: plugin.settings,
			processedFiles: plugin.processedFiles,
		});
		new Notice(`Remarkable OCR: Done processing ${pdfFile.basename}.`);
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		new Notice(`Remarkable OCR: Error: ${msg}`);
		console.error("Remarkable OCR:", err);
	}
}
