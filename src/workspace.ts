import { randomId } from './id'
import type { EditorState } from '@tiptap/pm/state'
import type { Orientation } from './mixed-pages'
import type { DocumentFormat } from './textbundle'
import { editingMode,type EditingMode,type TextEncoding } from './text-format'
export interface DocumentTab {
  id: string; path: string | null; modified: string | null; dirty: boolean; markdown: string;
  baseline: string | null; frontmatter: string; scrollTop: number; state?: EditorState; handleKey?: string; tableWidths?: string[];
  displayName?: string; customName?:string; diskChanged?: boolean; diskMissing?: boolean; ignoredModified?: string;
  pageDirections?: Record<string, Orientation>; baseOrientation?: Orientation;
  format?:DocumentFormat;bundleKey?:string;
  mode:EditingMode;textEncoding:TextEncoding;textBom:boolean;textEol:string;
}
export function splitFrontmatter(markdown: string) {
  const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(markdown)
  let body = match ? markdown.slice(match[0].length) : markdown
  let pageDirections: Record<string, Orientation> = {}, baseOrientation: Orientation | undefined
  const pages = /^\s*<!-- yeran:pages ([^\r\n]+) -->\s*(?:\r?\n|$)/.exec(body)
  if (pages) try {
    const parsed = JSON.parse(pages[1]!)
    if (parsed.default === 'portrait' || parsed.default === 'landscape') {
      baseOrientation = parsed.default
      for (const [page,direction] of Object.entries(parsed.pages || {})) if (/^[1-9]\d{0,3}$/.test(page) && (direction === 'portrait' || direction === 'landscape')) pageDirections[page] = direction
      body = body.slice(pages[0].length)
    }
  } catch { /* Preserve unknown comments as normal Markdown. */ }
  return { head: match?.[0] || '', body, pageDirections, baseOrientation }
}
export function newTab(markdown = '', path: string | null = null, modified: string | null = null, dirty = false,mode:EditingMode=editingMode(path)): DocumentTab {
  const parts = mode==='text'?{head:'',pageDirections:{},baseOrientation:undefined}:splitFrontmatter(markdown.replace(/^\uFEFF/,''))
  return { id: randomId(), path, modified, dirty, markdown, baseline: dirty ? null : markdown, frontmatter: parts.head, pageDirections: parts.pageDirections, baseOrientation: parts.baseOrientation, scrollTop: 0, format: 'markdown',mode,textEncoding:'utf8',textBom:markdown.startsWith('\uFEFF'),textEol:/\r\n|\r|\n/.exec(markdown)?.[0]||'\n' }
}
