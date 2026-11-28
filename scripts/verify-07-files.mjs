import {chromium} from '@playwright/test'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
const out='.oil-ui/yeran-07-dev';await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),results=[],errors=[]
page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept())
const test=async(name,fn)=>{await fn();results.push(name);console.log('PASS '+name)}
const edit=text=>page.evaluate(text=>window.__yeran.editor.chain().focus('end').insertContent(text).run(),text)
const open=async names=>{await page.evaluate(names=>window.__opening=names,names);await page.getByRole('button',{name:'打开 Markdown',exact:true}).click();await page.waitForFunction(name=>document.querySelector('.document-tab.active')?.getAttribute('title')?.endsWith(name),names.at(-1))}
const toggle=async()=>{await page.getByRole('button',{name:'更多文件操作',exact:true}).click();await page.getByRole('menuitemcheckbox',{name:'自动保存到文件',exact:true}).click();await page.keyboard.press('Escape')}
try{
 await page.goto(process.env.YERAN_TEST_URL||'http://127.0.0.1:4173');await page.waitForFunction(()=>window.__yeran)
 await page.locator('.file-menu-toggle').click()
 assert.equal(await page.getByRole('menuitemcheckbox').getAttribute('aria-checked'),'true')
 await page.getByRole('menuitemcheckbox').click()
 await page.keyboard.press('Escape')
 await page.evaluate(()=>{
  window.__files={};window.__pickers=0;window.__opening=[]
  window.__makeFile=(name,content)=>{const f={name,content,stamp:1000,writes:0,attempts:0,permission:'granted',fail:false,missing:false,hold:false};f.handle={kind:'file',name,queryPermission:async()=>f.permission,getFile:async()=>{if(f.missing)throw new DOMException('Missing','NotFoundError');return new File([f.content],name,{lastModified:f.stamp})},createWritable:async()=>{f.attempts++;if(f.fail)throw Error('Simulated disk full');let body;return{write:async text=>{body=text;if(f.hold)await new Promise(resolve=>f.release=resolve)},close:async()=>{f.content=body;f.stamp++;f.writes++},abort:async()=>{}}}};window.__files[name]=f;return f.handle}
  window.__makeFile('a.md','# Alpha\n\nNeedle one');window.__makeFile('b.md','# Beta\n\nNeedle two')
  window.showOpenFilePicker=async()=>window.__opening.map(name=>window.__files[name].handle)
  window.showSaveFilePicker=async()=>{window.__pickers++;throw Error('Unexpected save picker')}
  const dir=(name,children)=>({kind:'directory',name,async*entries(){yield*children}})
  window.showDirectoryPicker=async()=>dir('Writing',[['drafts',dir('drafts',[['deep',dir('deep',[['b.md',window.__files['b.md'].handle]])]])],['a.md',window.__files['a.md'].handle]])
 })
 await test('Explorer opens nested folders, highlights the current file and retains dirty tabs',async()=>{
  await page.getByRole('button',{name:'打开文件夹',exact:true}).click();await page.locator('.explorer-tree').getByRole('button',{name:'a.md',exact:true}).click();await page.waitForFunction(()=>window.__yeran.getMarkdown().includes('Alpha'));await edit(' retained edit')
  await page.locator('.explorer-tree').getByRole('button',{name:'drafts',exact:true}).click();await page.locator('.explorer-tree').getByRole('button',{name:'deep',exact:true}).click();await page.locator('.explorer-tree').getByRole('button',{name:'b.md',exact:true}).click();await page.waitForFunction(()=>window.__yeran.getMarkdown().includes('Beta'))
  assert.equal(await page.locator('.file-tree-row.active').innerText(),'b.md');await page.locator('.document-tab').filter({hasText:'a.md'}).click();assert.match(await page.evaluate(()=>window.__yeran.getMarkdown()),/retained edit/);assert.equal(await page.locator('.explorer-editor.active .dirty-dot').count(),1)
 })
 await test('tree arrow keys and tab-driven reveal traverse nested files without losing editors',async()=>{
  const folder=page.locator('.explorer-tree').getByRole('button',{name:'drafts',exact:true});await folder.focus();await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('.explorer-tree button').count(),2);await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'deep');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');await page.waitForFunction(()=>window.__yeran.getMarkdown().includes('Beta'));await folder.focus();await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('.explorer-tree').getByRole('button',{name:'b.md',exact:true}).count(),0);await page.locator('.document-tab').filter({hasText:'a.md'}).click();await page.locator('.document-tab').filter({hasText:'b.md'}).click();await page.locator('.file-tree-row.active').filter({hasText:'b.md'}).waitFor();await page.getByRole('button',{name:'大纲',exact:true}).click();await page.getByRole('button',{name:'文件',exact:true}).click();assert.equal(await page.locator('.file-tree-row.active').innerText(),'b.md');await page.screenshot({path:out+'/explorer.png'})
 })
 await test('search and recent files keep real file handles and switch existing tabs',async()=>{
  const before=await page.getByRole('tab').count();await page.getByRole('button',{name:'跨文件搜索',exact:true}).click();await page.getByLabel('跨文件搜索内容').fill('needle');await page.getByLabel('跨文件搜索内容').press('Enter');await page.waitForFunction(()=>document.querySelectorAll('.library-hit').length===2);await page.locator('.library-hit').filter({hasText:'a.md'}).click();assert.match(await page.evaluate(()=>window.__yeran.getMarkdown()),/retained edit/);assert.equal(await page.getByRole('tab').count(),before);await page.getByRole('button',{name:'最近文件',exact:true}).click();assert.ok(await page.locator('.recent-file').count()>=2);await page.getByRole('button',{name:'文件树',exact:true}).click()
 })
 await test('auto save can be paused and reenabled without a picker',async()=>{
  await page.getByRole('button',{name:'更多文件操作',exact:true}).click();assert.equal(await page.getByRole('menuitemcheckbox',{name:'自动保存到文件',exact:true}).getAttribute('aria-checked'),'false');await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.__files['a.md'].writes),0);await toggle();await page.waitForFunction(()=>window.__files['a.md'].content.includes('retained edit'));assert.equal(await page.evaluate(()=>window.__pickers),0)
 })
 await test('all named tabs auto save, while unnamed drafts stay in memory without dialogs',async()=>{
  await edit(' auto A');await page.locator('.document-tab').filter({hasText:'b.md'}).click();await edit(' auto B');await page.getByRole('button',{name:'新建标签',exact:true}).click();await edit('Untitled stays a draft');await page.waitForFunction(()=>window.__files['a.md'].content.includes('auto A')&&window.__files['b.md'].content.includes('auto B'));assert.equal(await page.evaluate(()=>window.__pickers),0);assert.ok(await page.locator('.document-tab.active .tab-dirty').count())
 })
 await test('external modification pauses auto save and preserves both disk and dirty editor contents',async()=>{
  await page.locator('.document-tab').filter({hasText:'a.md'}).click();await page.evaluate(()=>{window.__files['a.md'].content='External version';window.__files['a.md'].stamp++});await edit(' local version');await page.waitForFunction(()=>window.__yeran.tabs.value.find(t=>t.path?.endsWith('a.md')).diskChanged);assert.equal(await page.evaluate(()=>window.__files['a.md'].content),'External version');assert.match(await page.evaluate(()=>window.__yeran.getMarkdown()),/local version/)
 })
 await test('deleted files are not silently recreated by auto save',async()=>{
  await page.locator('.document-tab').filter({hasText:'b.md'}).click();const attempts=await page.evaluate(()=>window.__files['b.md'].attempts);await page.evaluate(()=>window.__files['b.md'].missing=true);await edit(' retained deleted');await page.waitForFunction(()=>window.__yeran.tabs.value.find(t=>t.path?.endsWith('b.md')).diskMissing);assert.equal(await page.evaluate(()=>window.__files['b.md'].attempts),attempts)
 })
 await test('failed auto save stops retrying; manual save recovers the file and resumes auto save',async()=>{
  await page.evaluate(()=>window.__makeFile('failure.md','Initial'));await open(['failure.md']);await page.evaluate(()=>window.__files['failure.md'].fail=true);await edit(' attempted');await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/自动保存已暂停/);const attempts=await page.evaluate(()=>window.__files['failure.md'].attempts);await page.waitForTimeout(3200);assert.equal(await page.evaluate(()=>window.__files['failure.md'].attempts),attempts);await page.evaluate(()=>window.__files['failure.md'].fail=false);await page.getByRole('button',{name:'关闭错误提示',exact:true}).click();await page.keyboard.press('Control+s');await page.waitForFunction(()=>window.__files['failure.md'].content.includes('attempted'));await edit(' resumed');await page.waitForFunction(()=>window.__files['failure.md'].content.includes('resumed'))
 })
 await test('typing during an asynchronous save retains later edits and saves them on the next pass',async()=>{
  await page.evaluate(()=>window.__files['failure.md'].hold=true);await edit(' first snapshot');await page.waitForFunction(()=>typeof window.__files['failure.md'].release==='function');await edit(' later changes');await page.evaluate(()=>{const f=window.__files['failure.md'];f.hold=false;f.release()});await page.waitForFunction(()=>window.__files['failure.md'].content.includes('later changes'));await page.locator('.document-tab.active .tab-dirty').waitFor({state:'detached'})
 })
 await test('ungranted browser permissions pause quietly without requesting a picker',async()=>{
  await page.evaluate(()=>{window.__makeFile('readonly.md','Permission');window.__files['readonly.md'].permission='prompt'});await open(['readonly.md']);await edit(' local');await page.getByRole('alert').waitFor();assert.match(await page.getByRole('alert').innerText(),/写入权限/);assert.equal(await page.evaluate(()=>window.__files['readonly.md'].attempts),0);assert.equal(await page.evaluate(()=>window.__pickers),0);await page.getByRole('button',{name:'关闭错误提示',exact:true}).click()
 })
 await test('Explorer and auto save preferences survive a fresh workspace',async()=>{
  await page.reload();await page.waitForFunction(()=>window.__yeran);assert.equal(await page.getByRole('button',{name:'文件',exact:true}).getAttribute('class'),'selected');assert.equal(await page.getByRole('tab').count(),1);await page.getByRole('button',{name:'更多文件操作',exact:true}).click();assert.equal(await page.getByRole('menuitemcheckbox',{name:'自动保存到文件',exact:true}).getAttribute('aria-checked'),'true');await page.keyboard.press('Escape');await page.getByRole('button',{name:'大纲',exact:true}).click();await page.reload();await page.waitForFunction(()=>window.__yeran);assert.equal(await page.getByRole('button',{name:'大纲',exact:true}).getAttribute('class'),'selected')
 })
 assert.deepEqual(errors,[]);await writeFile(out+'/verification-files.json',JSON.stringify({passed:results.length,results,errors},null,2))
}catch(error){console.log('DEBUG',await page.evaluate(()=>({errors:window.__files&&Object.fromEntries(Object.entries(window.__files).map(([k,v])=>[k,{writes:v.writes,attempts:v.attempts,missing:v.missing,permission:v.permission}])),tabs:window.__yeran.tabs.value.map(({id,path,dirty,diskChanged,diskMissing,markdown})=>({id,path,dirty,diskChanged,diskMissing,markdown})),active:window.__yeran.activeId.value,visibility:document.visibilityState,scroll:document.querySelector('.canvas').scrollTop,html:document.querySelector('.paper-editor').outerHTML.slice(0,300)})),errors);await page.screenshot({path:out+'/failure-files.png'});throw error}finally{await browser.close()}
