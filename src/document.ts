import { randomId } from './id'
import DOMPurify from 'dompurify'
import type { Editor } from '@tiptap/core'
import { waitForMath } from './blocks'
import { waitForCodeHighlighting } from './code-highlighting'
import { waitForMermaid, sanitizeMermaidSvg } from './mermaid'
import { markPrintBlocks, printSliceContent } from './print-slices'

export interface Layout { font: 'sans' | 'serif'; fontSize: number; lineHeight: number; paragraphGap: number; margin: number; orientation: 'portrait' | 'landscape'; repeatTableHeaders: boolean }
export const STANDARD_LAYOUT = { fontSize: 16, lineHeight: 1.8, paragraphGap: 16, margin: 20 }
export const COMPACT_LAYOUT = { fontSize: 14, lineHeight: 1.5, paragraphGap: 8, margin: 15 }
export const DEFAULT_LAYOUT: Layout = { ...STANDARD_LAYOUT, font: 'sans', orientation: 'portrait', repeatTableHeaders: true }
export const PAGE_WIDTH = 794
export const PAGE_HEIGHT = 1123
export const PAGE_GAP = 28
export function pageSize(layout: Layout) { return layout.orientation === 'landscape' ? { width: PAGE_HEIGHT, height: PAGE_WIDTH } : { width: PAGE_WIDTH, height: PAGE_HEIGHT } }
export const mm = (value: number) => value * 96 / 25.4
export interface PrintSettings {headerLeft:string;headerRight:string;footerLeft:string;footerRight:string;bookmarks:boolean;margin?:number}
export const DEFAULT_PRINT:PrintSettings={headerLeft:'',headerRight:'',footerLeft:'',footerRight:'{page}',bookmarks:true}

const PRINT_CONTENT_CSS = `
  .pdf-content .paper-editor{margin:0!important;box-shadow:none!important;border-color:transparent!important;outline:0!important}
  /* HTML parsing inserts tbody around the extension's direct tr children. */
  .pdf-content .table-plus>tbody:not(.table-row-group){display:contents!important}
  .pdf-content .table-plus>tbody:not(.table-row-group)>tr{display:grid!important}
  .pdf-content .paper-editor:not(.mixed-page-doc) .table-plus>tbody:not(.table-row-group)>tr{min-width:100%}
  .pdf-content .paper-editor p.is-editor-empty:first-child:before{display:none}
`

function stripPairedHtml(markdown: string, tag: 'script' | 'iframe') {
  const closing = new RegExp(`</${tag}>`, 'gi')
  let end = closing.exec(markdown)
  if (!end) return markdown

  const opening = new RegExp(`<${tag}\\b`, 'gi')
  const chunks: string[] = []
  let from = 0
  for (let start = opening.exec(markdown); start && end; start = opening.exec(markdown)) {
    const bracket = markdown.indexOf('>', opening.lastIndex)
    if (bracket === -1) break
    while (end && end.index < bracket) end = closing.exec(markdown)
    if (!end) break
    chunks.push(markdown.slice(from, start.index))
    from = closing.lastIndex
    opening.lastIndex = from
    end = closing.exec(markdown)
  }
  if (!from) return markdown
  chunks.push(markdown.slice(from))
  return chunks.join('')
}

export function safeMarkdown(markdown: string) {
  // Code is literal text. Protect fenced/indented blocks and inline code before
  // rejecting active HTML elsewhere, so script examples survive opening files.
  const code:string[]=[],prefix='\u0000yeran-code-'+randomId()+':'
  const keep=(text:string)=>prefix+(code.push(text)-1)+'\u0000'
  const opening=/^[ \t]*(?:>[ \t]*)*(?:(?:[-+*]|\d+[.)])[ \t]+)?(`{3,}|~{3,})([^\r\n]*)(?:\r?\n|$)/gm
  let result='',from=0,match:RegExpExecArray|null
  while((match=opening.exec(markdown))){
    const fence=match[1]!
    if(fence[0]==='`'&&match[2]!.includes('`'))continue
    const closing=new RegExp('^[ \\t]*(?:>[ \\t]*)*'+fence[0]+'{'+fence.length+',}[ \\t]*(?:\\r?\\n|$)','gm')
    closing.lastIndex=opening.lastIndex
    const end=closing.exec(markdown),to=end?closing.lastIndex:markdown.length
    result+=markdown.slice(from,match.index)+keep(markdown.slice(match.index,to));from=to;opening.lastIndex=to
  }
  result+=markdown.slice(from)
  result=result.replace(/^(?:(?: {4}|\t)[^\r\n]*(?:\r?\n|$))+/gm,keep)
  result=result.replace(/(?<![\\`])(`+)(?!`)([\s\S]*?[^`])?\1(?!`)/g,keep)
  result = stripPairedHtml(stripPairedHtml(result, 'script'), 'iframe')
  if (!code.length) return result
  const placeholder = new RegExp(prefix+'(\\d+)\u0000', 'g')
  const restore = (text: string): string => text.replace(placeholder, (_match, index: string) => {
    const literal = code[Number(index)]!
    return literal.includes(prefix) ? restore(literal) : literal
  })
  return restore(result)
}

