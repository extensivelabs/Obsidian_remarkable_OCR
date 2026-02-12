import Anthropic from "@anthropic-ai/sdk";
import { Vault, TFile, TFolder } from "obsidian";
import { FilingResult } from "./types";

const FILING_SYSTEM_PROMPT = `You are a note-filing assistant. Given a note's title and content, decide which folder in the vault it belongs to.

The vault uses the PARA method:
- "0 - Inbox" — unsorted, new items
- "1 - Projects" — active projects with deadlines
- "2 - Areas" — ongoing areas of responsibility
- "3 - Ressources" — reference material, topics of interest
- "4 - Archive" — completed or inactive items

Available folders:

{FOLDER_MAP}

Use an exact path from the folder list. When uncertain, prefer the most specific subfolder that fits.`;

const FILING_SCHEMA = {
	type: "object" as const,
	properties: {
		folder: {
			type: "string" as const,
			description: "Exact folder path from the available folders list",
		},
		confidence: {
			type: "string" as const,
			enum: ["high", "medium", "low"],
			description: "high = clearly belongs there, medium = reasonable guess, low = no clear match",
		},
		reasoning: {
			type: "string" as const,
			description: "One sentence explaining the filing decision",
		},
	},
	required: ["folder", "confidence", "reasoning"] as const,
	additionalProperties: false as const,
};

export function generateFolderMap(
	vault: Vault,
	excludeFolders: string[],
): string {
	const root = vault.getRoot();
	const lines: string[] = [];
	const exclude = new Set(excludeFolders.map((f) => f.toLowerCase()));

	for (const child of root.children) {
		if (!(child instanceof TFolder)) continue;
		if (child.name.startsWith(".")) continue;
		if (exclude.has(child.path.toLowerCase())) continue;

		lines.push(child.path + "/");
		for (const sub of child.children) {
			if (!(sub instanceof TFolder)) continue;
			if (sub.name.startsWith(".")) continue;
			lines.push("  " + sub.path + "/");
		}
	}

	return lines.join("\n");
}

export async function classifyDestination(
	apiKey: string,
	model: string,
	content: string,
	folderMap: string,
	title: string,
): Promise<FilingResult> {
	const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

	const truncated = content.length > 2000 ? content.slice(0, 2000) + "\n[...]" : content;
	const systemPrompt = FILING_SYSTEM_PROMPT.replace("{FOLDER_MAP}", folderMap);

	const message = await client.messages.create({
		model,
		max_tokens: 256,
		system: systemPrompt,
		messages: [
			{
				role: "user",
				content: `Title: ${title}\n\nContent:\n${truncated}`,
			},
		],
		output_config: {
			format: {
				type: "json_schema",
				schema: FILING_SCHEMA,
			},
		},
	});

	const textBlock = message.content.find(
		(block): block is Anthropic.TextBlock => block.type === "text",
	);

	const parsed = JSON.parse(textBlock?.text ?? "{}") as {
		folder: string;
		confidence: string;
		reasoning: string;
	};

	const confidence = (["high", "medium", "low"].includes(parsed.confidence)
		? parsed.confidence
		: "low") as FilingResult["confidence"];

	return {
		targetFolder: parsed.folder ?? "",
		confidence,
		reasoning: parsed.reasoning ?? "",
		inputTokens: message.usage.input_tokens,
		outputTokens: message.usage.output_tokens,
	};
}

export async function moveFileWithAttachments(
	vault: Vault,
	mdPath: string,
	pdfPath: string,
	targetFolder: string,
): Promise<string> {
	let target = vault.getAbstractFileByPath(targetFolder);
	if (!target) {
		await vault.createFolder(targetFolder);
		target = vault.getAbstractFileByPath(targetFolder);
	}
	if (!(target instanceof TFolder)) {
		throw new Error(`Target is not a folder: ${targetFolder}`);
	}

	const mdFile = vault.getAbstractFileByPath(mdPath);
	if (!(mdFile instanceof TFile)) {
		throw new Error(`Markdown file not found: ${mdPath}`);
	}

	const mdName = mdFile.name;
	const newMdPath = `${targetFolder}/${mdName}`;

	const pdfFile = vault.getAbstractFileByPath(pdfPath);
	if (pdfFile instanceof TFile) {
		const targetAttachments = `${targetFolder}/attachments`;
		if (!vault.getAbstractFileByPath(targetAttachments)) {
			await vault.createFolder(targetAttachments);
		}
		const newPdfPath = `${targetAttachments}/${pdfFile.name}`;
		await vault.rename(pdfFile, newPdfPath);
	}

	await vault.rename(mdFile, newMdPath);

	return newMdPath;
}
