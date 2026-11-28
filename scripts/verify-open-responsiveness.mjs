import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

const origin = process.env.YERAN_TEST_URL || 'http://tauri.localhost'
const dist = process.env.YERAN_TEST_DIST || 'dist'
const { app: { security: { csp } } } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'))
const browser = await chromium.launch({ channel: 'msedge', headless: true })

try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  if (!process.env.YERAN_TEST_URL) await page.route(origin + '/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname !== '/' && pathname !== '/favicon.svg' && !pathname.startsWith('/assets/')) return route.fulfill({ status: 404 })
    return route.fulfill({ path: dist + (pathname === '/' ? '/index.html' : pathname), headers: { 'Content-Security-Policy': csp } })
  })
  await page.addInitScript(() => {
    const base = 'C:/fixture/'
    const args = [base + 'initial.md']
    const callbacks = new Map()
    const listeners = new Map()
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='), c => c.charCodeAt(0)).buffer
    const content = {
      'initial.md': '# Local double-click',
      'images.md': '# Image document\n\n![Slow](slow.png)\n\n![Fast](fast.png)\n\n![Outside](../outside.png)',
      'dropped.md': '# Dropped local document',
    }
    const versions = {}
    window.savedFiles = []
    const emit = (event, payload) => callbacks.get(listeners.get(event))?.({ event, id: 1, payload })
    window.openFromExplorer = name => { args.push(base + name); emit('yeran-open-files') }
    window.dropFromExplorer = name => emit('tauri://drag-drop', { paths: [base + name], position: { x: 400, y: 300 } })
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' } },
      transformCallback(callback) { const id = callbacks.size + 1; callbacks.set(id, callback); return id },
      async invoke(command, data) {
        switch (command) {
          case 'plugin:event|listen':
            listeners.set(data.event, data.handler)
            window.dragListening = listeners.has('tauri://drag-drop')
            return listeners.size
          case 'take_open_file': return args.shift() || null
          case 'document_status': return { modified: versions[data.path] || '1', missing: false }
          case 'write_document': {
            const modified = String(Number(versions[data.path] || '1') + 1)
            if (data.expectedModified !== (versions[data.path] || '1')) throw new Error('External edit')
            versions[data.path] = modified
            window.savedFiles.push(data)
            return { path: data.path, modified }
          }
          case 'plugin:dialog|save': return base + 'export.pdf'
          case 'export_pdf': window.exportedHtml = data.html; return
          case 'read_document': {
            const doc = { path: data.path, content: content[data.path.split('/').at(-1)], modified: '1' }
            if (data.path.endsWith('dropped.md')) return new Promise(resolve => { window.releaseDocument = () => resolve(doc) })
            return doc
          }
          case 'read_image_asset':
            if (data.path.startsWith('../')) throw new Error('Outside document directory')
            if (data.path === 'slow.png') return new Promise(resolve => { window.releaseImage = () => resolve(png) })
            return png
        }
      },
    }
  })
  const editor = page.locator('#app .paper-editor')
  await page.goto(origin)
  await expect(editor.getByRole('heading', { name: 'Local double-click' })).toBeVisible()
  const sourceButton = page.getByRole('button', { name: '源码', exact: true })
  const sourceInput = page.getByLabel('Markdown 源码内容')
  const apply = page.getByRole('button', { name: '应用修改', exact: true })
  await sourceButton.click()
  await apply.click()
  assert.deepEqual(await page.evaluate(() => window.savedFiles), [])
  await sourceButton.click()
  await sourceInput.fill('# Local double-click\n\nSource edits save to disk.')
  await expect(editor).not.toContainText('Source edits save to disk.')
  assert.deepEqual(await page.evaluate(() => window.savedFiles), [])
  await apply.click()
  await expect(editor).toContainText('Source edits save to disk.')
  await page.waitForFunction(() => window.savedFiles.some(file =>
    file.path.endsWith('/initial.md') && file.content.includes('Source edits save to disk.') && file.failIfMissing))
  console.log('PASS source edits apply and auto-save to the existing Markdown file')

  await page.evaluate(() => window.openFromExplorer('images.md'))
  await expect(editor.getByRole('heading', { name: 'Image document' })).toBeVisible()
  await page.waitForFunction(() => window.releaseImage)
  await page.getByRole('button', { name: '新建标签', exact: true }).click()
  await expect(editor.getByRole('heading', { name: 'Image document' })).toHaveCount(0, { timeout: 3000 })
  console.log('PASS pending images do not block switching away from an opened document')

  await page.waitForFunction(() => window.dragListening)
  await page.evaluate(() => window.dropFromExplorer('dropped.md'))
  await page.waitForFunction(() => window.releaseDocument)
  await expect(page.getByRole('status').filter({ hasText: '正在打开文稿' })).toBeVisible()
  await editor.locator('p').first().click()
  await page.keyboard.insertText('Still editable while reading')
  await expect(editor).toContainText('Still editable while reading')
  await page.evaluate(() => window.releaseDocument())
  await expect(editor.getByRole('heading', { name: 'Dropped local document' })).toBeVisible()
  console.log('PASS an Explorer drop opens its local Markdown while the previous tab stays editable during IPC')

  await page.getByRole('tab', { name: /images\.md/ }).click()
  await expect(editor.locator('img[alt=Fast]')).toHaveAttribute('src', /^blob:/)
  await expect(editor.locator('img[alt=Outside]')).toHaveAttribute('src', '')
  await editor.getByRole('heading', { name: 'Image document' }).click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' edited')
  await page.getByRole('button', { name: '导出 PDF', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '正在处理文稿' })).toBeVisible()
  assert.equal(await page.evaluate(() => window.exportedHtml), undefined)
  await page.evaluate(() => window.releaseImage())
  await expect(editor.locator('img[alt=Slow]')).toHaveAttribute('src', /^blob:/)
  await expect(editor.getByRole('heading', { name: 'Image document edited' })).toBeVisible()
  await page.waitForFunction(() => window.exportedHtml)
  assert.match(await page.evaluate(() => window.exportedHtml), /<img(?=[^>]*src="data:image\/png)(?=[^>]*alt="Slow")/)
  assert.deepEqual(errors, [])
  console.log('PASS late previews survive edits and export, and rejected images stay blocked')
} finally {
  await browser.close()
}
