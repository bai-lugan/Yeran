import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

const url = process.env.YERAN_TEST_URL || 'http://127.0.0.1:1420'
const out = '.oil-ui/yeran-release-five'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errors = []

async function open(width = 1280, height = 820) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('pageerror', error => errors.push(error.message))
  return page
}

const ready = page => page.waitForFunction(() => window.__yeran?.editor)
const activeId = page => page.evaluate(() => window.__yeran.activeId.value)
const activate = (page, id) => page.evaluate(id => window.__yeran.activateTab(id), id)
const reset = (page, markdown, dirty = false) => page.evaluate(
  ({ markdown, dirty }) => window.__yeran.replaceDocument(markdown, null, null, dirty),
  { markdown, dirty },
)

async function addTab(page) {
  const previous = await activeId(page)
  await page.getByRole('button', { name: '新建标签', exact: true }).click()
  await page.waitForFunction(id => window.__yeran.activeId.value !== id, previous)
  return activeId(page)
}

async function assertTabRevealed(page, list, item, axis) {
  await expect.poll(() => page.locator(list).evaluate((scroller, { item, axis }) => {
    const outer = scroller.getBoundingClientRect()
    const inner = scroller.querySelector(item)?.getBoundingClientRect()
    if (!inner) return false
    return axis === 'x'
      ? inner.left >= outer.left - 1 && inner.right <= outer.left + scroller.clientWidth + 1
      : inner.top >= outer.top - 1 && inner.bottom <= outer.top + scroller.clientHeight + 1
  }, { item, axis })).toBe(true)
}

try {
  const page = await open(1280, 675)
  await page.goto(url)
  await ready(page)

  await reset(page, '# 同名测试\n\n第一份正文', true)
  const first = await activeId(page)
  const second = await addTab(page)
  await reset(page, '# 同名测试\n\n第二份正文', true)
  await expect(page.getByRole('tab').filter({ hasText: '同名测试.md' })).toHaveCount(2)
  await page.evaluate(() => {
    window.__saveNames = []
    window.showSaveFilePicker = ({ suggestedName }) => {
      window.__saveNames.push(suggestedName)
      return new Promise((resolve, reject) => {
        window.__saveNext = (cancel = false) => {
          if (cancel) { reject(new DOMException('Cancelled', 'AbortError')); return }
          resolve({
            name: suggestedName,
            getFile: async () => new File([], suggestedName, { lastModified: 1000 }),
            createWritable: async () => ({
              write: async content => { window.__written = await new Blob([content]).text() },
              close: async () => {},
            }),
          })
        }
      })
    }
  })
  await page.locator('.save-all-btn').click()
  const progress = page.locator('.batch-save-progress')
  await expect(progress).toContainText('正在保存第 1 / 2 份')
  await expect(progress).toContainText('同名测试.md')
  await page.waitForFunction(() => window.__saveNames.length === 1)
  assert.equal(await activeId(page), second)
  await page.screenshot({ path: out + '/batch-save.png' })
  await page.evaluate(() => window.__saveNext())
  await expect(progress).toContainText('正在保存第 2 / 2 份')
  await expect(progress).toContainText('同名测试 (2).md')
  await page.waitForFunction(() => window.__saveNames.length === 2)
  await page.evaluate(() => window.__saveNext(true))
  await expect(progress).toHaveCount(0)
  assert.deepEqual(await page.evaluate(() => window.__saveNames), ['同名测试.md', '同名测试 (2).md'])
  assert.match(await page.evaluate(() => window.__written), /第一份正文/)
  assert.match(await page.evaluate(() => window.__yeran.getMarkdown()), /第二份正文/)
  assert.deepEqual(await page.evaluate(() => window.__yeran.tabs.value.map(tab => tab.dirty)), [false, true])
  console.log('PASS batch save shows the target and survives cancelling the second draft')

  for (let index = 0; index < 10; index++) {
    await addTab(page)
    await reset(page, '# 条目 ' + index + ' 阅读位置测试')
  }
  await assertTabRevealed(page, '.document-tabs', '.document-tab.active', 'x')
  await assertTabRevealed(page, '.explorer-editors', '.explorer-editor.active', 'y')
  await page.getByRole('button', { name: '打开的文稿列表', exact: true }).click()
  const list = page.getByRole('dialog', { name: '打开的文稿列表' })
  await expect(list.getByRole('option', { selected: true })).toContainText('条目 9')
  await list.getByRole('textbox').fill('同名测试')
  await expect(list.getByRole('option')).toHaveCount(2)
  await list.getByRole('option').first().click()
  assert.equal(await activeId(page), first)
  await assertTabRevealed(page, '.document-tabs', '.document-tab.active', 'x')
  await assertTabRevealed(page, '.explorer-editors', '.explorer-editor.active', 'y')
  await page.locator('.document-tab.active').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: '保存此标签' })).toBeVisible()
  await page.keyboard.press('Escape')
  console.log('PASS overflowing tabs and the sidebar reveal the active draft')

  await page.setViewportSize({ width: 760, height: 560 })
  await page.getByRole('button', { name: '页面设置', exact: true }).click()
  const panel = page.getByRole('region', { name: '页面设置' })
  await expect(panel).toBeVisible()
  const edges = await page.evaluate(() => ({
    right: document.querySelector('.canvas').getBoundingClientRect().right,
    left: document.querySelector('.settings-panel').getBoundingClientRect().left,
    width: document.querySelector('.canvas').clientWidth,
  }))
  assert.ok(edges.right <= edges.left + 1 && edges.width > 380)
  await expect(page.locator('.settings-scroll-hint')).toBeVisible()
  await expect(panel.getByRole('combobox', { name: '排版预设' })).toBeVisible()
  await page.screenshot({ path: out + '/narrow-settings.png' })
  const settings = panel.locator('.settings-controls')
  await settings.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(page.locator('.settings-scroll-hint')).toBeHidden()
  await panel.getByRole('button', { name: '关闭页面设置' }).click()
  const mode = page.locator('.view-mode-btn')
  await expect(mode).toHaveText('分页')
  await mode.click()
  await expect(mode).toHaveText('连续')
  await expect(mode).toHaveAttribute('aria-pressed', 'true')
  await mode.click()
  await expect(mode).toHaveText('分页')
  await page.close()
  console.log('PASS narrow settings stay beside the page and the mode label reflects the current view')

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
