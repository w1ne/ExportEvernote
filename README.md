# ExportEvernote

Convert Evernote `.enex` files to clean Markdown. Free, open-source, runs 100% in your browser.

**[Try it live](https://w1ne.github.io/ExportEvernote/)** | No install, no sign-up, no data leaves your browser.

## Features

- Drag & drop `.enex` files — convert multiple notebooks at once
- Clean Markdown output with proper headings, lists, tables, links
- YAML frontmatter (title, dates, tags) — optional
- Attachment extraction (images, PDFs, audio, documents)
- Folder-per-notebook organization
- Obsidian wiki-link format support
- Evernote checkboxes converted to Markdown `- [x]` / `- [ ]`
- Internal Evernote links converted to `[[wiki-links]]` (Obsidian mode)

## How to use

### 1. Export from Evernote

In Evernote desktop:
- Select the notes or notebook you want to export
- **File > Export Notes** (or right-click > Export Notes)
- Choose **ENEX format** (.enex)
- Save the file

You can export one notebook at a time, or select all notes.

### 2. Convert

- Open [ExportEvernote](https://w1ne.github.io/ExportEvernote/) in your browser
- Drag and drop your `.enex` file(s) onto the page
- Choose your options (frontmatter, attachments, folder structure, format)
- Click **Convert to Markdown**

### 3. Download

Download the `.zip` file containing your Markdown files and attachments. Import into Obsidian, Logseq, or any Markdown-based tool.

## Privacy

Everything runs client-side in your browser. Your notes are never uploaded to any server. The page works offline after the first load.

## Run locally

No build step required. Just open `index.html` in your browser:

```bash
git clone https://github.com/w1ne/ExportEvernote.git
cd ExportEvernote
open index.html
# or: python3 -m http.server 8000 && open http://localhost:8000
```

## Technical approach

### Why .enex parsing instead of the Evernote API?

We evaluated both approaches:

| | ENEX file parsing | Evernote API |
|---|---|---|
| **Stability** | ENEX is stable XML, unchanged for years | API uses legacy OAuth 1.0a + Thrift RPC |
| **Access** | No API key needed | New API keys are hard to get approved (since Bending Spoons acquisition) |
| **Privacy** | Files never leave your browser | Requires server-side OAuth + proxy |
| **Backend** | None needed | Required for OAuth signing + CORS proxy |
| **Reliability** | Works forever, offline-capable | Depends on Evernote API uptime |

The ENEX approach is simpler, more private, and more reliable.

### How conversion works

1. **Parse ENEX XML** — Extract notes, metadata, tags, and base64-encoded attachments using the browser's `DOMParser`
2. **Convert ENML to HTML** — ENML (Evernote Markup Language) is a subset of XHTML. We replace `<en-note>`, `<en-media>`, and `<en-todo>` tags with standard HTML equivalents
3. **Convert HTML to Markdown** — Using [Turndown](https://github.com/mixmark-io/turndown) for robust HTML-to-Markdown conversion
4. **Package as ZIP** — Using [JSZip](https://stuk.github.io/jszip/) to create a downloadable archive with Markdown files and extracted attachments

### Resource/attachment handling

Evernote stores attachments inline as base64 in the ENEX file, referenced by MD5 hash in `<en-media>` tags. We:
1. Decode the base64 data
2. Compute the MD5 hash to match resources to their `<en-media>` references
3. Save attachments to a `_resources/` folder per notebook
4. Replace `<en-media>` with `<img>` (images) or `<a>` (other files) pointing to the extracted files

## Dependencies

Runtime (loaded from CDN):
- [Turndown](https://github.com/mixmark-io/turndown) — HTML to Markdown conversion
- [JSZip](https://stuk.github.io/jszip/) — ZIP file creation

No build tools, no npm, no bundler.

## Contributing

Contributions welcome! Some ideas:
- Support for more Evernote-specific elements
- Better table conversion
- Batch export improvements for very large notebooks
- Localization

## License

MIT
