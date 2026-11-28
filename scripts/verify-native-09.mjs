import {connectNative,nativePage,reopenNativeFile} from './native-test.mjs'
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile,stat} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import path from 'node:path'
const out=path.resolve('.oil-ui/yeran-09-dev/native',String(Date.now()));await mkdir(out,{recursive:true})
const browser=await connectNative(),page=await nativePage(browser),results=[],errors=[];page.setDefaultTimeout(14000);page.on('pageerror',e=>errors.push(e.message))
const qaHistoryKeys=new Set();await page.exposeFunction('__qaHistoryKey',key=>qaHistoryKeys.add(key))
const test=async(name,fn)=>{await fn();results.push(name);console.log('PASS '+name)},invoke=(command,args)=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args})
const stub=()=>page.evaluate(()=>{const original=window.fetch;window.__open=[];window.__save=[];window.fetch=(url,options)=>{const cmd=decodeURIComponent(String(url)).split('/').at(-1);if(['record_history','write_document'].includes(cmd)){const args=JSON.parse(options.body);void window.__qaHistoryKey(args.key||args.path)}if(cmd==='plugin:dialog|open'||cmd==='plugin:dialog|save'){window.__lastDialog=JSON.parse(options.body);return Promise.resolve(new Response(JSON.stringify((cmd.endsWith('open')?window.__open:window.__save).shift()??null),{headers:{'Content-Type':'application/json','Tauri-Response':'ok'}}))}return original(url,options)}})
const open=async file=>{await page.evaluate(file=>window.__open.push([file]),file);await page.keyboard.press('Control+o');await page.waitForFunction(file=>document.querySelector('.document-tab.active')?.getAttribute('title')===file,file)}
const clean=()=>page.waitForFunction(()=>!document.querySelector('.document-tab.active .tab-dirty')&&!document.querySelector('button[aria-label="保存 Markdown"]').disabled)
const save=async()=>{await page.keyboard.press('Control+s');await clean()},edit=async text=>{await page.locator('.paper-editor').focus();await page.keyboard.press('Control+End');await page.keyboard.type(text)}
const eventually=async fn=>{for(let i=0;i<80;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100))}throw Error('Disk result did not arrive')}
const as=async file=>{await page.evaluate(file=>window.__save.push(file),file);await page.locator('.document-tab.active').click({button:'right'});await page.getByRole('menuitem',{name:'另存为…',exact:true}).click();await clean()}
try{
 await page.waitForSelector('.paper-editor');assert.equal(await page.evaluate(()=>!!window.__yeran),false);await stub()
 await test('native TXT and extensionless opens preserve literal markup and exact UTF-8 bytes',async()=>{
  for(const name of ['原文.txt','LICENSE','page.html']){const file=path.join(out,name),text='\uFEFF---\r\n# literal\r\n\t**bold**  \n<script>window.__executed=true</script>\r';const bytes=Buffer.from(text);await writeFile(file,bytes);await open(file);assert.ok(await page.locator('.plain-line').count()>3);assert.equal(await page.locator('.paper-editor script,.paper-editor h1').count(),0);await save();assert.deepEqual(await readFile(file),bytes)}assert.equal(await page.evaluate(()=>window.__executed),undefined)
 })
 await test('native UTF-16 LE and BE remain in their original encoding after edits and recovery',async()=>{
  for(const encoding of ['utf16le','utf16be']){let bytes=Buffer.from('\uFEFF中文🙂\r\n\tend  ','utf16le');if(encoding==='utf16be')bytes=Buffer.from(bytes).swap16();const file=path.join(out,encoding+'.txt');await writeFile(file,bytes);const doc=await invoke('read_document',{path:file});assert.equal(doc.textEncoding,encoding);await open(file);await save();assert.deepEqual(await readFile(file),bytes);await edit(' NativeEdit');await save();let expected=Buffer.from('\uFEFF中文🙂\r\n\tend   NativeEdit','utf16le');if(encoding==='utf16be')expected.swap16();assert.deepEqual(await readFile(file),expected)}await reopenNativeFile(page,path.join(out,'utf16be.txt'));await stub();assert.equal(await page.locator('.plain-mode-label').innerText(),'纯文本');await save();assert.equal((await invoke('read_document',{path:path.join(out,'utf16be.txt')})).textEncoding,'utf16be')
 })
 await test('native Enter and tab retain CRLF while automatic saving writes text without a picker',async()=>{
  const file=path.join(out,'auto.txt');await writeFile(file,'one\r\ntwo  ');await open(file);await page.getByRole('button',{name:'更多文件操作',exact:true}).click();if(await page.getByRole('menuitemcheckbox',{name:'自动保存到文件',exact:true}).getAttribute('aria-checked')!=='true')await page.getByRole('menuitemcheckbox',{name:'自动保存到文件',exact:true}).click();await page.keyboard.press('Escape');await edit(' edit');await page.keyboard.press('Enter');await page.keyboard.press('Tab');await page.keyboard.type('# plain');await eventually(async()=>await readFile(file,'utf8')==='one\r\ntwo   edit\r\n\t# plain');await clean();await page.getByRole('button',{name:'更多文件操作',exact:true}).click();await page.getByRole('menuitemcheckbox',{name:'自动保存到文件',exact:true}).click();await page.keyboard.press('Escape')
 })
 // Native selectionchange is delivered asynchronously after Home/End; wait for it before the next shortcut.
 await test('native cross-line typing and word deletion preserve the final newline state',async()=>{
  const file=path.join(out,'word.txt');await writeFile(file,'abc\r\ndef\nlast');await open(file);await page.locator('.plain-line').nth(1).click();await page.keyboard.press('Home');await page.waitForFunction(()=>getSelection()?.anchorNode?.textContent==='def'&&getSelection().anchorOffset===0);await page.waitForTimeout(75);await page.keyboard.press('Control+Backspace');await save();assert.equal(await readFile(file,'utf8'),'abcdef\nlast');await page.locator('.plain-line').first().click();await page.keyboard.press('End');await page.waitForFunction(()=>getSelection()?.anchorNode?.textContent==='abcdef'&&getSelection().anchorOffset===6);await page.waitForTimeout(75);await page.keyboard.press('Control+Delete');await save();assert.equal(await readFile(file,'utf8'),'abcdeflast');await page.locator('.plain-line').first().click();await page.keyboard.press('Control+a');await page.waitForFunction(()=>getSelection()?.toString()==='abcdeflast');await page.keyboard.type('replacement');await page.waitForFunction(()=>document.querySelector('.plain-line')?.textContent==='replacement');await save();assert.equal(await readFile(file,'utf8'),'replacement')
 })
 await test('Save All preserves raw content and encoding in inactive text tabs',async()=>{
  const a=path.join(out,'inactive.txt'),b=path.join(out,'inactive-be.txt'),one='  # first\r\n\r\nend  ',two='\uFEFF# second\r\nend  ';await writeFile(a,one);await writeFile(b,Buffer.from(two,'utf16le').swap16());await open(a);await edit(' A');await open(b);await edit(' B');await page.keyboard.press('Control+n');await page.keyboard.press('Control+Shift+s');await eventually(async()=>await readFile(a,'utf8')===one+' A'&&(await readFile(b)).equals(Buffer.from(two+' B','utf16le').swap16()));await page.waitForTimeout(300);await open(a);assert.equal(await page.locator('.document-tab.active .tab-dirty').count(),0);assert.equal(await readFile(a,'utf8'),one+' A');await open(b);assert.equal(await page.locator('.document-tab.active .tab-dirty').count(),0);assert.deepEqual(await readFile(b),Buffer.from(two+' B','utf16le').swap16())
 })
 await test('Save As permits TXT and an extensionless name, and preserves UTF-16 bytes',async()=>{
  await open(path.join(out,'utf16be.txt'));const destination=path.join(out,'NO_EXTENSION');await as(destination);assert.deepEqual(await readFile(destination),await readFile(path.join(out,'utf16be.txt')));assert.equal(await page.locator('.document-tab.active').getAttribute('title'),destination);const dialog=await page.evaluate(()=>window.__lastDialog);assert.equal(dialog.options.filters,undefined);assert.equal(await page.locator('.plain-mode-label').count(),1)
 })
 await test('new text defaults to TXT; saving Markdown as TXT switches to literal editing',async()=>{
  await page.getByRole('button',{name:'更多文件操作',exact:true}).click();await page.getByRole('menuitem',{name:'新建纯文本',exact:true}).click();await edit('# Plain draft');const txt=path.join(out,'new.txt');await as(txt);assert.equal(await readFile(txt,'utf8'),'# Plain draft');await page.keyboard.press('Control+n');await page.getByRole('button',{name:'源码',exact:true}).click();await page.getByLabel('Markdown 源码内容').fill('# Heading\n\n**bold**');await page.getByRole('button',{name:'应用修改',exact:true}).click();const converted=path.join(out,'converted.txt');await as(converted);assert.equal(await page.locator('.plain-mode-label').count(),1);assert.equal(await page.locator('.paper-editor h1,.paper-editor strong').count(),0);assert.match(await readFile(converted,'utf8'),/# Heading/);await save();assert.match(await readFile(converted,'utf8'),/\*\*bold\*\*/)
 })
 await test('folder listing, creation and search include extensionless and text formats',async()=>{
  await writeFile(path.join(out,'.env'),'key=Needle');await writeFile(path.join(out,'data.json'),'{"name":"Needle"}');await writeFile(path.join(out,'hidden.bin'),Buffer.from([0,1,2]));const entries=await invoke('list_folder',{root:out,path:out});for(const name of ['LICENSE','.env','data.json','原文.txt'])assert.ok(entries.some(x=>x.name===name));assert.ok(!entries.some(x=>x.name==='hidden.bin'));const created=await invoke('create_library_entry',{root:out,parent:out,name:'note.ps1',directory:false});assert.equal(await readFile(created.path,'utf8'),'');const matches=await invoke('search_folder',{root:out,query:'Needle',sensitive:false});assert.ok(matches.results.some(x=>x.path.endsWith('.env')));assert.ok(matches.results.some(x=>x.path.endsWith('data.json')))
 })
 await test('binary, malformed encoding and invalid writes fail without changing original bytes',async()=>{
  for(const [name,bytes]of [['binary',Buffer.from([0,1,2])],['invalid.txt',Buffer.from([255,1,254])],['odd.txt',Buffer.from([255,254,0])]]){const file=path.join(out,name);await writeFile(file,bytes);await assert.rejects(()=>invoke('read_document',{path:file}));await assert.rejects(()=>invoke('write_document',{path:file,content:'overwrite',textEncoding:'utf8'}));assert.deepEqual(await readFile(file),bytes)}const file=path.join(out,'原文.txt'),before=await readFile(file);await assert.rejects(()=>invoke('write_document',{path:file,content:'overwrite',textEncoding:'unsupported'}));assert.deepEqual(await readFile(file),before)
 })
 await test('plain text history stores exact content and opens a recoverable text version',async()=>{
  const file=path.join(out,'auto.txt');await open(file);await edit(' history');await save();const entries=await invoke('list_history',{key:file});assert.ok(entries.length>=2);const versions=await Promise.all(entries.map(e=>invoke('read_history',{key:file,id:e.id})));assert.ok(versions.includes('one\r\ntwo  '));assert.ok(versions.includes('one\r\ntwo   edit\r\n\t# plain history'))
 })
 await test('plain continuous-mode printing creates paged PDF without changing the text file',async()=>{
  const file=path.join(out,'long.txt'),text=Array.from({length:140},(_,i)=>`NATIVE${String(i).padStart(3,'0')}  text\t# literal`).join('\r\n')+'\r\n';await writeFile(file,text);await open(file);await page.getByRole('button',{name:'连续模式',exact:true}).click();await page.getByRole('button',{name:'打印',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.direct-print-frame')?.contentWindow.__yeranPrintCalled);const html=await page.locator('.direct-print-frame').getAttribute('srcdoc');await invoke('export_pdf',{html,path:path.join(out,'plain-native.pdf')});assert.ok((await stat(path.join(out,'plain-native.pdf'))).size>5000);assert.equal(await readFile(file,'utf8'),text);await writeFile(path.join(out,'plain-native.html'),html);await page.evaluate(()=>document.querySelector('.direct-print-frame').contentWindow.dispatchEvent(new Event('afterprint')));await page.screenshot({path:path.join(out,'plain-native.png')})
 })
 await test('an extensionless command-line file forwards to the running window as plain text',async()=>{
  const file=path.join(out,'LAUNCH_TEXT');await writeFile(file,'# Raw launch');const child=spawn(path.resolve(process.env.YERAN_TEST_EXECUTABLE||'.oil-ui/yeran-09-dev/qa-yeran.exe'),[path.basename(file)],{cwd:out,windowsHide:true,stdio:'ignore'});await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('Secondary instance did not exit'))},10000);child.on('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Secondary exit '+code))});child.on('error',reject)});await page.waitForFunction(file=>document.querySelector('.document-tab.active')?.getAttribute('title')===file,file);assert.equal(await page.locator('.plain-line').innerText(),'# Raw launch')
 })
 await test('old TXT drafts can be opened separately without touching the original disk file', async()=>{
  const file=path.join(out,'legacy.txt'), original='  # original  \r\n\r\nlast\r\n'
  await writeFile(file,original)
  await page.evaluate(path=>localStorage.setItem('yeran.session.v3',JSON.stringify({tabs:[
    {id:'legacy-tab',path,markdown:'Keep unsaved legacy draft',dirty:true}
  ]})),file)
  await page.reload()
  await page.locator('.paper-editor').waitFor()
  assert.equal(await page.locator('.document-tab.active').getAttribute('title')===file,false)
  await page.locator('.file-menu-toggle').click()
  await page.getByRole('menuitem',{name:'手动恢复旧草稿',exact:true}).click()
  await page.getByRole('tab').filter({hasText:'legacy.txt'}).click()
  assert.equal(await page.locator('.plain-line').innerText(),'Keep unsaved legacy draft')
  assert.equal(await page.locator('.document-tab.active').getAttribute('title'),'legacy.txt')
  assert.equal(await readFile(file,'utf8'),original)
 })
 assert.deepEqual(errors,[]);await writeFile(path.join(out,'verification.json'),JSON.stringify({passed:results.length,results,errors},null,2));console.log('Evidence '+out)
}catch(e){console.log('ERRORS',errors);await page.screenshot({path:path.join(out,'failure.png')});throw e}finally{await writeFile(path.join(out,'history-keys.json'),JSON.stringify([...qaHistoryKeys],null,2));await browser.close()}