export interface PageSlice { top: number; height: number; left?: number; width?: number }
export function getPageSlices(root: HTMLElement): PageSlice[] {
  const rect = root.getBoundingClientRect()
  const scale = rect.width / root.offsetWidth || 1
  const base = rect.top
  if (root.classList.contains('mixed-page-doc')) {
    const sheets = [...root.querySelectorAll<HTMLElement>(':scope > .mixed-pagination > .mixed-sheet-background')]
    if (sheets.length) return sheets.map(sheet => ({ top: parseFloat(sheet.style.top), height: sheet.offsetHeight, left: parseFloat(sheet.style.left), width: sheet.offsetWidth }))
  }
  const gaps = [...root.querySelectorAll<HTMLElement>('.rm-pagination-gap')]
    .filter(el => el.offsetHeight > 0 && getComputedStyle(el).display !== 'none')
  const slices: PageSlice[] = []
  let top = 0
  for (const gap of gaps) {
    const rect = gap.getBoundingClientRect()
    const end = (rect.top - base) / scale
    if (end > top + 30) slices.push({ top, height: end - top })
    top = (rect.bottom - base) / scale
  }
  const height = root.offsetHeight
  if (height > top + 5) slices.push({ top, height: height - top })
  return slices.length ? slices : [{ top: 0, height: PAGE_HEIGHT }]
}

