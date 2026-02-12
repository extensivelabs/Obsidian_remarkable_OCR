import Anthropic from "@anthropic-ai/sdk";
import { PdfFileInfo, ClassificationResult, RemarkableOcrSettings, SkipReason } from "./types";
import { arrayBufferToBase64 } from "./ocr-processor";

const CLASSIFICATION_PROMPT = `Classify this PDF document into exactly one category based on its visual content.`;

const CLASSIFICATION_SCHEMA = {
	type: "object" as const,
	properties: {
		category: {
			type: "string" as const,
			enum: [
				"handwritten_note",
				"annotated_document",
				"printed_document",
				"drawing",
			],
			description: "handwritten_note = handwritten text/notes, annotated_document = printed doc with handwritten annotations, printed_document = fully typeset paper/book/article, drawing = primarily sketches with minimal text",
		},
	},
	required: ["category"] as const,
	additionalProperties: false as const,
};

export function classifyFile(
	fileInfo: PdfFileInfo,
	settings: RemarkableOcrSettings,
): ClassificationResult {
	if (fileInfo.frontmatter) {
		const fileType = fileInfo.frontmatter["file_type"];
		if (fileType === "pdf") {
			return { decision: "skip", skipReason: "file_type_pdf", inputTokens: 0, outputTokens: 0 };
		}

		const pageCount = fileInfo.frontmatter["page_count"];
		if (pageCount === 0) {
			return { decision: "skip", skipReason: "page_count_zero", inputTokens: 0, outputTokens: 0 };
		}
	}

	if (fileInfo.size > settings.maxPdfSizeKb * 1024) {
		return { decision: "skip", skipReason: "file_too_large", inputTokens: 0, outputTokens: 0 };
	}

	if (fileInfo.size < 1000) {
		return { decision: "skip", skipReason: "too_small", inputTokens: 0, outputTokens: 0 };
	}

	return { decision: "process", inputTokens: 0, outputTokens: 0 };
}

function formatSize(bytes: number): string {
	if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	return `${bytes} B`;
}

export function formatSkipReason(
	reason: SkipReason,
	fileInfo: PdfFileInfo,
	settings: RemarkableOcrSettings,
): string {
	switch (reason) {
		case "file_type_pdf":
			return `imported document (frontmatter file_type=pdf)`;
		case "page_count_zero":
			return `page_count=0 in frontmatter (likely a book), ${formatSize(fileInfo.size)}`;
		case "file_too_large":
			return `${formatSize(fileInfo.size)} exceeds ${formatSize(settings.maxPdfSizeKb * 1024)} limit`;
		case "too_small":
			return `${formatSize(fileInfo.size)} too small to contain content`;
		case "llm_classified_non_note":
			return `LLM classified as non-handwritten`;
	}
}

export async function classifyFileWithLlm(
	apiKey: string,
	model: string,
	pdfData: ArrayBuffer,
): Promise<ClassificationResult> {
	const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
	const base64 = arrayBufferToBase64(pdfData);

	try {
		const message = await client.messages.create({
			model,
			max_tokens: 128,
			messages: [
				{
					role: "user",
					content: [
						{
							type: "document",
							source: {
								type: "base64",
								media_type: "application/pdf",
								data: base64,
							},
						},
						{ type: "text", text: CLASSIFICATION_PROMPT },
					],
				},
			],
			output_config: {
				format: {
					type: "json_schema",
					schema: CLASSIFICATION_SCHEMA,
				},
			},
		});

		const textBlock = message.content.find(
			(block): block is Anthropic.TextBlock => block.type === "text",
		);
		const parsed = JSON.parse(textBlock?.text ?? "{}") as { category: string };

		if (parsed.category === "handwritten_note") {
			return {
				decision: "process",
				inputTokens: message.usage.input_tokens,
				outputTokens: message.usage.output_tokens,
			};
		}

		return {
			decision: "skip",
			skipReason: "llm_classified_non_note",
			inputTokens: message.usage.input_tokens,
			outputTokens: message.usage.output_tokens,
		};
	} catch (err) {
		console.error("Remarkable OCR: Classification LLM error, proceeding with OCR:", err);
		return { decision: "process", inputTokens: 0, outputTokens: 0 };
	}
}
