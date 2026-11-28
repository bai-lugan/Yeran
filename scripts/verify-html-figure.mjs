import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { PNG } from 'playwright-core/lib/utilsBundle'

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const origin = process.env.YERAN_TEST_URL || 'http://tauri.localhost'
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
try {
  if (!process.env.YERAN_TEST_URL) {
    const { app: { security: { csp } } } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'))
    await page.route(origin + '/**', route => {
      const path = new URL(route.request().url()).pathname
      return route.fulfill({ path: 'dist' + (path === '/' ? '/index.html' : path), headers: { 'Content-Security-Policy': csp } })
    })
  }
  const external = []
  await page.route('https://figure-resource.invalid/**', route => {
    external.push(route.request().url())
    return route.abort()
  })
  await page.goto(origin)
  const sourceButton = page.getByRole('button', { name: '源码', exact: true })
  const textarea = page.getByLabel('Markdown 源码内容')
  const figure = page.locator('.paper-editor .html-figure-block')
  const image = figure.locator('.mermaid-preview img')
  await page.getByRole('button', { name: '新建标签', exact: true }).click()
  await page.locator('.paper-editor p').first().click()
  await page.keyboard.type('/html')
  await page.getByRole('option', { name: /HTML 图表/ }).click()
  await expect(image).toHaveAttribute('alt', '项目进度')
  const source = `<!doctype html><html><head><meta name="yeran-canvas" content="800x300">
<title>Figure test</title><style>
body { margin:0; display:grid; grid-template-columns:1fr 1fr; background:#fff }
.bar { height:200px; background:#10a070; animation:pulse 1.2s steps(1) infinite }
@keyframes pulse { 0%,100% {background:#10a070} 50% {background:#9a20c0} }
</style></head><body><div class="bar"></div><h1>Progress</h1>
<img src="https://figure-resource.invalid/image.png">
<script>window.figureScriptRan=true</script></body></html>`
  const fence = '```'
  await sourceButton.click()
  await textarea.fill([fence+'html-figure', source, fence, '', fence+'html', '<b>Literal HTML example</b>', fence].join('\n'))
  await page.getByRole('button', { name: '应用修改', exact: true }).click()
  await image.evaluate(img => img.decode())
  assert.equal(await image.evaluate(img => img.naturalWidth), 800)
  await expect(figure.locator('pre')).toBeHidden()
  await expect(page.getByText('<b>Literal HTML example</b>', { exact: true })).toBeVisible()
  const colors = new Set()
  for (let i = 0; i < 16 && colors.size < 2; i++) {
    const { width, height, data } = PNG.sync.read(await image.screenshot())
    const pixel = (Math.floor(height/4)*width+Math.floor(width/4))*4
    colors.add(Array.from(data.subarray(pixel,pixel+3)).join(','))
    await page.waitForTimeout(110)
  }
  assert.deepEqual([...colors].sort(), ['154,32,192','16,160,112'].sort(), 'CSS animation paints both chart colors')
  await image.click()
  await expect(figure.locator('pre')).toBeVisible()
  await sourceButton.click()
  assert.ok((await textarea.inputValue()).includes(source), 'complete figure source survives Markdown serialization')
  await page.getByRole('button', { name: '应用修改', exact: true }).click()
  await page.getByRole('button', { name: '打印', exact: true }).click()
  const frame = page.locator('.direct-print-frame')
  const html = await frame.getAttribute('srcdoc')
  const printPage = await browser.newPage()
  await printPage.setContent(html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">'))
  const printed = printPage.locator('.html-figure-block img').first()
  await printed.evaluate(img => img.decode())
  assert.equal(await printPage.locator('.html-figure-block pre').count(), 0)
  await mkdir('.oil-ui/html-figure', { recursive: true })
  await printPage.pdf({ path: '.oil-ui/html-figure/figure.pdf', preferCSSPageSize: true, printBackground: true })
  assert.equal(await page.evaluate(() => !!window.figureScriptRan), false)
  assert.deepEqual(external, [])
  console.log('PASS Markdown round trip, animated CSS grid, literal HTML fences, isolated resources, A4 PDF export')
  const demo = await readFile('examples/HTML-figure-demo.md', 'utf8')
  await sourceButton.click()
  const lead = Array.from({ length: 18 }, (_, index) => 'Page lead ' + index).join('\n\n')
  await textarea.fill(lead+'\n\n'+demo+'\n\nFollowing paragraph')
  await page.getByRole('button', { name: '应用修改', exact: true }).click()
  await expect(image).toHaveAttribute('alt', '五个阶段的交付进度')
  assert.ok((await image.boundingBox()).width > 400, 'page boundary keeps the full figure width')
  await page.getByRole('button', { name: '打印', exact: true }).click()
  await expect(frame).not.toHaveAttribute('srcdoc', html)
  await printPage.setContent(await frame.getAttribute('srcdoc'))
  await expect(printPage.locator('.pdf-sheet')).toHaveCount(2)
  await printed.evaluate(img => img.decode())
  await printPage.pdf({ path: '.oil-ui/html-figure/cards.pdf', preferCSSPageSize: true, printBackground: true })
  console.log('PASS five-row example opens and exports')
} finally {
  await browser.close()
}
