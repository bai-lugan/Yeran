# 页然 · Yeran

[简体中文](README.md) | [English](README.en.md)

**所见即所得的 Markdown 分页编辑器**

在渲染后的文档中直接写作，随时在连续写作与 A4 实时分页之间切换，兼顾顺手的 Markdown 写作体验与清晰的打印、PDF 排版效果。

## 下载（v2.0.9 · Windows x64）

| 版本 | 下载链接 | 说明 |
| --- | --- | --- |
| 安装包（推荐） | [Yeran-2.0.9-x64-setup.exe](https://github.com/bai-lugan/Yeran/releases/download/v2.0.9/Yeran-2.0.9-x64-setup.exe) | 标准 Windows 安装程序 |
| 压缩包 | [Yeran-2.0.9-x64.zip](https://github.com/bai-lugan/Yeran/releases/download/v2.0.9/Yeran-2.0.9-x64.zip) | 包含安装程序与 HTML 图表示例 |

[全部发布文件](https://github.com/bai-lugan/Yeran/releases/tag/v2.0.9) · [SHA-256 校验值](https://github.com/bai-lugan/Yeran/releases/download/v2.0.9/Yeran-2.0.9-x64-SHA256.txt)

## 主要功能

- **实时分页与导出**：支持连续写作与 A4 分页模式实时切换，提供逐页横竖混排、手动分页、跨页重复表头，以及直接打印与 PDF 导出。
- **所见即所得写作**：完整支持标题、列表、引用、链接、图片、代码高亮、LaTeX 公式、Mermaid 图表、脚注与目录；支持 `/` 快捷插入、块级框选与成组拖拽、折叠块、待办事项、文字颜色与高亮，并提供专注与打字机模式。
- **内嵌 HTML 图表**：在空白段落输入 `/html` 或使用 `html-figure` 代码块即可嵌入 HTML / CSS 图表，自动适配纸张比例缩放；参考 [五行卡片示例](examples/HTML-figure-demo.md)。
- **表格与对象排版**：支持单元格编辑、从 Excel 粘贴、整行/整列拖拽与样式设置；图片、Mermaid、代码块和整表均可缩放并独立设置左/中/右对齐。
- **工作区与多格式**：内置侧边栏目录树、多标签页、快速打开与跨文件搜索；支持 Markdown（搭配图片目录）、TextPack / TextBundle，以及纯文本与常见脚本、配置文件。
- **文稿保护与外观**：支持查找替换、可选自动保存、草稿恢复、文件历史与外部修改检测；内置简体中文、繁體中文与 English 界面，支持浅色、深色与跟随系统主题。

## 本地开发

基于 Tauri 2 (Rust) + Vue 3 (TypeScript) + Tiptap 3 构建。

```powershell
npm ci
npm run dev
npm run check
./Build-Desktop.ps1 -Installer
```

## 许可协议

采用 [MIT](LICENSE) 开源许可协议。
