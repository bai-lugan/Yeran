import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'

const origin = 'http://tauri.localhost'
const { app: { security: { csp } } } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'))
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const database = 'yeran-workspace-v1'
const recoveryText = 'Unsaved recovery fixture'

async function open() {
  const page = await browser.newPage()
  await page.route(origin + '/**', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/seed') return route.fulfill({ contentType:'text/html', body:'<!DOCTYPE html>' })
    return route.fulfill({ path:'dist' + (pathname === '/' ? '/index.html' : pathname), headers:{ 'Content-Security-Policy': csp } })
  })
  return page
}

async function seed(page, missing = false) {
  await page.goto(origin + '/seed')
  await page.evaluate(({database, recoveryText, missing}) => new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('drafts', { keyPath:'id' })
      request.result.createObjectStore('workspace')
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction(['drafts', 'workspace'], 'readwrite')
      tx.objectStore('drafts').put({ id:'recovered', markdown:recoveryText, path:'C:/old/file.md', dirty:true })
      tx.objectStore('workspace').put({ ids: missing ? ['recovered', 'missing'] : ['recovered'], activeId:'recovered' }, 'session')
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  }), {database, recoveryText, missing})
}

const editor = page => page.locator('#app .paper-editor')
const startup = page => page.locator('#startup')
const draftsMenu = async page => {
  await page.locator('.file-menu-toggle').click()
  await page.getByRole('menuitem', { name: '手动恢复旧草稿' }).click()
}

try {
  const existing = await open()
  await seed(existing, true)
  await existing.addInitScript(database => {
    const open = indexedDB.open.bind(indexedDB)
    window.draftDatabaseOpens = 0
    indexedDB.open = (...args) => {
      if (args[0] === database) window.draftDatabaseOpens++
      return open(...args)
    }
  }, database)
  await existing.goto(origin)
  await expect(editor(existing)).toBeVisible()
  await expect(startup(existing)).toHaveCount(0)
  await expect(existing.getByRole('tab')).toHaveCount(1)
  assert.equal(await existing.evaluate(() => window.draftDatabaseOpens), 0)
  await draftsMenu(existing)
  await expect(existing.getByRole('tab')).toHaveCount(2)
  await expect(editor(existing)).not.toContainText(recoveryText)
  await existing.getByRole('tab').last().click()
  await expect(editor(existing)).toContainText(recoveryText)
  assert.equal(await existing.locator('.document-tab.active').getAttribute('title'), 'file.md')
  assert.equal(await existing.evaluate(() => window.draftDatabaseOpens), 1)
  await existing.close()
  console.log('PASS startup ignores old drafts, and explicit recovery opens an untitled copy')

  const slow = await open()
  await slow.addInitScript(database => {
    const open = indexedDB.open.bind(indexedDB)
    indexedDB.open = (...args) => args[0] === database ? {} : open(...args)
  }, database)
  await slow.goto(origin)
  await expect(editor(slow)).toBeVisible({ timeout:3000 })
  await draftsMenu(slow)
  await slow.getByRole('button', { name:'新建标签', exact:true }).click()
  await editor(slow).locator('p').first().click()
  await slow.keyboard.insertText('A separate document edit')
  await expect(editor(slow)).toContainText('A separate document edit')
  await expect(slow.getByRole('alert')).toContainText('读取旧草稿超时', { timeout:6000 })
  await slow.close()
  console.log('PASS a stalled legacy database never blocks editing')
  const restricted = await open()
  await restricted.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Storage disabled', 'SecurityError') } })
    Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined })
  })
  await restricted.goto(origin)
  await expect(editor(restricted)).toBeVisible()
  await restricted.getByRole('button', { name:'新建标签', exact: true }).click()
  await expect(restricted.getByRole('tab')).toHaveCount(2)
  await restricted.close()
  console.log('PASS editor and new tabs work with restricted WebView APIs')

  const broken = await open()
  await broken.route(origin + '/assets/startup-*.js', route => route.abort())
  await broken.goto(origin)
  await expect(broken.locator('#startup-message')).toContainText('页然启动失败')
  await expect(broken.getByRole('link', { name:'重新加载' })).toBeVisible()
  console.log('PASS a failed editor module shows a startup error and retry link')
} finally {
  await browser.close()
}
