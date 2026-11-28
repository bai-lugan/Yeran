import { randomId } from './id'
import { invoke } from '@tauri-apps/api/core'
import { open, save, ask } from '@tauri-apps/plugin-dialog'
import { prepareMarkdown } from './markdown-assets'
import { t } from './i18n'
import { recordHistory } from './history'
import { browserHandles } from './file-handles'
import { documentFormat, readBundleDocument, saveBundleDocument, browserDirectoryStamp, type BundleResources } from './bundle-platform'
import { bundleAssetURL,unpackTextPack,storeBundle,type DocumentFormat } from './textbundle'
import { decodeText,encodeText,editingMode,TEXT_EXTENSIONS,type TextEncoding,type EditingMode } from './plain-text'
import { imageExtension } from './image-resources'

export const native = '__TAURI_INTERNALS__' in window
export interface OpenedFile { content: string; path: string; modified: string; handleKey?: string; format?:DocumentFormat; bundleKey?:string;textEncoding?:TextEncoding;mode?:EditingMode }
export async function readTextFile(file:File){return file.arrayBuffer?decodeText(new Uint8Array(await file.arrayBuffer())):{content:await file.text(),textEncoding:'utf8' as const}}
export async function pickDocuments(): Promise<OpenedFile[]> {
  if (native) {
    const paths = await open({ multiple: true, filters: [{name:t('文稿与文本文件'),extensions:['*']},{ name: 'Markdown / TextPack', extensions: ['md', 'markdown','textpack','tetpack'] },{name:t('文本文件'),extensions:TEXT_EXTENSIONS}] })
    return Promise.all((typeof paths === 'string' ? [paths] : paths || []).map(path => readDocument(path)))
  }
  if ('showOpenFilePicker' in window) {
    try {
      const handles = await (window as any).showOpenFilePicker({ multiple: true,excludeAcceptAllOption:false, types: [{ description: 'Markdown / TextPack / Text', accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain':TEXT_EXTENSIONS.map(extension=>'.'+extension),'application/zip':['.textpack','.tetpack'] } }] })
      return Promise.all(handles.map(async (handle: any) => {
        const file: File = await handle.getFile()
        let handleKey: string | undefined
        for (const [key, existing] of browserHandles) { if (existing === handle || existing.isSameEntry && await existing.isSameEntry(handle)) { handleKey = key; break } }
        handleKey ||= randomId(); browserHandles.set(handleKey, handle)
        if(documentFormat(file.name)!=='markdown')return readBundleDocument(file.name,handleKey)
        return { ...await readTextFile(file),mode:editingMode(file.name), path: file.name, modified: String(file.lastModified), handleKey }
      }))
    } catch (e) { if ((e as Error).name === 'AbortError') return []; throw e }
  }
  return new Promise((resolve,reject) => {
    const input = document.createElement('input'); input.type = 'file'; input.multiple = true
    input.onchange = async () => {try{resolve(await Promise.all([...(input.files || [])].map(async file => {if(documentFormat(file.name)==='markdown')return {...await readTextFile(file),mode:editingMode(file.name),path:file.name,modified:String(file.lastModified)};const data=unpackTextPack(new Uint8Array(await file.arrayBuffer()));await storeBundle(data);return{content:data.content,path:file.name,modified:String(file.lastModified),format:'textpack' as const,bundleKey:data.key}})))}catch(e){reject(e)}}
    input.oncancel = () => resolve([])
    input.click()
  })
}
// One dialog lists every format Yeran writes, so the Windows "save as type" box is
// the only place a format is chosen. Picking TextPack here is what turns a Markdown
// draft into a package on its next save.
export async function chooseSaveTarget(suggested: string | null, hasImages=false,plain=false, prompt?: string): Promise<{ path: string; format: DocumentFormat } | null> {
  // rfd uses the first filter extension as Windows' default extension. A "*"
  // save filter can produce an invalid "name.*" for an extensionless name.
  // Omitting filters leaves the exact filename editable, including no suffix.
  const title = t(hasImages?'保存图片：Markdown 配图片文件夹，或 TextPack 单文件':'保存文稿')
  const path = await save({ title: prompt ? `${prompt} · ${title}` : title, defaultPath: suggested || (plain?'未命名.txt':'未命名.md'), filters: plain?undefined:[{ name: 'Markdown', extensions: ['md', 'markdown'] }, { name: 'TextPack', extensions: ['textpack'] }, { name: 'TextBundle folder', extensions: ['textbundle'] },{name:t('文本文件'),extensions:['txt']}] })
  if (!path) return null
  return { path, format: documentFormat(path) }
}
export async function saveDocument(content: string, path: string | null, modified: string | null, saveAs = false, handleKey?: string, reserved: { paths: string[]; handles: string[] } = { paths: [], handles: [] },packageOptions?:{format:DocumentFormat;resources:BundleResources;automatic?:boolean;mode?:EditingMode;textEncoding?:TextEncoding;canWrite?:()=>boolean;suggestedName?:string},explicitTarget?:string): Promise<{ path: string; modified: string; handleKey?: string; historyWarning?: string;format?:DocumentFormat;bundleKey?:string;writtenContent?:string;rewrites?:Record<string,string> } | null> {
  const canWrite=()=>!packageOptions?.canWrite||packageOptions.canWrite()
  const suggestedName = path?.split(/[\\/]/).pop() || packageOptions?.suggestedName || (packageOptions?.mode === 'text' ? '未命名.txt' : '未命名.md')
  if(!canWrite())return null
  if(packageOptions&&packageOptions.format!=='markdown')return saveBundleDocument({content,path,modified,saveAs,handleKey,reserved,format:packageOptions.format,resources:packageOptions.resources,automatic:packageOptions.automatic,explicitTarget,canWrite:packageOptions.canWrite})
  if (native) {
    let target = explicitTarget || path
    if (!explicitTarget && (!target || saveAs)) target = await save({ defaultPath: path || (packageOptions?.mode==='text'?'未命名.txt':'未命名.md'), filters: packageOptions?.mode==='text'?undefined:[{ name: 'Markdown', extensions: ['md'] }] })
    if (!target) return null
    const normalized = target.replace(/\\/g, '/').toLowerCase()
    if (reserved.paths.some(other => other.replace(/\\/g, '/').toLowerCase() === normalized)) throw new Error('目标文件已在其他标签页打开，请切换到该标签保存，或选择不同的文件名。')
    const prepared=packageOptions&&packageOptions.mode!=='text'?await prepareMarkdown(packageOptions.resources,target,path):{content,rewrites:{}}
    if(!canWrite())return null
    const result=await invoke<{path:string;modified:string;historyWarning?:string}>('write_document', { path: target, content:prepared.content, failIfMissing:packageOptions?.automatic||false, textEncoding:packageOptions?.textEncoding||'utf8',expectedModified: normalized === path?.replace(/\\/g,'/').toLowerCase() ? modified : null })
    return {...result,format:'markdown',bundleKey:undefined,writtenContent:prepared.content,rewrites:prepared.rewrites}
  }
  if ('showSaveFilePicker' in window) {
    try {
      const existingHandle = handleKey ? browserHandles.get(handleKey) : undefined
      const handle = !saveAs && existingHandle ? existingHandle : await (window as any).showSaveFilePicker({ suggestedName,excludeAcceptAllOption:false, types: packageOptions?.mode==='text'?[{description:'Text',accept:{'text/plain':['.txt']}}]:[{ description: 'Markdown / Text', accept: { 'text/markdown': ['.md'], 'text/plain':['.txt'] } }] })
      for (const key of reserved.handles) { const other = browserHandles.get(key); if (other && (other === handle || other.isSameEntry && await other.isSameEntry(handle))) throw new Error('目标文件已在其他标签页打开，请选择不同的文件名。') }
      const file: File = await handle.getFile()
      if (!saveAs && existingHandle && modified && String(file.lastModified) !== modified) throw new Error('文件已被其他应用修改。请另存为，避免覆盖新的内容。')
      await recordHistory(handle.name, (await readTextFile(file)).content, '保存前版本')
      if(!canWrite())return null
      const stream = await handle.createWritable()
      if(!canWrite()){await stream.abort();return null}
      await stream.write(packageOptions?.mode==='text'||packageOptions?.textEncoding&&packageOptions.textEncoding!=='utf8'?encodeText(content,packageOptions.textEncoding):content)
      if(!canWrite()){await stream.abort();return null}
      await stream.close()
      const key = saveAs || !handleKey ? randomId() : handleKey
      browserHandles.set(key, handle)
      let historyWarning: string | undefined
      try { await recordHistory(handle.name, content, '已保存') } catch(e) { historyWarning = String(e) }
      return { path: !saveAs && existingHandle && path ? path : handle.name, modified: String((await handle.getFile()).lastModified), handleKey: key, historyWarning }
    } catch (e) { if ((e as Error).name === 'AbortError') return null; throw e }
  }
  const filename=suggestedName
  if(!canWrite())return null
  download(encodeText(content,packageOptions?.textEncoding),filename,packageOptions?.mode==='text'?'text/plain':'text/markdown')
  return { path: path || filename, modified: '' }
}
export async function documentStatus(path: string, handleKey?: string): Promise<{ modified: string | null; missing: boolean } | null> {
  if (native) return invoke('document_status', { path })
  const handle = handleKey ? browserHandles.get(handleKey) : undefined
  if (!handle) return null
  try { return { modified: handle.kind==='directory'?await browserDirectoryStamp(handle):String((await handle.getFile()).lastModified), missing: false } } catch(e) { if ((e as Error).name === 'NotFoundError') return { modified: null, missing: true }; throw e }
}
export async function readDocument(path: string, handleKey?: string): Promise<OpenedFile> {
  if (native) {
    const read: Promise<OpenedFile> = documentFormat(path) !== 'markdown' ? readBundleDocument(path, handleKey) :
      invoke<OpenedFile>('read_document', { path }).then(doc => ({ ...doc, mode: editingMode(path) }))
    return withTimeout(read, 15000, '读取文稿超时，请确认文件可用后重试。')
  }
  if(documentFormat(path)!=='markdown')return readBundleDocument(path,handleKey)
  const handle = handleKey ? browserHandles.get(handleKey) : undefined
  if (!handle) throw new Error('请使用“打开”重新选择此文件，以重新取得读取权限。')
  const file = await handle.getFile()
  return { path,...await readTextFile(file),mode:editingMode(path), modified: String(file.lastModified), handleKey }
}

async function withTimeout<T>(task: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(t(message))), ms) }),
    ])
  } finally { clearTimeout(timer) }
}
export function download(content: string|Uint8Array<ArrayBuffer>, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export async function confirmDiscard() {
  return native ? ask('当前内容尚未保存到 Markdown 文件。继续后，恢复草稿将被新的文档替换。', { title: '放弃当前修改？', kind: 'warning', okLabel: '放弃修改', cancelLabel: '继续编辑' }) : window.confirm('当前内容尚未保存到文件。确定放弃修改并继续吗？')
}
export async function exportPdf(html: string, name: string) {
  if (native) {
    const path = await save({ defaultPath: `${name.replace(/\.(md|markdown|txt)$/i, '')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (!path) return null
    await invoke('export_pdf', { html, path })
    return path
  }
  const printWindow = window.open('', 'yeran-print')
  if (!printWindow) throw new Error('请允许弹出打印窗口后重试。')
    printWindow.document.open(); printWindow.document.write(html); printWindow.document.close()
  await printWindow.document.fonts.ready
  await new Promise(resolve => setTimeout(resolve, 350))
  printWindow.focus(); printWindow.print()
  return 'print-dialog'
}
type Editor = import('@tiptap/core').Editor
const localImageURLs = new WeakMap<Editor, Map<string, Promise<string>>>()
const imagePreviews = new WeakMap<Editor, { done: Promise<void> }>()

export async function waitForImagePreviews(editor: Editor) {
  const pending = imagePreviews.get(editor)
  if (pending) await withTimeout(pending.done, 5000, '还有本地图片未加载，请稍后重试打印或导出。')
}

export function resolveImages(editor: Editor, path: string, bundleKey?: string, onApplied?: () => void) {
  const preview = { done: Promise.resolve() }
  imagePreviews.set(editor, preview)
  if ((!native || !path) && !bundleKey) return preview.done

  const sources = new Set<string>()
  const sourceOf = (attrs: Record<string, unknown>) => String(attrs.originalSrc || attrs.src || '')
  editor.state.doc.descendants(node => {
    if (node.type.name !== 'image') return
    const source = sourceOf(node.attrs)
    if (source && !/^(data:|https?:|blob:)/i.test(source) && !String(node.attrs.src).startsWith('blob:')) sources.add(source)
  })
  if (!sources.size) return preview.done

  let cache = localImageURLs.get(editor)
  if (!cache) {
    localImageURLs.set(editor, cache = new Map())
    const owned = cache
    editor.on('destroy', () => {
      for (const pending of owned.values()) void pending.then(url => URL.revokeObjectURL(url))
      owned.clear()
    })
  }
  const cached = cache
  function load(source: string) {
    if (bundleKey) return bundleAssetURL(bundleKey, source).catch(() => '')
    const key = JSON.stringify([path, source])
    const resolved = cached.get(key) ?? invoke<ArrayBuffer>('read_image_asset', {path: source, documentPath: path}).then(buffer => {
        const bytes = new Uint8Array(buffer)
        const extension = imageExtension(bytes, '', source)
        const mime = ({svg:'image/svg+xml',jpg:'image/jpeg',jpeg:'image/jpeg',ico:'image/x-icon',tif:'image/tiff'} as Record<string,string>)[extension] || `image/${extension}`
        return URL.createObjectURL(new Blob([bytes], {type: mime}))
      }).catch(() => { cached.delete(key); return '' })
    cached.set(key, resolved)
    return resolved
  }

  const current = () => imagePreviews.get(editor) === preview && !editor.isDestroyed
  const updates = new Map<string, string>()
  let frame = 0
  function apply() {
    frame = 0
    if (!updates.size || !current()) return
    const tr = editor.state.tr
    tr.doc.descendants((node, pos) => {
      if (node.type.name !== 'image') return
      const originalSrc = sourceOf(node.attrs)
      const src = updates.get(originalSrc)
      if (src !== undefined && (node.attrs.src !== src || node.attrs.originalSrc !== originalSrc)) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, src, originalSrc })
      }
    })
    updates.clear()
    if (tr.docChanged) {
      editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('preventUpdate', true))
      onApplied?.()
    }
  }
  const queue = sources.values()
  const worker = async () => {
    for (const source of queue) {
      if (!current()) return
      const url = await load(source)
      if (!current()) return
      updates.set(source, url)
      if (!frame) frame = requestAnimationFrame(apply)
    }
  }
  preview.done = Promise.all(Array.from({length: Math.min(sources.size, 4)}, worker)).then(() => {
    cancelAnimationFrame(frame)
    apply()
  })
  return preview.done
}
