import { Extension } from '@tiptap/core'
import { Plugin, Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

interface PastePosition {
  start: number
  canvas: HTMLElement
  top: number
  left: number
  caretTop: number
  changed: boolean
}

function isLongPaste(view: EditorView, paste: PastePosition) {
  if (!paste.changed || view.state.selection.to <= paste.start) return false
  const start = view.coordsAtPos(paste.start, 1)
  const end = view.coordsAtPos(view.state.selection.to, -1)
  return end.bottom - start.top > paste.canvas.clientHeight
}

export const PastePositioning = Extension.create({
  name: 'pastePositioning',
  priority: 1200,
  addProseMirrorPlugins() {
    let pending: PastePosition | undefined

    return [new Plugin({
      state: {
        init: () => null,
        apply(transaction) {
          if (pending && transaction.docChanged) {
            for (const map of transaction.mapping.maps) {
              const previousStart = pending.start
              let start = map.map(previousStart, -1)
              // A block paste can replace the paragraph opening just before
              // the caret. Its old right edge maps to the end of the insertion.
              map.forEach((oldStart, oldEnd, newStart, newEnd) => {
                if (oldStart <= previousStart && previousStart <= oldEnd && newStart < newEnd) {
                  start = Math.min(start, newStart)
                }
              })
              pending.start = start
            }
            pending.changed = true
          }
          return null
        },
      },
      props: {
        handleDOMEvents: {
          paste(view, event) {
            const data = event.clipboardData
            if (view.composing || !data || (data.files.length && !data.types.includes('text/html') && !data.types.includes('text/plain'))) return false
            const canvas = view.dom.closest<HTMLElement>('.canvas')
            if (!canvas) return false

            const start = view.state.selection.from
            const paste = pending = {
              start, canvas, top: canvas.scrollTop, left: canvas.scrollLeft,
              caretTop: view.coordsAtPos(start, 1).top, changed: false,
            }

            // Wait for the clipboard handlers to finish inserting the content.
            queueMicrotask(() => {
              if (pending !== paste) return
              pending = undefined
              if (view.isDestroyed || !isLongPaste(view, paste)) return

              const selection = Selection.near(view.state.doc.resolve(paste.start), 1)
              view.dispatch(view.state.tr.setSelection(selection).setMeta('addToHistory', false))
              const viewport = canvas.getBoundingClientRect()
              const anchor = view.coordsAtPos(selection.from, 1)
              const visibleTop = Math.max(viewport.top, canvas.querySelector('.canvas-meta')?.getBoundingClientRect().bottom ?? viewport.top)
              const targetTop = paste.caretTop >= visibleTop && paste.caretTop < viewport.bottom ? paste.caretTop : visibleTop + 16
              canvas.scrollLeft = paste.left
              canvas.scrollTop += anchor.top - targetTop
            })
            return false
          },
        },
        handleScrollToSelection(view) {
          if (!pending || !isLongPaste(view, pending)) return false
          pending.canvas.scrollTop = pending.top
          pending.canvas.scrollLeft = pending.left
          return true
        },
      },
    })]
  },
})
