import Anthropic from "@anthropic-ai/sdk";
import { ContentType, OcrResult } from "./types";

const SYSTEM_PROMPT = `Transcribe handwritten notes from a PDF into clean Markdown. The output will be stored in an Obsidian vault, so use standard Markdown formatting.

Preserve the original structure: headings (##), lists (- or 1.), emphasis (**bold**, *italic*).
Describe diagrams or sketches in [square brackets], e.g. [Diagram: flowchart of login process].
Mark illegible text with [unclear].
Do not add interpretation or commentary beyond what is written.

End your response with exactly one classification line:
CONTENT_TYPE: text_only|contains_diagrams|mixed

This classification determines whether the original PDF embed is kept alongside the transcription:
- text_only: all content is captured in the markdown, PDF embed not needed
- contains_diagrams: visual content that markdown cannot represent
- mixed: both significant text and diagrams`;

export async function processFile(
	apiKey: string,
	model: string,
	pdfData: ArrayBuffer,
): Promise<OcrResult> {
	const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

	const base64 = arrayBufferToBase64(pdfData);

	const message = await client.messages.create({
		model,
		max_tokens: 16384,
		system: SYSTEM_PROMPT,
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
					{
						type: "text",
						text: "Transcribe all handwritten text from this document.",
					},
				],
			},
		],
	});

	const textBlock = message.content.find(
		(block): block is Anthropic.TextBlock => block.type === "text",
	);

	const { markdown, contentType } = parseOcrResponse(textBlock?.text ?? "");

	return {
		markdown,
		contentType,
		inputTokens: message.usage.input_tokens,
		outputTokens: message.usage.output_tokens,
		model: message.model,
	};
}

function parseOcrResponse(raw: string): { markdown: string; contentType: ContentType } {
	const match = raw.match(/\nCONTENT_TYPE:\s*(text_only|contains_diagrams|mixed)\s*$/);
	if (match) {
		const contentType = match[1] as ContentType;
		const markdown = raw.slice(0, match.index).trimEnd();
		return { markdown, contentType };
	}
	return { markdown: raw, contentType: "mixed" };
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
	const bytes = new Uint8Array(buffer);
	let binary = "";
	for (let i = 0; i < bytes.byteLength; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary);
}
