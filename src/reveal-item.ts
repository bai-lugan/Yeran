export function revealItem(scroller: HTMLElement, item: HTMLElement, axis: 'inline' | 'block') {
  if (!scroller.getClientRects().length) return
  const outer = scroller.getBoundingClientRect(), inner = item.getBoundingClientRect()
  const horizontal = axis === 'inline'
  const start = horizontal ? outer.left + scroller.clientLeft : outer.top + scroller.clientTop
  const end = start + (horizontal ? scroller.clientWidth : scroller.clientHeight)
  const itemStart = horizontal ? inner.left : inner.top, itemEnd = horizontal ? inner.right : inner.bottom
  const delta = itemStart < start ? itemStart - start : Math.max(0, itemEnd - end)
  if (horizontal) scroller.scrollLeft += delta
  else scroller.scrollTop += delta
}
