import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

const dev = process.env.YERAN_TEST_URL
const origin = dev || 'http://tauri.localhost'
const dist = process.env.YERAN_TEST_DIST || 'dist'
const { app: { security: { csp } } } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'))
const browser = await chromium.launch({ channel: 'msedge', headless: true })

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  if (!dev) await page.route(origin + '/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path !== '/' && path !== '/favicon.svg' && !path.startsWith('/assets/')) return route.fulfill({ status: 404 })
    return route.fulfill({ path: dist + (path === '/' ? '/index.html' : path), headers: { 'Content-Security-Policy': csp } })
  })
  await page.goto(origin)
  const editor = page.locator('.paper-editor')
  const source = page.getByLabel('Markdown 源码内容')
  const sourceButton = page.getByRole('button', { name: '源码', exact: true })
  const applyButton = page.getByRole('button', { name: '应用修改', exact: true })
  const aligned = (align, body) => `<!-- yeran:align=${align} -->\n\n${body}`

  async function apply(markdown) {
    await sourceButton.click()
    await source.evaluate((textarea, value) => { textarea.value = value }, markdown)
    const started = performance.now()
    await applyButton.click()
    await expect(source).toHaveCount(0, { timeout: 3500 })
    return Math.round(performance.now() - started)
  }

  const alignedMarkdown = [
    aligned('center', 'Centered title\n=============='),
    aligned('right', 'First line\nSecond line'),
    ...Array.from({ length: 48 }, (_, index) =>
      aligned(index % 2 ? 'justify' : 'center', `Aligned paragraph ${index + 1}`)),
    'Last ordinary paragraph',
  ].join('\n\n')
  const alignedMs = await apply(alignedMarkdown)
  await expect(editor.getByRole('heading', { name: 'Centered title' })).toHaveCSS('text-align', 'center')
  await expect(editor.locator('p').filter({ hasText: 'First line' })).toHaveCSS('text-align', 'right')
  await expect(editor.locator('p')).toHaveCount(50)
  await expect(editor.getByText('Aligned paragraph 48', { exact: true })).toHaveCSS('text-align', 'justify')
  assert.equal(await editor.getByText('Last ordinary paragraph').getAttribute('style'), null)
  console.log(`PASS 50 aligned blocks apply in ${alignedMs} ms`)

  if (dev) {
    const tokenizers = () => page.evaluate(() => {
      const extensions = window.__yeran.editor.markdown.instance.defaults.extensions
      return [extensions.block.length, extensions.inline.length, extensions.startBlock.length, extensions.startInline.length]
    })
    const original = await tokenizers()
    for (let i = 0; i < 8; i++) await page.getByRole('button', { name: '新建标签', exact: true }).click()
    assert.deepEqual(await tokenizers(), original)
    console.log('PASS custom tokenizers stay local to each editor')
  }

  const unclosed = 'example text <script without closing angle bracket here\n'.repeat(7000)
  const unclosedMs = await apply(unclosed + 'Last literal line')
  await expect(editor).toContainText('example text <script without closing angle bracket here')
  await expect(editor).toContainText('Last literal line')
  console.log(`PASS incomplete tags remain literal and apply in ${unclosedMs} ms`)

  await apply([
    'Hello <strong title="x<y">bold</strong>, formula $x<y$.',
    '`<script>literal code</script>`',
    '<script>drop-script-content</script>',
    '<iframe>drop-iframe-content</iframe>',
  ].join('\n\n'))
  await expect(editor).toContainText('bold')
  if (dev) {
    const tokens = await page.evaluate(() =>
      window.__yeran.editor.markdown.instance.Lexer.lexInline('<strong title="x<y">bold</strong>', window.__yeran.editor.markdown.instance.defaults))
    assert.ok(tokens.some(token => token.type === 'html' && token.raw === '<strong title="x<y">'))
  }
  await expect(editor.locator('code')).toHaveText('<script>literal code</script>')
  await expect(editor).not.toContainText('drop-script-content')
  await expect(editor).not.toContainText('drop-iframe-content')
  await sourceButton.click()
  assert.match(await source.inputValue(), /\$x<y\$/)
  assert.deepEqual(errors, [])
  console.log('PASS quoted HTML attributes, formula text and code examples survive parsing')
} finally {
  await browser.close()
}
