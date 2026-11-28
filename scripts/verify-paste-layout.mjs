import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const url = process.env.YERAN_TEST_URL || 'http://127.0.0.1:1420'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 840 }, permissions: ['clipboard-read', 'clipboard-write'] })
const page = await context.newPage()
const errors = []
page.on('pageerror', error => errors.push(error.message))

const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
const raw = () => page.evaluate(() => window.__yeran.getMarkdown())
const position = () => page.evaluate(() => {
  const editor = window.__yeran.editor
  const canvas = document.querySelector('.canvas')
  const { from, empty } = editor.state.selection
  const caret = editor.view.coordsAtPos(from)
  return { from, empty, caretX: caret.left, caretY: caret.top, scroll: canvas.scrollTop }
})
const reset = async (text, mode = 'pages', path = null) => {
  await page.evaluate(async ({ text, mode, path }) => {
    window.__yeran.viewMode.value = mode
    await window.__yeran.replaceDocument(text, path, null, false)
  }, { text, mode, path })
  await settle()
}
const atText = async text => {
  await page.evaluate(text => {
    const editor = window.__yeran.editor
    let position
    editor.state.doc.descendants((node, at) => {
      if (node.isTextblock && node.textContent === text) position = at + 1
    })
    if (position === undefined) throw Error(`Fixture not found: ${text}`)
    editor.commands.setTextSelection(position)
    editor.view.focus()
    const canvas = document.querySelector('.canvas')
    canvas.scrollTop += editor.view.coordsAtPos(position).top - canvas.getBoundingClientRect().top - 230
  }, text)
  await settle()
}
const writeClipboard = (text, html) => page.evaluate(async ({ text, html }) => {
  if (!html) return navigator.clipboard.writeText(text)
  await navigator.clipboard.write([new ClipboardItem({
    'text/plain': new Blob([text], { type: 'text/plain' }),
    'text/html': new Blob([html], { type: 'text/html' }),
  })])
}, { text, html })

const body = Array.from({ length: 48 }, (_, index) => `Original ${index + 1} ` + 'Existing content before and after the paste. '.repeat(5))
const lines = Array.from({ length: 55 }, (_, index) => `Inserted ${index + 1} ` + 'This paragraph should stay in the clipboard insertion. '.repeat(5))

try {
  await page.goto(url)
  await page.waitForFunction(() => window.__yeran)

  for (const { mode, format, path = null, menu = false } of [
    { mode: 'pages', format: 'text' },
    { mode: 'continuous', format: 'html' },
    { mode: 'pages', format: 'markdown', menu: true },
    { mode: 'pages', format: 'text', path: 'sample.txt' },
  ]) {
    const sep = path ? '\n' : '\n\n'
    await reset(body.join(sep), mode, path)
    await atText(body[17])
    const before = await position()
    assert.ok(before.scroll > 0)
    const markdown = await raw()
    const text = (format === 'markdown' ? ['## Inserted heading', ...lines] : lines).join(sep) + sep
    const html = format === 'html' ? lines.map(line => `<p>${line}</p>`).join('') + '<p></p>' : undefined
    await writeClipboard(text, html)
    if (menu) {
      await page.mouse.click(before.caretX + 2, before.caretY + 6, { button: 'right' })
      await page.getByRole('menuitem', { name: '粘贴', exact: true }).click()
    } else {
      await page.keyboard.press('Control+v')
    }
    await expect.poll(raw).toContain(lines.at(-1).trim())
    await settle()
    const after = await position()
    assert.ok(Math.abs(after.from - before.from) <= 2, JSON.stringify({ format, before, after }))
    assert.ok(Math.abs(after.caretY - before.caretY) < 70, JSON.stringify({ format, before, after }))
    assert.ok(Math.abs(after.scroll - before.scroll) < 90, JSON.stringify({ format, before, after }))
    await page.keyboard.press('Control+z')
    await expect.poll(raw).toBe(markdown)
    console.log(`PASS long ${format} paste in ${path ? 'TXT' : mode}${menu ? ' from the context menu' : ''} stays at the start and undoes in one step`)
  }

  await reset('Before after', 'continuous')
  await page.keyboard.press('Home')
  for (let index = 0; index < 7; index++) await page.keyboard.press('ArrowRight')
  await writeClipboard('small ')
  await page.keyboard.press('Control+v')
  await expect.poll(raw).toBe('Before small after')
  await page.keyboard.type('next ')
  await expect.poll(raw).toBe('Before small next after')
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+a')
  const copiedFrom = await position()
  await page.keyboard.press('Control+c')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Before small next after')
  assert.deepEqual(await position(), copiedFrom)
  console.log('PASS short paste keeps the caret at the end and copy preserves selection and scroll')

  const chinese = Array.from({ length: 36 }, () => '这一段中文用于检查同一份文稿在标准排版和紧凑排版下的换行、段间距与分页。'.repeat(5)).join('\n\n')
  await reset(chinese)
  const pages = () => page.evaluate(() => window.__yeran.getPageSlices().length)
  await expect.poll(pages).toBeGreaterThan(2)
  const standardPages = await pages()
  const standardText = await raw()
  await page.getByRole('button', { name: '页面设置', exact: true }).click()
  await page.getByLabel('排版预设', { exact: true }).selectOption('compact')
  await expect(page.getByLabel('字号', { exact: true })).toHaveValue('14')
  await expect(page.getByLabel('行距', { exact: true })).toHaveValue('1.5')
  await expect(page.getByLabel('段间距', { exact: true })).toHaveValue('8')
  await expect(page.getByLabel('页边距', { exact: true })).toHaveValue('15')
  await expect.poll(pages).toBeLessThan(standardPages)
  const compactPages = await pages()
  assert.equal(await raw(), standardText)
  await page.getByRole('button', { name: '关闭页面设置', exact: true }).click()
  const html = await page.evaluate(() => window.__yeran.createPrintHtml())
  const print = await context.newPage()
  await print.setContent(html)
  await expect(print.locator('.pdf-sheet')).toHaveCount(compactPages)
  await expect(print.locator('.pdf-sheet .paper-editor').first()).toHaveCSS('font-size', '14px')
  await expect(print.locator('.pdf-sheet .paper-editor > p').first()).toHaveCSS('margin-bottom', '8px')
  await print.close()
  await page.getByRole('button', { name: '缩小', exact: true }).click()
  await settle()
  assert.equal(await pages(), compactPages)
  await page.reload()
  await page.getByRole('button', { name: '页面设置', exact: true }).click()
  await expect(page.getByLabel('排版预设', { exact: true })).toHaveValue('compact')
  await page.getByLabel('段间距', { exact: true }).selectOption('0')
  await expect(page.getByLabel('排版预设', { exact: true })).toHaveValue('custom')
  await page.getByLabel('排版预设', { exact: true }).selectOption('standard')
  await expect(page.getByLabel('段间距', { exact: true })).toHaveValue('16')
  console.log(`PASS compact A4 layout reduced the Chinese fixture from ${standardPages} pages to ${compactPages}, matched print, and persisted across restart`)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
