import assert from 'node:assert/strict'
import { chromium, expect } from '@playwright/test'

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const url = process.env.YERAN_TEST_URL || 'http://127.0.0.1:1420'
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))

const longDocument = Array.from({ length: 100 }, (_, index) =>
  `## 第 ${index + 1} 段\n\n${'每段正文用于检查阅读位置。'.repeat(26)}`).join('\n\n')
const reset = (text, path = null) => page.evaluate(async ({text,path}) => window.__yeran.replaceDocument(text,path,null,false), {text,path})
const pauseForLayout = () => page.evaluate(async () => { for (let i = 0; i < 8; i++) await new Promise(requestAnimationFrame) })
const relativeY = target => target.evaluate(el => el.getBoundingClientRect().top - document.querySelector('.canvas').getBoundingClientRect().top)
const sameHeight = (target, before, tolerance = 4) => expect.poll(async () => Math.abs(await relativeY(target) - before)).toBeLessThan(tolerance)
const toggle = () => page.locator('.view-mode-btn').click()

try {
  await page.addInitScript(() => {
    localStorage.setItem('yeran.auto-save.v1', 'false')
    const data = new Map([
      ['甲/纪要.md', { text: '# 项目甲', stamp: 10 }],
      ['乙/纪要.md', { text: '# 项目乙', stamp: 10 }],
    ])
    const file = path => ({
      kind: 'file', path, name: path.split('/').at(-1),
      async getFile() { const entry = data.get(path); return new File([entry.text], this.name, {lastModified:entry.stamp}) },
      async createWritable() {
        let text
        return { async write(value) { text = await new Blob([value]).text() }, async close() { data.set(path, {text, stamp:Date.now()}) } }
      },
    })
    const dir = name => ({kind:'directory',name,async *entries() {
      for (const path of data.keys()) if (path.startsWith(`${name}/`)) { const handle = file(path); yield [handle.name,handle] }
    }})
    window.showDirectoryPicker = async () => ({kind:'directory',name:'工作区',async *entries() {
      yield ['甲',dir('甲')]; yield ['乙',dir('乙')]
    }, async resolve(handle) { return data.has(handle.path) ? handle.path.split('/') : null }})
    window.showSaveFilePicker = async () => {
      const path = '甲/新文稿.md'
      if (!data.has(path)) data.set(path,{text:'',stamp:10})
      return file(path)
    }
    window.auditDisk = () => data.get('甲/新文稿.md')?.text
    window.auditRewrite = text => data.set('甲/新文稿.md', {text, stamp:Date.now() + 1000})
  })
  await page.goto(url)
  await page.waitForFunction(() => window.__yeran?.editor)
  await reset(longDocument)
  const heading = page.locator('.paper-editor h2').nth(59)
  await heading.click()
  await page.waitForFunction(() => window.__yeran.editor.state.selection.$head.parent.textContent === '第 60 段')
  const before = await relativeY(heading)
  const selection = await page.evaluate(() => window.__yeran.editor.state.selection.head)
  await toggle()
  await pauseForLayout()
  await sameHeight(heading, before, 12)
  await toggle()
  await pauseForLayout()
  await sameHeight(heading, before, 12)
  assert.equal(await page.evaluate(() => window.__yeran.editor.state.selection.head), selection)
  console.log('PASS toggling A4 and continuous retains the visible caret and its viewport position')

  const reading = page.locator('.paper-editor h2').nth(78)
  await reading.evaluate(el => el.scrollIntoView({block:'start'}))
  const readingTop = await relativeY(reading)
  await toggle()
  await pauseForLayout()
  await sameHeight(reading, readingTop, 105)
  const initialTab = await page.evaluate(() => window.__yeran.activeId.value)
  const oldReadingTop = await relativeY(reading)
  await page.getByRole('button',{name:'新建标签',exact:true}).click()
  await toggle()
  await page.evaluate(id => window.__yeran.activateTab(id), initialTab)
  await pauseForLayout()
  await sameHeight(reading, oldReadingTop, 105)
  console.log('PASS reading away from the caret survives toggling and switching back after another tab changed the mode')

  await heading.click()
  await page.waitForFunction(() => window.__yeran.editor.state.selection.$head.parent.textContent === '第 60 段')
  await page.keyboard.press('End')
  await page.keyboard.insertText('保留光标')
  const caret = await page.evaluate(() => window.__yeran.editor.state.selection.toJSON())
  await reading.evaluate(el => el.scrollIntoView({block:'center'}))
  const scrollSnapshot = await page.locator('.canvas').evaluate(el => el.scrollTop)
  const anchorTop = await relativeY(reading)
  await page.evaluate(() => { window.rememberedPaper = window.__yeran.editor.view.dom })
  const newTab = () => page.getByRole('button',{name:'新建标签',exact:true}).click()
  const activate = () => page.evaluate(id => window.__yeran.activateTab(id), initialTab)
  await newTab()
  await activate()
  await pauseForLayout()
  assert.equal(await page.locator('.canvas').evaluate(el => el.scrollTop), scrollSnapshot)
  assert.deepEqual(await page.evaluate(() => window.__yeran.editor.state.selection.toJSON()), caret)
  assert.ok(await page.evaluate(() => window.rememberedPaper === window.__yeran.editor.view.dom))
  for (let i = 0; i < 3; i++) await newTab()
  await activate()
  await pauseForLayout()
  assert.ok(await page.evaluate(() => window.rememberedPaper !== window.__yeran.editor.view.dom))
  assert.deepEqual(await page.evaluate(() => window.__yeran.editor.state.selection.toJSON()), caret)
  await sameHeight(reading, anchorTop, 15)
  await page.keyboard.press('Control+z')
  await expect(heading).toHaveText('第 60 段')
  console.log('PASS recently visited views reuse their DOM, and evicted views retain caret, scroll and undo')

  await reset(`| 项目 | 说明 |\n| --- | --- |\n| 一 | 测试 |\n\n${longDocument}`)
  await page.getByRole('cell',{name:'测试',exact:true}).click()
  await expect(page.getByRole('toolbar',{name:'表格编辑'})).toBeVisible()
  await page.locator('.canvas').evaluate(el => {el.scrollTop = 5000})
  await expect(page.getByRole('toolbar',{name:'表格编辑'})).toHaveCount(0)
  await page.locator('.canvas').evaluate(el => {el.scrollTop = 0})
  await expect(page.getByRole('toolbar',{name:'表格编辑'})).toBeVisible()
  console.log('PASS table tools disappear outside the viewport and return with the selection')

  await page.getByRole('button',{name:'打开文件夹',exact:true}).click()
  const tree = page.getByRole('tree')
  const folder = name => tree.getByRole('treeitem',{name,exact:true})
  const branch = name => tree.getByRole('button',{name,exact:true})
  await branch('甲').click()
  await branch('乙').click()
  await expect(tree.getByRole('button',{name:'纪要.md',exact:true})).toHaveCount(2)
  await reset('# 首次保存\n\n写入项目文件夹。')
  await page.keyboard.press('Control+s')
  await expect(tree.getByRole('button',{name:'新文稿.md',exact:true})).toBeVisible()
  await expect(page.locator('.status-save')).toContainText('已保存')
  const disk = await page.evaluate(() => window.auditDisk())
  assert.match(disk,/写入项目文件夹/)
  await page.locator('.paper-editor p').click()
  await page.keyboard.insertText('继续编辑')
  await expect(page.locator('.status-save')).toContainText('尚未保存到文件')
  await expect(page.locator('.status-save')).toContainText('草稿已保护')
  assert.equal(await page.evaluate(() => window.auditDisk()), disk)
  await branch('乙').press('Shift+F10')
  await page.getByRole('menuitem',{name:'刷新文件列表',exact:true}).click()
  await expect(folder('甲')).toHaveAttribute('aria-expanded','true')
  await expect(folder('乙')).toHaveAttribute('aria-expanded','true')
  await expect(branch('乙')).toBeFocused()
  console.log('PASS first save refreshes the nested tree and dirty status; menu refresh preserves expansion and focus')

  await page.evaluate(text => window.auditRewrite(text), longDocument)
  await page.getByRole('button',{name:'从磁盘重新加载',exact:true}).click()
  await page.getByRole('button',{name:'保留草稿并重新加载',exact:true}).click()
  const reloadHeading = page.getByRole('heading',{name:'第 55 段',exact:true})
  await reloadHeading.click()
  const reloadTop = await relativeY(reloadHeading)
  await page.evaluate(text => window.auditRewrite('## 新添在文件开头\n\n新增内容。\n\n' + text), longDocument)
  await page.getByRole('button',{name:'从磁盘重新加载',exact:true}).click()
  await page.getByRole('heading',{name:'新添在文件开头',exact:true}).waitFor({state:'attached'})
  await pauseForLayout()
  await sameHeight(reloadHeading, reloadTop, 12)
  console.log('PASS reloading the same document keeps the edited section in view after text is added above it')

  assert.deepEqual(errors, [])
} finally { await browser.close() }
