import { connectNative, nativePage } from './native-test.mjs'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

await mkdir('.oil-ui/office-safety', { recursive: true })
const root = await mkdtemp(path.resolve('.oil-ui/office-safety/check-'))
const docs = path.join(root, 'docs')
const folder = path.join(docs, 'bundle.textbundle')
await mkdir(folder, { recursive: true })
const document = path.join(docs, 'fixture.md')
const outside = path.join(root, 'outside.md')
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')
await writeFile(path.join(docs, 'image.png'), png)
await writeFile(path.join(root, 'outside.png'), png)
await writeFile(outside, 'original outside document')
await writeFile(document, '| Heading A | Heading B |\n| --- | --- |\n| A | B |\n\n![Allowed](image.png)\n\n![Blocked](../outside.png)')
await writeFile(path.join(folder, 'info.json'), '{"version":2}')
await writeFile(path.join(folder, 'text.md'), 'Before')
await writeFile(path.join(folder, 'extra.txt'), 'Retain this file')
await symlink(root, path.join(docs, 'jump'), 'junction')
await symlink(root, path.join(docs, 'fixture.assets'), 'junction')

const browser = await connectNative()
try {
  const page = await nativePage(browser)
  page.setDefaultTimeout(12000)
  const invoke = (cmd, args) => page.evaluate(({cmd, args}) => window.__TAURI_INTERNALS__.invoke(cmd, args), {cmd, args})
  await page.evaluate(file => {
    const original = window.fetch
    window.fetch = (url, options) => decodeURIComponent(String(url)).endsWith('plugin:dialog|open')
      ? Promise.resolve(new Response(JSON.stringify([file]), { headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' } }))
      : original(url, options)
  }, document)
  await page.keyboard.press('Control+o')
  await page.locator('img[alt=Allowed]').waitFor()
  await page.waitForFunction(() => document.querySelector('img[alt=Allowed]')?.naturalWidth > 0)
  assert.equal(await page.locator('img[alt=Blocked]').getAttribute('src'), '')
  await assert.rejects(invoke('read_image_asset', {path: '../outside.png', documentPath: document}))
  await assert.rejects(invoke('read_image_asset', {path: 'jump/outside.png', documentPath: document}))
  await assert.rejects(invoke('save_image_asset', {documentPath: document, filename: 'invalid.png', data: [...png]}))
  await assert.rejects(stat(path.join(root, 'invalid.png')))
  await assert.rejects(invoke('resolve_document_path', {base: document, href: '../outside.md'}))
  console.log('PASS native image preview and document links enforce the directory boundary')

  await page.locator('th').first().click()
  await page.keyboard.press('Control+a')
  assert.equal(await page.evaluate(() => getSelection().toString()), 'Heading A')
  await page.keyboard.press('Tab')
  await page.keyboard.insertText('NextCell')
  assert.match(await page.locator('th').nth(1).textContent(), /NextCell/)
  await page.locator('.paper-editor').evaluate(el => {
    const data = new DataTransfer()
    data.setData('text/plain', '42\t中文')
    data.setData('text/html', '<table><tr><td x:num="42">42</td><td>中文</td></tr></table>')
    data.items.add(new File(['fallback'], 'fallback.png', {type: 'image/png'}))
    el.dispatchEvent(new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: data}))
  })
  assert.equal(await page.locator('.paper-editor img').count(), 2)
  assert.match(await page.locator('.table-plus').textContent(), /42中文/)
  console.log('PASS installed-code WebView table shortcuts and HTML-over-image clipboard priority')

  const pkg = [{name: 'info.json', data: [...Buffer.from('{"version":2}')]}, {name: 'text.md', data: [...Buffer.from('After')]}]
  await assert.rejects(invoke('write_textbundle', {path: folder, files: pkg, expectedModified: null}))
  assert.equal(await readFile(path.join(folder, 'text.md'), 'utf8'), 'Before')
  const {modified} = await invoke('document_status', {path: folder})
  await assert.rejects(invoke('write_textbundle', {path: folder, files: [...pkg, {name: '../outside.md', data: [99]}], expectedModified: modified}))
  await invoke('write_textbundle', {path: folder, files: pkg, expectedModified: modified})
  assert.equal(await readFile(path.join(folder, 'text.md'), 'utf8'), 'After')
  assert.equal(await readFile(path.join(folder, 'extra.txt'), 'utf8'), 'Retain this file')
  assert.equal(await readFile(outside, 'utf8'), 'original outside document')
  console.log('PASS TextBundle refuses an unconfirmed replacement or traversal and preserves omitted files')

  const pdf = path.join(root, 'result.pdf')
  const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body><h1>PDF export</h1></body></html>'
  await assert.rejects(invoke('export_pdf', {html, path: outside}))
  assert.equal(await readFile(outside, 'utf8'), 'original outside document')
  await invoke('export_pdf', {html, path: pdf})
  assert.ok((await stat(pdf)).size > 1000)
  console.log('PASS PDF export validates the destination and renders a real PDF')
} finally {
  await browser.close()
}
