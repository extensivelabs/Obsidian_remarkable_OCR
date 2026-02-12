import { Vault, TFile } from "obsidian";
import { ContentType, RemarkableOcrSettings } from "./types";

export async function updateMarkdownFile(
	vault: Vault,
	mdPath: string,
	pdfPath: string,
	ocrContent: string,
	settings: RemarkableOcrSettings,
	contentType: ContentType,
): Promise<void> {
	const file = vault.getAbstractFileByPath(mdPath);
	const now = new Date().toISOString().split("T")[0];
	const shouldEmbed = resolveEmbed(settings.keepPdfEmbed, contentType);

	if (file instanceof TFile) {
		const existing = await vault.read(file);
		const { frontmatter, body: _ } = parseFrontmatter(existing);

		frontmatter["ocr_processed"] = true;
		frontmatter["ocr_model"] = settings.model;
		frontmatter["ocr_date"] = now;
		frontmatter["ocr_content_type"] = contentType;

		let newBody = ocrContent;
		if (shouldEmbed) {
			const embedLink = buildEmbedLink(pdfPath, mdPath);
			newBody = `${ocrContent}\n\n![[${embedLink}]]`;
		}

		const content = buildFileContent(frontmatter, newBody);
		await vault.modify(file, content);
	} else {
		const pdfName = pdfPath.split("/").pop()?.replace(/\.pdf$/, "") ?? "Note";
		const frontmatter: Record<string, unknown> = {
			title: pdfName,
			ocr_processed: true,
			ocr_model: settings.model,
			ocr_date: now,
			ocr_content_type: contentType,
		};

		let body = ocrContent;
		if (shouldEmbed) {
			const embedLink = buildEmbedLink(pdfPath, mdPath);
			body = `${ocrContent}\n\n![[${embedLink}]]`;
		}

		const content = buildFileContent(frontmatter, body);
		await vault.create(mdPath, content);
	}
}

function resolveEmbed(globalKeepEmbed: boolean, contentType: ContentType): boolean {
	if (!globalKeepEmbed) return false;
	return contentType !== "text_only";
}

function buildEmbedLink(pdfPath: string, mdPath: string): string {
	return pdfPath.split("/").pop() ?? pdfPath;
}

export interface ParsedFile {
	frontmatter: Record<string, unknown>;
	body: string;
}

export function parseFrontmatter(content: string): ParsedFile {
	const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
	if (!match) {
		return { frontmatter: {}, body: content };
	}

	const fmBlock = match[1];
	const body = match[2];
	const frontmatter: Record<string, unknown> = {};

	for (const line of fmBlock.split("\n")) {
		const colonIdx = line.indexOf(":");
		if (colonIdx === -1) continue;
		const key = line.slice(0, colonIdx).trim();
		let value: unknown = line.slice(colonIdx + 1).trim();

		// Basic YAML value parsing
		if (value === "true") value = true;
		else if (value === "false") value = false;
		else if (value === "null" || value === "") value = null;
		else if (typeof value === "string" && /^-?\d+$/.test(value))
			value = parseInt(value, 10);
		else if (
			typeof value === "string" &&
			(/^['"].*['"]$/.test(value))
		)
			value = (value as string).slice(1, -1);

		if (key) frontmatter[key] = value;
	}

	return { frontmatter, body };
}

function buildFileContent(
	frontmatter: Record<string, unknown>,
	body: string,
): string {
	const fmLines = Object.entries(frontmatter)
		.filter(([, v]) => v !== null && v !== undefined)
		.map(([k, v]) => {
			if (typeof v === "string") return `${k}: "${v}"`;
			return `${k}: ${v}`;
		});

	return `---\n${fmLines.join("\n")}\n---\n\n${body}\n`;
}
