import { Extension, Node, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model'
import { getPageSlices } from './document'
import { t, locale } from './i18n'
import { watch } from 'vue'
import { PaginationPlus } from 'tiptap-pagination-plus'
declare module '@tiptap/core' { interface Storage { paginationFeatures: {repeatTableHeaders:boolean} } }

// Keep float-clearing spacers outside inline marks. The upstream widget inherits
// the next mark, placing a display:table span inside <code> and hiding its caret.
export const CaretSafePagination = PaginationPlus.extend({
  addProseMirrorPlugins() {
    const plugins = (this.parent?.() || []).filter(plugin => !String((plugin as Plugin & {key:string}).key).startsWith('brDecoration$'))
    const key = new PluginKey('yeranLineBreaks')
    function build(doc: PMNode) {
      const widgets: Decoration[] = []
      doc.descendants((node,pos) => {
        if(node.type.name==='hardBreak') widgets.push(Decoration.widget(pos+1,() => {
          const span=document.createElement('span');span.className='yeran-line-break-spacer';span.setAttribute('aria-hidden','true');return span
        }, {side:-1,marks:[],ignoreSelection:true,key:`break-${pos}`}))
      })
      return DecorationSet.create(doc,widgets)
    }
    return [...plugins,new Plugin({key,state:{init:(_,state)=>build(state.doc),apply:(tr,previous)=>tr.docChanged?build(tr.doc):previous},props:{decorations(state){return key.getState(state)}}})]
  },
})

export const ManualPageBreak = Node.create({
  name: 'pageBreak', group: 'block', atom: true, selectable: true,
  parseHTML: () => [{ tag: 'div[data-page-break]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': '', class: 'manual-page-break' })],
  addNodeView() {
    return () => { const dom = document.createElement('div'); dom.className = 'manual-page-break'; dom.dataset.pageBreak = ''; dom.contentEditable = 'false'; const label = document.createElement('span'); label.className = 'page-break-label'; const update = () => label.textContent = t('分页符 · 下一页'); update(); const unwatch = watch(locale, update); dom.append(label); return { dom, ignoreMutation: () => true, destroy: unwatch } }
  },
  addKeyboardShortcuts() { return { 'Mod-Enter': () => this.editor.isActive('codeBlock') ? this.editor.commands.exitCode() : !this.editor.isActive('table') && this.editor.commands.insertContent([{ type: this.name }, { type: 'paragraph' }]) } },
  markdownTokenName: 'pageBreak',
  markdownTokenizer: { name: 'pageBreak', level: 'block', start: (src: string) => src.search(/<!--\s*pagebreak\s*-->/i), tokenize(src: string) { const match = /^<!--\s*pagebreak\s*-->[^\S\r\n]*(?:\r?\n|$)/i.exec(src); return match ? { type: 'pageBreak', raw: match[0] } : undefined } },
  parseMarkdown: () => ({ type: 'pageBreak' }), renderMarkdown: () => '<!-- pagebreak -->',
})

