import { Vault, TFolder } from "obsidian";
import { LogEntry } from "./types";

export async function writeProcessingLog(
	vault: Vault,
	logFolder: string,
	entries: LogEntry[],
): Promise<void> {
	if (!logFolder || entries.length === 0) return;

	// Ensure the folder exists
	const existing = vault.getAbstractFileByPath(logFolder);
	if (!existing) {
		await vault.createFolder(logFolder);
	} else if (!(existing instanceof TFolder)) {
		return;
	}

	const now = new Date();
	const timestamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
	const fileName = `remarkable-ocr-${timestamp}.md`;
	const filePath = `${logFolder}/${fileName}`;

	const processed = entries.filter((e) => e.action === "processed").length;
	const skipped = entries.filter((e) => e.action === "skipped").length;
	const errors = entries.filter((e) => e.action === "error").length;
	const totalInput = entries.reduce((sum, e) => sum + e.inputTokens, 0);
	const totalOutput = entries.reduce((sum, e) => sum + e.outputTokens, 0);

	const lines: string[] = [
		"---",
		`run_timestamp: ${now.toISOString()}`,
		`processed: ${processed}`,
		`skipped: ${skipped}`,
		`errors: ${errors}`,
		`total_input_tokens: ${totalInput}`,
		`total_output_tokens: ${totalOutput}`,
		"---",
		"",
		"| File | Action | Reason | Content Type | Filed To | Tokens |",
		"|------|--------|--------|--------------|----------|--------|",
	];

	for (const entry of entries) {
		const file = entry.file.split("/").pop() ?? entry.file;
		const tokens = entry.inputTokens + entry.outputTokens > 0
			? `${entry.inputTokens} / ${entry.outputTokens}`
			: "-";
		lines.push(
			`| ${file} | ${entry.action} | ${entry.reason} | ${entry.contentType ?? "-"} | ${entry.filedTo ?? "-"} | ${tokens} |`,
		);
	}

	lines.push("");
	await vault.create(filePath, lines.join("\n"));
}
