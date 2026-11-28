import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage()
const table = '| Heading A | Heading B |\n| --- | --- |\n| A | B |\n\nAfter table'
const reset = text => page.evaluate(text => window.__yeran.replaceDocument(text, null, null), text)
const position = () => page.evaluate(() => {
  const { selection } = window.__yeran.editor.state
  return { text: selection.$from.parent.textContent, count: selection.to - selection.from }
})
const paste = (text, html) => page.locator('.paper-editor').evaluate((el, {text, html}) => {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  if (html) data.setData('text/html', html)
  data.items.add(new File(['image fallback'], 'office.png', { type: 'image/png' }))
  el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
}, {text, html})

try {
  await page.goto(process.env.YERAN_TEST_URL || 'http://127.0.0.1:1420')
  await page.waitForFunction(() => !!window.__yeran?.editor)
  await reset(table)
  await page.locator('th').first().click()
  await page.keyboard.press('Control+a')
  assert.deepEqual(await position(), {text: 'Heading A', count: 9})
  await page.keyboard.press('Control+a')
  assert.deepEqual(await position(), {text: 'Heading A', count: 9})
  await page.keyboard.press('Shift+Tab')
  assert.equal((await position()).text, 'Heading A')
  await page.keyboard.press('Tab')
  assert.equal((await position()).text, 'Heading B')
  console.log('PASS cell-only Ctrl+A, first-cell Shift+Tab and forward Tab')

  const rich = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><!--StartFragment--><table><tr><td x:num="42">42</td><td><b>中文</b></td></tr><tr><td>Text</td><td>Next</td></tr></table><!--EndFragment--></body></html>'
  await reset('')
  await page.locator('.paper-editor p').first().click()
  await paste('42\t中文\r\nText\tNext', rich)
  assert.deepEqual(await page.locator('.table-plus td').allTextContents(), ['42', '中文', 'Text', 'Next'])
  assert.equal(await page.locator('.table-plus strong').textContent(), '中文')
  assert.equal(await page.locator('.paper-editor img').count(), 0)
  const saved = await page.evaluate(() => window.__yeran.getMarkdown())
  await reset(saved)
  assert.deepEqual(await page.locator('.table-plus td').allTextContents(), ['42', '中文', 'Text', 'Next'])
  console.log('PASS Excel-style HTML outranks image and TSV')

  await page.locator('.table-plus td').first().click()
  await paste('"Line 1\nLine 2"\tNew\r\nAgain\tEnd', '<p><img src="cid:excel-fallback"></p>')
  assert.equal(await page.locator('.table-plus td').first().locator('br:not(.ProseMirror-trailingBreak)').count(), 1)
  assert.deepEqual(await page.locator('.table-plus td').allTextContents(), ['Line 1Line 2', 'New', 'Again', 'End'])
  console.log('PASS TSV fallback fills existing cells and keeps a quoted newline')

  await page.locator('.table-plus td').first().hover()
  await page.locator('.table-block-handle').click()
  const data = await page.locator('.paper-editor').evaluate(el => {
    const clipboardData = new DataTransfer()
    el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }))
    return { text: clipboardData.getData('text/plain'), html: clipboardData.getData('text/html') }
  })
  assert.equal(data.text, '"Line 1\nLine 2"\tNew\r\nAgain\tEnd')
  assert.match(data.html, /<table[\s>]/)
  assert.match(data.html, /<td[\s>]/)
  console.log('PASS whole table copies as both HTML and TSV')

  await reset('')
  await page.locator('.paper-editor p').first().click()
  await paste(data.text, data.html)
  assert.deepEqual(await page.locator('.table-plus td').allTextContents(), ['Line 1Line 2', 'New', 'Again', 'End'])
  console.log('PASS editable round trip with Yeran HTML')

  await reset('')
  await page.locator('.paper-editor p').first().click()
  const word = '<p>From Word</p><table class="MsoTableGrid"><tr><td colspan="2"><p>Merged</p></td></tr><tr><td><p>Left</p><p>Next line</p></td><td><p>Right</p></td></tr></table><p>After Word</p>'
  await paste('From Word\r\nMerged\r\nLeft\tRight', word)
  assert.equal(await page.locator('.table-plus td').first().getAttribute('colspan'), '2')
  assert.equal(await page.locator('.table-plus td').nth(1).locator('p').count(), 2)
  assert.match(await page.locator('.paper-editor').textContent(), /From Word.*After Word/s)
  await reset(await page.evaluate(() => window.__yeran.getMarkdown()))
  assert.equal(await page.locator('.table-plus td').first().getAttribute('colspan'), '2')
  console.log('PASS Word-style HTML keeps merged cells and surrounding paragraphs on reopen')

  await reset('Above\n\n```python\nprint(42)\n```\n\n```mermaid\nflowchart TD\nA --> B\n```')
  await page.locator('.mermaid-preview svg').waitFor()
  const graph = page.locator('.mermaid-block')
  await page.locator('.paper-editor p').first().hover()
  assert.equal(await graph.locator('.code-controls').evaluate(el => getComputedStyle(el).opacity), '0')
  const before = await graph.boundingBox()
  await graph.locator('svg').hover()
  assert.equal(await graph.locator('.code-controls').evaluate(el => getComputedStyle(el).opacity), '1')
  assert.equal((await graph.boundingBox()).height, before.height)
  console.log('PASS Mermaid controls appear on hover without changing layout')
} finally {
  await browser.close()
}