interface Repeat { pos: number; header: PMNode }
interface RepeatUpdate { remove: Decoration[]; add: Repeat[] }
const repeatKey = new PluginKey<DecorationSet>('yeranRepeatedHeaders')
export const PaginationFeatures = Extension.create<{ repeatTableHeaders: boolean }>({
  name: 'paginationFeatures',
  addOptions: () => ({ repeatTableHeaders: true }),
  addStorage() { return { repeatTableHeaders: this.options.repeatTableHeaders } },
  addProseMirrorPlugins() {
    const editor = this.editor, options = this.storage
    const serializer = DOMSerializer.fromSchema(editor.schema)
    function decoration({pos, header}: Repeat) {
      return Decoration.widget(pos, (_view, getPos) => {
        const widget = document.createElement('th'); widget.className = 'repeat-header-widget'; widget.colSpan = header.childCount; widget.contentEditable = 'false'; widget.setAttribute('aria-hidden', 'true'); widget.title = '重复表头，点击编辑原表头'
        const grid = document.createElement('div'); grid.className = 'repeat-header-grid'
        header.forEach((cell, _offset, index) => {
          const div = document.createElement('div'); div.className = 'repeat-header-cell'; div.style.textAlign = cell.attrs.align || 'left'; div.style.gridColumn = `span ${cell.attrs.colspan || 1}`; div.append(serializer.serializeFragment(cell.content))
          div.addEventListener('mousedown', event => {
            event.preventDefault()
            const at = getPos()
            if (at === undefined) return
            const $row = editor.state.doc.resolve(at)
            for (let depth = $row.depth - 1; depth > 0; depth--) {
              const table = $row.node(depth)
              if (table.type.name !== 'table') continue
              const original = table.firstChild
              if (!original || index >= original.childCount) return
              let offset = 0
              for (let column = 0; column < index; column++) offset += original.child(column).nodeSize
              editor.chain().focus().setTextSelection($row.start(depth) + offset + 3).scrollIntoView().run()
              break
            }
          })
          div.dataset.column = String(index); grid.append(div)
        })
        widget.append(grid); return widget
      }, { header, stopEvent: () => true, ignoreSelection: true })
    }
    return [new Plugin({
      key: repeatKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, previous) {
          const changes: RepeatUpdate | undefined = tr.getMeta(repeatKey)
          const mapped = tr.docChanged ? previous.map(tr.mapping, tr.doc) : previous
          if (!changes) return mapped
          return mapped.remove(changes.remove).add(tr.doc, changes.add.map(decoration))
        },
      },
      props: { decorations: state => repeatKey.getState(state) },
      view(view) {
        let frame = 0, destroyed = false, observeBlocks = true
        const observed = new Set<Element>()
        function syncRepeats(repeats: Repeat[]) {
          const current = new Map(repeatKey.getState(view.state)?.find().map(widget => [widget.from, widget]))
          const add: Repeat[] = []
          for (const repeat of repeats) {
            if (current.get(repeat.pos)?.spec.header.eq(repeat.header)) current.delete(repeat.pos)
            else add.push(repeat)
          }
          if (current.size || add.length) {
            const changes: RepeatUpdate = { remove: [...current.values()], add }
            view.dispatch(view.state.tr.setMeta(repeatKey, changes).setMeta('addToHistory', false))
          }
        }
        function update() {
          frame = 0
          if (destroyed || !view.dom.isConnected) return
          const root = view.dom
          if (observeBlocks) {
            observeBlocks = false
            const blocks = new Set<Element>(root.querySelectorAll('.math-block,img,details,.code-block,.paged-table,.manual-page-break'))
            for (const block of observed) if (!blocks.has(block)) { observer.unobserve(block); observed.delete(block) }
            for (const block of blocks) if (!observed.has(block)) { observer.observe(block); observed.add(block) }
          }
          if(root.classList.contains('continuous-doc')) {
            root.querySelectorAll<HTMLElement>('.manual-page-break').forEach(el=>el.style.height='22px')
            syncRepeats([])
            return
          }
          const paper = root.getBoundingClientRect(), scale = paper.width / root.offsetWidth || 1, base = paper.top
          const footers = [...root.querySelectorAll<HTMLElement>('.rm-page-break .rm-page-footer,.mixed-footer')].map(el => (el.getBoundingClientRect().top - base) / scale)
          view.state.doc.descendants((node, pos) => {
            if (node.type.name !== 'pageBreak') return
            const dom = view.nodeDOM(pos) as HTMLElement | null
            if (!dom) return
            dom.style.height = '1px'
            const top = (dom.getBoundingClientRect().top - base) / scale
            const footer = footers.find(y => y >= top - 1)
            if (footer === undefined) return
            // Leave a small rounding allowance when the DOM is serialized for PDF.
            const height = Math.max(1, footer - top - 2)
            dom.style.height = `${height}px`
          })
          const slices = getPageSlices(root), repeats: Repeat[] = []
          const pageAt = (top: number) => {
            let low = 0, high = slices.length - 1
            while (low < high) {
              const middle = (low + high) >>> 1, slice = slices[middle]!
              if (top < slice.top + slice.height - 1) high = middle
              else low = middle + 1
            }
            return low
          }
          const pageHeight = parseFloat(getComputedStyle(root).getPropertyValue('--rm-page-height')) || 1123
          view.state.doc.descendants((table, pos) => {
            if (table.type.name !== 'table') return
            if(!(table.attrs.repeatHeader??options.repeatTableHeaders))return false
            const header = table.firstChild
            if (!header || header.childCount === 0 || ![...Array(header.childCount)].every((_,i) => header.child(i).type.name === 'tableHeader')) return false
            const wrapper = view.nodeDOM(pos) as HTMLElement | null
            const rows = wrapper?.querySelectorAll<HTMLElement>('.table-plus > tr')
            if (!rows?.length || rows.length !== table.childCount) return false
            if (rows[0]!.getBoundingClientRect().height / scale > pageHeight / 3) return false
            const rowPage = (index: number) => pageAt((rows[index]!.getBoundingClientRect().top - base) / scale)
            const last = rows.length - 1, end = rowPage(last)
            let first = 0, page = rowPage(first)
            if (page === end) return false
            const positions: number[] = []
            table.forEach((_row, offset) => positions.push(pos + offset + 2))
            // Rows run in document order, so locate just the first row of each new page.
            while (first < last && page < end) {
              let low = first + 1, high = last
              while (low < high) {
                const middle = (low + high) >>> 1
                if (rowPage(middle) > page) high = middle
                else low = middle + 1
              }
              const nextPage = rowPage(low)
              if (nextPage <= page) break
              repeats.push({pos: positions[low]!, header})
              first = low; page = nextPage
            }
            return false
          })
          syncRepeats(repeats)
        }
        function schedule() { if (!frame) frame = requestAnimationFrame(update) }
        const observer = new ResizeObserver(schedule); observer.observe(view.dom); schedule()
        return {
          update(current, previous) {
            const changed = current.state.doc !== previous.doc
            observeBlocks ||= changed
            if (changed || current.state.selection.eq(previous.selection)) schedule()
          },
          destroy() { destroyed = true; observer.disconnect(); cancelAnimationFrame(frame) },
        }
      },
    })]
  },
})
