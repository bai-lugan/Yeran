import type { PageSlice } from './document'

interface BlockBounds { top: number; bottom: number; before: number; after: number }

export function markPrintBlocks(root: HTMLElement, clone: HTMLElement) {
  const paper = root.getBoundingClientRect()
  const scale = paper.width / root.offsetWidth || 1
  const bounds = new Map<string, BlockBounds>()
  for (const [index, block] of Array.from(root.children).entries()) {
    if (!block.matches('p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,details,img,.code-block,.math-block,.callout,.document-toc,.footnote-definition')) continue
    const style = getComputedStyle(block), rect = block.getBoundingClientRect()
    const before = parseFloat(style.marginTop), after = parseFloat(style.marginBottom)
    if (rect.height <= 0 || style.display !== 'block' || style.float !== 'none' || !['static', 'relative'].includes(style.position) || before < 0 || after < 0) continue
    const id = String(index)
    clone.children[index]?.setAttribute('data-print-block', id)
    bounds.set(id, { top: (rect.top - paper.top) / scale, bottom: (rect.bottom - paper.top) / scale, before, after })
  }
  return bounds
}

export function printSliceContent(root: HTMLElement, bounds: Map<string, BlockBounds>, restoreMarkup: (html: string) => string) {
  const nodes = Array.from(root.children, node => {
    const range = bounds.get(node.getAttribute('data-print-block') ?? '')
    node.removeAttribute('data-print-block')
    return { range, html: restoreMarkup(node.outerHTML) }
  })
  const shell = root.cloneNode(false) as HTMLElement
  const opening = shell.outerHTML.slice(0, shell.outerHTML.lastIndexOf('</'))
  return (slice: PageSlice) => {
    const parts = [opening]
    // Keep blocks near a clip edge for ink outside the element bounds and for
    // small differences between Chromium's screen and print layout rounding.
    const bleed = 96
    let first: BlockBounds | undefined, last: BlockBounds | undefined
    const flush = () => {
      if (!first || !last) return
      // Floats still govern page breaks. Reserve the measured space occupied by
      // off-page blocks, including the collapsed margins at each end of a run.
      parts.push(`<div aria-hidden="true" class="pdf-spacer" style="height:${last.bottom - first.top}px;margin:${first.before}px 0 ${last.after}px"></div>`)
      first = last = undefined
    }
    for (const { range, html } of nodes) {
      if (range && (range.bottom < slice.top - bleed || range.top > slice.top + slice.height + bleed)) {
        first ??= range
        last = range
      } else {
        flush()
        parts.push(html)
      }
    }
    flush()
    parts.push('</div>')
    return parts.join('')
  }
}
