import { Vault, TFile, TFolder } from "obsidian";
import { PdfFileInfo, ProcessedFileState } from "./types";
import { parseFrontmatter } from "./markdown-writer";

export async function scanFolder(
	vault: Vault,
	folderPath: string,
	excludeFolders: string[] = [],
): Promise<PdfFileInfo[]> {
	const folder = vault.getAbstractFileByPath(folderPath);
	if (!folder || !(folder instanceof TFolder)) {
		return [];
	}

	const excludeLower = excludeFolders.map((f) => f.toLowerCase());
	const pdfFiles: PdfFileInfo[] = [];
	await collectPdfs(vault, folder, pdfFiles, excludeLower);
	return pdfFiles;
}

async function collectPdfs(
	vault: Vault,
	folder: TFolder,
	results: PdfFileInfo[],
	excludeLower: string[],
): Promise<void> {
	for (const child of folder.children) {
		if (child instanceof TFolder) {
			const childLower = child.path.toLowerCase();
			if (excludeLower.some((ex) => childLower.startsWith(ex))) {
				continue;
			}
			await collectPdfs(vault, child, results, excludeLower);
		} else if (child instanceof TFile && child.extension === "pdf") {
			const mdPath = findCorrespondingMd(vault, child);
			const frontmatter = mdPath
				? await readFrontmatter(vault, mdPath)
				: undefined;
			results.push({
				pdfPath: child.path,
				mdPath,
				mtimeMs: child.stat.mtime,
				size: child.stat.size,
				frontmatter,
			});
		}
	}
}

async function readFrontmatter(
	vault: Vault,
	mdPath: string,
): Promise<Record<string, unknown> | undefined> {
	const file = vault.getAbstractFileByPath(mdPath);
	if (!(file instanceof TFile)) return undefined;
	const content = await vault.read(file);
	const { frontmatter } = parseFrontmatter(content);
	return Object.keys(frontmatter).length > 0 ? frontmatter : undefined;
}

/**
 * Find the .md file that corresponds to a PDF in an attachments/ folder.
 *
 * Two known reMarkable sync structures:
 *
 * Pattern A (folder-per-note):
 *   SomeNote.md
 *   SomeNote/attachments/SomeNote.pdf
 *   → md is at grandparent level: noteFolder + ".md"
 *
 * Pattern B (shared attachments folder):
 *   SomeFolder/SomeNote.md
 *   SomeFolder/attachments/SomeNote.pdf
 *   → md is sibling to attachments/: noteFolder + "/" + basename + ".md"
 */
function findCorrespondingMd(vault: Vault, pdfFile: TFile): string | null {
	const parts = pdfFile.path.split("/");

	if (parts.length >= 3 && parts[parts.length - 2] === "attachments") {
		const noteFolder = parts.slice(0, -2).join("/");

		// Pattern A: .../NoteName/attachments/NoteName.pdf -> .../NoteName.md
		const mdPathA = noteFolder + ".md";
		if (vault.getAbstractFileByPath(mdPathA)) {
			return mdPathA;
		}

		// Pattern B: .../Folder/attachments/NoteName.pdf -> .../Folder/NoteName.md
		const mdPathB = noteFolder + "/" + pdfFile.basename + ".md";
		if (vault.getAbstractFileByPath(mdPathB)) {
			return mdPathB;
		}
	}

	// Fallback: sibling .md file with same stem
	const parentPath = pdfFile.parent?.path;
	if (parentPath) {
		const mdPath =
			parentPath === "/" || parentPath === ""
				? `${pdfFile.basename}.md`
				: `${parentPath}/${pdfFile.basename}.md`;
		if (vault.getAbstractFileByPath(mdPath)) {
			return mdPath;
		}
	}

	return null;
}

export function getChangedFiles(
	allFiles: PdfFileInfo[],
	state: Record<string, ProcessedFileState>,
): PdfFileInfo[] {
	return allFiles.filter((file) => {
		const prev = state[file.pdfPath];
		if (!prev) return true;
		return file.mtimeMs !== prev.mtimeMs || file.size !== prev.size;
	});
}