export async function createPrintHtml(editor: Editor, title: string, print?:PrintSettings) {
  const root = editor.view.dom
  const folded = [...root.querySelectorAll<HTMLDetailsElement>('details:not([open])')]
  const diagrams=[...root.querySelectorAll('.code-block')]
  folded.forEach(detail => detail.open = true)
  diagrams.forEach(el=>el.dispatchEvent(new Event('yeran:print-code')))
  try {
  await Promise.all([waitForMath(),waitForCodeHighlighting(),waitForMermaid()])
  await document.fonts.ready
  // Wait for local images and allow the pagination extension to settle.
  await Promise.all([...root.querySelectorAll('img')].map(img => img.decode().catch(() => {})))
  await new Promise<void>(resolve => {
    let previous = '', stable = 0, frames = 0
    const settle = () => {
      const geometry = `${root.offsetWidth}/${root.offsetHeight}/${root.querySelector('[data-rm-pagination]')?.children.length}/${root.lastElementChild?.getBoundingClientRect().bottom}`
      stable = geometry === previous ? stable + 1 : 0; previous = geometry
      if (stable >= 6 || ++frames >= 120) resolve()
      else requestAnimationFrame(settle)
    }
    requestAnimationFrame(settle)
  })
  const pageWidth = root.offsetWidth
  const pageHeight = parseFloat(getComputedStyle(root).getPropertyValue('--rm-page-height')) || PAGE_HEIGHT
  const slices = getPageSlices(root)
  const rootBounds = root.getBoundingClientRect(), scale = rootBounds.width / pageWidth || 1
  const headingPages = [...root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')].map(heading => {
    const y = (heading.getBoundingClientRect().top - rootBounds.top) / scale
    return Math.max(0, slices.findIndex(slice => y >= slice.top - 1 && y < slice.top + slice.height))
  })
  let css = [...document.styleSheets].map(sheet => {
    try { return [...sheet.cssRules].map(rule => rule.cssText).join('\n') } catch { return '' }
  }).join('\n')
  const clone = root.cloneNode(true) as HTMLElement
  clone.querySelectorAll('[data-print-block]').forEach(el => el.removeAttribute('data-print-block'))
  let blockBounds = slices.length > 1 && Math.abs(scale - 1) < .001 ? markPrintBlocks(root, clone) : new Map()
  clone.removeAttribute('contenteditable')
  clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'))
  clone.querySelectorAll('.ProseMirror-selectednode').forEach(el => el.classList.remove('ProseMirror-selectednode'))
  clone.querySelectorAll('.yeran-block-selected,.yeran-selection-fragments').forEach(el=>el.classList.remove('yeran-block-selected','yeran-selection-fragments'))
  clone.querySelectorAll('.writing-muted').forEach(el => el.classList.remove('writing-muted'))
  clone.querySelectorAll('.block-drag-source').forEach(el=>el.classList.remove('block-drag-source'))
  clone.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((heading,index)=>heading.setAttribute('data-pdf-heading-index',String(index)))
  clone.querySelectorAll('.table-cell-hovered,.table-axis-preview,.table-drag-source').forEach(el => el.classList.remove('table-cell-hovered','table-axis-preview','table-drag-source'))
  clone.querySelectorAll('.handle').forEach(el => el.remove())
  clone.querySelectorAll('.table-resizers').forEach(el => el.remove())
  clone.querySelectorAll('.page-break-label').forEach(el => el.remove())
  clone.querySelectorAll('.find-match').forEach(el => el.classList.remove('find-match', 'current-find-match'))
  clone.querySelectorAll('.block-controls,.math-input,.toggle-arrow,.mermaid-zoom-controls,.diagram-resize-handles,.code-resize-handles').forEach(el => el.remove())
  clone.querySelectorAll('.mermaid-block>pre,.html-figure-block>pre').forEach(el=>el.remove())
  clone.querySelectorAll('.mermaid-editing').forEach(el=>el.classList.remove('mermaid-editing'))
  clone.querySelectorAll('details').forEach(el => el.open = true)
  if (clone.querySelector('.katex')) {
    const rules = css.match(/@font-face\s*\{[^}]*\}/gi) || []
    for (const rule of rules) {
      const match = /url\(["']?([^\)"']+\.woff2)["']?\)/i.exec(rule)
      if (!match) continue
      const response = await fetch(new URL(match[1]!, document.baseURI))
      if (!response.ok) throw new Error('公式字体无法读取，请重试导出。')
      const blob = await response.blob()
      const data = await new Promise<string>((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob) })
      css = css.replace(rule, rule.replace(/src\s*:[^;]+;/i, `src:url("${data}") format("woff2");`))
    }
  }
  clone.querySelectorAll('.selectedCell').forEach(el => el.classList.remove('selectedCell'))
  // Local app asset URLs cannot be loaded by headless Edge; embed the images.
  await Promise.all([...clone.querySelectorAll('img')].map(async img => {
    if (!img.src || img.src.startsWith('data:')) return
    try {
      const response = await fetch(img.src)
      if (!response.ok) throw new Error('图片读取失败')
      const blob = await response.blob()
      img.src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob)
      })
    } catch { throw new Error('有图片无法读取，请检查图片路径后再导出。') }
  }))
  // Sanitize chart SVG separately: the normal document sanitizer deliberately
  // does not allow foreignObject, which would erase Mermaid's HTML labels.
  const diagramMarkup = new Map<string,string>()
  for (const svg of clone.querySelectorAll('.mermaid-preview svg[data-yeran-diagram-svg],.mermaid-preview>svg')) {
    const placeholder=document.createElement('span'), id=randomId()
    placeholder.dataset.yeranDiagram=id
    diagramMarkup.set(id, sanitizeMermaidSvg(svg.outerHTML))
    svg.replaceWith(placeholder)
  }
  const clean = DOMPurify.sanitize(clone.outerHTML, { ADD_ATTR: ['contenteditable'], RETURN_DOM_FRAGMENT: true })
  const sanitized = clean.firstElementChild as HTMLElement
  const restoreDiagrams = (html: string) => html.replace(/<span data-yeran-diagram="([^"]+)"><\/span>/g, (tag, id) => diagramMarkup.get(id) ?? tag)
  if (slices.length > 1 && Math.abs(scale - 1) >= .001) {
    // Fractional zoom changes the browser's layout rounding. Measure one
    // unzoomed print copy so a spacer cannot remove text that prints on a boundary.
    const host = document.createElement('div'), stylesheet = document.createElement('style')
    host.className = 'pdf-content'
    host.style.cssText = `position:absolute;left:-30000px;top:0;width:${pageWidth}px;visibility:hidden;pointer-events:none`
    host.innerHTML = restoreDiagrams(sanitized.outerHTML)
    stylesheet.textContent = PRINT_CONTENT_CSS
    host.append(stylesheet)
    document.body.append(host)
    try { blockBounds = markPrintBlocks(host.firstElementChild as HTMLElement, sanitized) }
    finally { host.remove() }
  }
  const contentForPage = printSliceContent(sanitized, blockBounds, restoreDiagrams)
  // Each PDF page is a vector clipping of the actual editor layout. No second text layout.
  const escape=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
  const field=(value:string,page:number)=>escape(value.slice(0,160).replace(/\{(title|page|pages|date)\}/g,(_all,key:string)=>({title:title.replace(/\.(md|markdown|txt|textpack|tetpack)$/i,''),page:String(page),pages:String(slices.length),date:new Date().toLocaleDateString('sv-SE')}[key]!)))
  const pages = slices.map((slice,index) => {
    const width = slice.width || pageWidth, height = slice.width ? slice.height : pageHeight
    const direction = width > height ? 'landscape' : 'portrait'
    const style = slice.width ? ` style="width:${direction === 'landscape' ? '297mm' : '210mm'};height:${direction === 'landscape' ? '210mm' : '297mm'};page:yeran-${direction}"` : ''
    const content=contentForPage(slice).replace(/(<h[1-6]\b[^>]*data-pdf-heading-index="(\d+)"[^>]*)(>)/g,(_all,tag:string,id:string)=>`${tag}${headingPages[+id]!==index?' aria-hidden="true" role="presentation"':''}>`)
    const margin=mm(print?.margin??20),furniture=print?`<header class="print-page-header" style="left:${margin}px;right:${margin}px;top:${Math.max(10,margin/2-7)}px"><span>${field(print.headerLeft,index+1)}</span><span>${field(print.headerRight,index+1)}</span></header><footer class="print-page-footer" style="left:${margin}px;right:${margin}px;bottom:${Math.max(10,margin/2-7)}px"><span>${field(print.footerLeft,index+1)}</span><span>${field(print.footerRight,index+1)}</span></footer>`:''
    return `<section class="pdf-sheet"${print?' data-print-furniture':''}${style}><div class="pdf-clip" style="width:${width}px;height:${Math.min(slice.height,height)}px;max-height:${height}px"><div class="pdf-content" style="left:-${slice.left || 0}px;top:-${slice.top}px">${content}</div></div>${furniture}</section>`
  }).join('')
  const safeTitle = title.replace(/[&<>"']/g, '')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">${print?.bookmarks?'<meta name="yeran-pdf-outline" content="true">':''}<title>${safeTitle}</title><style>${css}\n
  html,body{margin:0!important;padding:0!important;background:white!important;overflow:visible!important;height:auto!important}
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact;animation:none!important;transition:none!important}
  .pdf-sheet{position:relative;width:${pageWidth > pageHeight ? '297mm' : '210mm'};height:${pageWidth > pageHeight ? '210mm' : '297mm'};overflow:hidden;break-after:page;page-break-after:always;background:white}
  .pdf-sheet:last-child{break-after:auto;page-break-after:auto}
  .pdf-clip{position:relative;width:${pageWidth}px;overflow:hidden;max-height:${pageHeight}px}
  .pdf-content{position:absolute;left:0;width:${pageWidth}px}
  ${PRINT_CONTENT_CSS}
  .pdf-spacer{display:block!important;padding:0!important;border:0!important;pointer-events:none}
  [data-print-furniture] .mixed-footer span,[data-print-furniture] .rm-page-header-content,[data-print-furniture] .rm-page-footer-content{visibility:hidden!important}
  .print-page-header,.print-page-footer{position:absolute;display:flex;justify-content:space-between;gap:20px;z-index:5;pointer-events:none;font:11px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;color:#7d8796;background:white}
  .print-page-header span,.print-page-footer span{max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  @page{size:A4 ${pageWidth > pageHeight ? 'landscape' : 'portrait'};margin:0}
  @page yeran-portrait{size:A4 portrait;margin:0}
  @page yeran-landscape{size:A4 landscape;margin:0}
  </style></head><body>${pages}</body></html>`
  } finally { folded.forEach(detail => detail.open = false);diagrams.forEach(el=>el.dispatchEvent(new Event('yeran:restore-code'))) }
}
