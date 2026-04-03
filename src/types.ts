export type PdfEmbedMode = "never" | "smart" | "always";

export interface RemarkableOcrSettings {
	anthropicApiKey: string;
	model: string;
	remarkableFolderPath: string;
	pdfEmbedMode: PdfEmbedMode;
	autoProcessOnLoad: boolean;
	maxPdfSizeKb: number;
	excludeFolders: string[];
	logFolderPath: string;
	enableLlmClassification: boolean;
	classificationModel: string;
	enableAutoFiling: boolean;
	filingModel: string;
	defaultFilingFolder: string;
}

export const DEFAULT_SETTINGS: RemarkableOcrSettings = {
	anthropicApiKey: "",
	model: "claude-sonnet-4-6",
	remarkableFolderPath: "3 - Ressources/remarkable",
	pdfEmbedMode: "smart",
	autoProcessOnLoad: false,
	maxPdfSizeKb: 2048,
	excludeFolders: [],
	logFolderPath: "",
	enableLlmClassification: false,
	classificationModel: "claude-haiku-4-5",
	enableAutoFiling: false,
	filingModel: "claude-haiku-4-5",
	defaultFilingFolder: "0 - Inbox",
};

export type ContentType = "text_only" | "contains_diagrams" | "mixed";

export type SkipReason =
	| "file_type_pdf"
	| "file_too_large"
	| "page_count_zero"
	| "llm_classified_non_note"
	| "too_small";

export interface ClassificationResult {
	decision: "process" | "skip";
	skipReason?: SkipReason;
	inputTokens: number;
	outputTokens: number;
}

export interface FilingResult {
	targetFolder: string;
	confidence: "high" | "medium" | "low";
	reasoning: string;
	inputTokens: number;
	outputTokens: number;
}

export interface ProcessedFileState {
	path: string;
	mtimeMs: number;
	size: number;
	processedAt: string;
	modelUsed: string;
	inputTokens: number;
	outputTokens: number;
	contentType?: ContentType;
	filedTo?: string;
	skipReason?: SkipReason;
}

export interface PluginData {
	settings: RemarkableOcrSettings;
	processedFiles: Record<string, ProcessedFileState>;
}

export interface OcrResult {
	markdown: string;
	inputTokens: number;
	outputTokens: number;
	model: string;
	contentType: ContentType;
}

export interface LogEntry {
	file: string;
	action: "processed" | "skipped" | "error";
	reason: string;
	contentType?: ContentType;
	filedTo?: string;
	inputTokens: number;
	outputTokens: number;
}

export interface PdfFileInfo {
	pdfPath: string;
	mdPath: string | null;
	mtimeMs: number;
	size: number;
	frontmatter?: Record<string, unknown>;
}

export interface ProcessingResult {
	processed: number;
	skipped: number;
	errors: number;
	totalInputTokens: number;
	totalOutputTokens: number;
}
