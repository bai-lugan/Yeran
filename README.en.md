# 页然 · Yeran

[简体中文](README.md) | [English](README.en.md)

**A WYSIWYG Markdown editor with live pagination.**

Write directly in rendered documents and switch seamlessly between continuous writing and live A4 pages, combining effortless Markdown writing with clean print and PDF layout.

## Download (v2.0.9 · Windows x64)

| Package | Download | Notes |
| --- | --- | --- |
| Installer (recommended) | [Yeran-2.0.9-x64-setup.exe](https://github.com/bai-lugan/Yeran/releases/download/v2.0.9/Yeran-2.0.9-x64-setup.exe) | Standard Windows installer |
| ZIP Archive | [Yeran-2.0.9-x64.zip](https://github.com/bai-lugan/Yeran/releases/download/v2.0.9/Yeran-2.0.9-x64.zip) | Includes the installer and HTML figure example |

[All release assets](https://github.com/bai-lugan/Yeran/releases/tag/v2.0.9) · [SHA-256 checksums](https://github.com/bai-lugan/Yeran/releases/download/v2.0.9/Yeran-2.0.9-x64-SHA256.txt)

## Features

- **Live Pagination & Export:** Switch instantly between continuous mode and live A4 pagination, with per-page portrait/landscape mixing, manual page breaks, repeated table headers, direct printing, and PDF export.
- **WYSIWYG Markdown:** Full support for headings, lists, blockquotes, links, images, syntax highlighting, LaTeX math, Mermaid diagrams, footnotes, and TOC; includes `/` slash commands, block selection and grouped dragging, toggles, tasks, text colors and highlights, plus focus and typewriter modes.
- **Embedded HTML Figures:** Type `/html` in an empty paragraph or use an `html-figure` code fence to embed HTML & CSS figures that scale cleanly to the page; see [examples/HTML-figure-demo.md](examples/HTML-figure-demo.md).
- **Tables & Object Layout:** Edit cells, paste from Excel, drag entire rows/columns, and style backgrounds; resize and independently align images, Mermaid diagrams, code blocks, and tables.
- **Workspace & File Formats:** Sidebar folder tree, multi-tab editing, quick open, and cross-file search; supports Markdown (with an assets folder), TextPack / TextBundle, and plain text / common script & config files.
- **Safety & Appearance:** Find and replace, optional auto-save, recovery drafts, file history, and external change detection; available in Simplified Chinese, Traditional Chinese, and English with Light, Dark, and System themes.

## Development

Built with Tauri 2 (Rust) + Vue 3 (TypeScript) + Tiptap 3.

```powershell
npm ci
npm run dev
npm run check
./Build-Desktop.ps1 -Installer
```

## License

Licensed under the [MIT](LICENSE) License.
