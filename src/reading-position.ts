import type { EditorView } from '@tiptap/pm/view'
import type { Node as DocumentNode } from '@tiptap/pm/model'

export interface ReadingPosition { pos: number; offset: number }

export function mapReadingPosition(before: DocumentNode, after: DocumentNode, pos: number) {
  const start = before.content.findDiffStart(after.content)
  if (start === null || pos < start) return pos
  const end = before.content.findDiffEnd(after.content)
  if (!end) return Math.min(pos, after.content.size)
  if (pos >= end.a) return Math.min(after.content.size, Math.max(0, pos + end.b - end.a))
  return Math.min(pos, end.b)
}

export function readPosition(view: EditorView, canvas: HTMLElement): ReadingPosition | undefined {
  const viewport = canvas.getBoundingClientRect()
  const meta = canvas.querySelector('.canvas-meta')?.getBoundingClientRect()
  const top = Math.max(viewport.top, meta?.bottom ?? viewport.top)
  const paper = view.dom.getBoundingClientRect()
  const visible = (pos: number): ReadingPosition | undefined => {
    const caret = view.coordsAtPos(pos)
    if (caret.bottom > top && caret.top < viewport.bottom && caret.left >= viewport.left && caret.left < viewport.right) {
      return { pos, offset: Math.max(top, caret.top) - viewport.top }
    }
  }

  const caret = visible(view.state.selection.head)
  if (caret) return caret

  // When reading away from the caret, sample the first visible line, skipping
  // blank paper margins and the space between sheets.
  const left = Math.max(viewport.left, paper.left)
  const right = Math.min(viewport.right, paper.right)
  for (let y = Math.max(top, paper.top) + 6; y < Math.min(viewport.bottom, paper.bottom); y += 32) {
    const hit = view.posAtCoords({ left: (left + right) / 2, top: y })
    const anchor = hit && visible(hit.pos)
    if (anchor && Math.abs(anchor.offset + viewport.top - y) < 48) return anchor
  }
}

export function keepPosition(view: EditorView, canvas: HTMLElement, anchor: ReadingPosition) {
  let frame = 0, frames = 0, stable = 0, previous = NaN
  const doc = view.state.doc
  function stop() {
    cancelAnimationFrame(frame)
    canvas.removeEventListener('wheel', stop)
    canvas.removeEventListener('touchstart', stop)
    canvas.removeEventListener('pointerdown', stop)
    canvas.removeEventListener('keydown', stop)
  }
  function restore() {
    if (view.isDestroyed || view.state.doc !== doc || !canvas.isConnected) return stop()
    const offset = view.coordsAtPos(anchor.pos).top - canvas.getBoundingClientRect().top
    const target = canvas.scrollTop + offset - anchor.offset
    if (Math.abs(offset - anchor.offset) > 1) canvas.scrollTop = target
    stable = Math.abs(target - previous) < 1 ? stable + 1 : 0
    previous = target
    if (++frames < 24 && stable < 4) frame = requestAnimationFrame(restore)
    else stop()
  }
  canvas.addEventListener('wheel', stop, { passive: true })
  canvas.addEventListener('touchstart', stop, { passive: true })
  canvas.addEventListener('pointerdown', stop)
  canvas.addEventListener('keydown', stop)
  restore()
  return stop
}
