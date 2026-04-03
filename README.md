# Remarkable OCR

Obsidian plugin that transcribes handwritten PDF notes from a [reMarkable](https://remarkable.com/) tablet into Markdown using Claude's vision API.

Designed to work with [Slate](https://github.com/ComputelessComputer/slate), which syncs reMarkable notebooks to your vault as PDF + Markdown file pairs.

## How it works

1. **Scan** — Finds PDFs in your configured reMarkable sync folder
2. **Filter** — Skips imported documents (`file_type: pdf` in frontmatter), books (`page_count: 0`), oversized files, and files below a minimum size
3. **Classify** (optional) — Uses an LLM to distinguish handwritten notes from printed documents
4. **Transcribe** — Sends the PDF to Claude's vision API, receives structured Markdown
5. **Write** — Updates or creates the companion `.md` file with the transcription (and optionally keeps the PDF embed for diagrams)
6. **File** (optional) — Uses an LLM to classify the note and move it to the appropriate vault folder (PARA method)

Changed files are detected automatically via mtime and file size comparison.

## Requirements

- [Slate](https://github.com/ComputelessComputer/slate) plugin installed and configured to sync your reMarkable notes
- An [Anthropic API key](https://console.anthropic.com/)

## Installation

1. Clone or download this repo into your vault's `.obsidian/plugins/remarkable-ocr/` directory
2. `npm install && npm run build`
3. Enable the plugin in Obsidian settings
4. Set your Anthropic API key in the plugin settings

## Settings

### General

| Setting | Default | Description |
|---------|---------|-------------|
| Anthropic API key | — | Your Anthropic API key |
| OCR model | Claude Sonnet 4.6 | Model for transcription; loaded from Anthropic when available |
| Remarkable folder path | `3 - Ressources/remarkable` | Vault-relative path to the Slate sync folder |
| Exclude folders | — | Comma-separated folder paths to skip (e.g. archive subfolders) |
| Max PDF size (KB) | 2048 | PDFs larger than this are skipped |
| PDF embed mode | Smart | `never`, `smart`, or `always` control whether the original PDF is embedded at the bottom |
| Auto-process on load | off | Run processing when the plugin loads |

### Classification

| Setting | Default | Description |
|---------|---------|-------------|
| LLM pre-classification | off | Use an LLM to filter non-handwritten PDFs before OCR |
| Classification model | Claude Haiku 4.5 | Cheaper model recommended for classification; loaded from Anthropic when available |

### Auto-Filing

| Setting | Default | Description |
|---------|---------|-------------|
| Enable auto-filing | off | Move transcribed notes to appropriate vault folders |
| Filing model | Claude Haiku 4.5 | Model for folder classification; loaded from Anthropic when available |
| Default filing folder | `0 - Inbox` | Fallback when auto-filing confidence is low |

### Logging

| Setting | Default | Description |
|---------|---------|-------------|
| Log folder | — | Vault-relative folder for processing logs (empty = disabled) |

## Commands

- **Process all new/changed PDFs** — Scan the sync folder and process everything
- **Process current file's PDF** — Process just the active file
- **Reset processing state** — Clear state so the next run re-processes all files

## Content type detection

The OCR model classifies each note as:

- `text_only` — All content is text; `smart` mode removes the PDF embed
- `contains_diagrams` — Visual content that Markdown can't represent; `smart` and `always` keep the embed
- `mixed` — Both text and diagrams; `smart` and `always` keep the embed

## Processing log

When a log folder is configured, each run writes a timestamped Markdown file with a summary table:

```
| File | Action | Reason | Content Type | Filed To | Tokens |
```

Skip reasons are human-readable, e.g. `imported document (frontmatter file_type=pdf)` or `4.5 MB exceeds 2.0 MB limit`.

## License

MIT
