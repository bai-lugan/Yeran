import type { Editor } from '@tiptap/core'
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model'
import { handlePaste as pasteCells } from '@tiptap/pm/tables'

export function tableRows(slice: Slice) {
  let content = slice.content
  if (content.childCount === 1 && content.firstChild!.type.spec.tableRole === 'table') {
    content = content.firstChild!.content
  }
  const rows: PMNode[] = []
  content.forEach(node => { if (node.type.spec.tableRole === 'row') rows.push(node) })
  return rows.length === content.childCount && rows.length ? rows : null
}

export function tableClipboardText(slice: Slice): string | undefined {
  // A text selection inside one cell can have table wrappers in its slice.
  if (slice.openStart > 2 || slice.openEnd > 2) return
  const rows = tableRows(slice)
  if (!rows) return
  const grid: string[][] = rows.map(() => [])
  rows.forEach((row, index) => {
    const values = grid[index]!
    let column = 0
    row.forEach(cell => {
      while (values[column] !== undefined) column++
      const text = cell.textBetween(0, cell.content.size, '\n', node => node.type.name === 'hardBreak' ? '\n' : '')
      values[column] = /["\t\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
      for (let y = index; y < Math.min(rows.length, index + cell.attrs.rowspan); y++) {
        for (let x = column; x < column + cell.attrs.colspan; x++) grid[y]![x] ??= ''
      }
      column += cell.attrs.colspan
    })
  })
  return grid.map(row => row.join('\t')).join('\r\n')
}

function parseTsv(text: string): string[][] | null {
  // Word often has tabs in ordinary rich text. Call this only when no HTML
  // table was parsed, and require a rectangular range.
  if (!text.includes('\t') || text.length > 2_000_000) return null
  const rows: string[][] = [[]]
  let value = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '"' && quoted) {
      if (text[i + 1] === '"') { value += '"'; i++ }
      else quoted = false
    } else if (char === '"' && !value) {
      quoted = true
    } else if (!quoted && (char === '\t' || char === '\n' || char === '\r')) {
      rows.at(-1)!.push(value); value = ''
      if (char !== '\t') {
        if (char === '\r' && text[i + 1] === '\n') i++
        rows.push([])
      }
    } else value += char
  }
  rows.at(-1)!.push(value)
  if (rows.length > 1 && rows.at(-1)!.length === 1 && rows.at(-1)![0] === '') rows.pop()
  const columns = rows[0]!.length
  return !quoted && columns >= 2 && rows.length * columns <= 10000 && rows.every(row => row.length === columns) ? rows : null
}

export function pasteTableClipboard(editor: Editor, event: ClipboardEvent, slice: Slice, plain: boolean) {
  const data = event.clipboardData
  if (!data || plain || editor.storage.codeFences.literalPaste || data.types.includes('application/x-yeran-plain-text') ||
      editor.storage.plainTextMode.enabled || editor.state.selection.$from.parent.type.spec.code) return false

  const rows = tableRows(slice)
  if (rows && slice.openStart <= 4 && slice.openEnd <= 4 && /<table[\s>]/i.test(data.getData('text/html'))) {
    // The table plugin fills cells at the caret. Leave normal HTML insertion
    // to ProseMirror outside a table so surrounding Word paragraphs survive.
    return pasteCells(editor.view, event, slice)
  }

  const html = data.getData('text/html')
  const text = data.getData('text/plain')
  if (html && !(/<table[\s>]/i.test(html) || data.files.length)) return false
  const grid = parseTsv(text)
  if (!grid) return false
  const schema = editor.schema
  const inTable = editor.isActive('table')
  const table = schema.nodes.table!.create(null, grid.map((row, index) => schema.nodes.tableRow!.create(null, row.map(value => {
    const content = value.split(/\r\n?|\n/).flatMap((line, i) => [
      ...(i ? [schema.nodes.hardBreak!.create()] : []),
      ...(line ? [schema.text(line)] : []),
    ])
    const type = index === 0 && !inTable ? schema.nodes.tableHeader! : schema.nodes.tableCell!
    return type.create(null, schema.nodes.paragraph!.create(null, content))
  }))))
  const insertion = new Slice(Fragment.from(table), 0, 0)
  if (pasteCells(editor.view, event, insertion)) return true
  editor.view.dispatch(editor.state.tr.replaceSelection(insertion).setMeta('paste', true).scrollIntoView())
  return true
}
