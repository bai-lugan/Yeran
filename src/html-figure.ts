import DOMPurify from 'dompurify'

export const HTML_FIGURE = 'html-figure'

export function isHtmlFigure(language: unknown) {
  return String(language).toLowerCase() === HTML_FIGURE
}

// An SVG used as an image gives the HTML a separate, scriptless rendering
// context. Never insert the serialized SVG or its foreignObject into the editor.
export function htmlFigureImage(source: string, printing: boolean) {
  const html = DOMPurify.sanitize(source, {
    WHOLE_DOCUMENT: true,
    RETURN_DOM: true,
    ADD_TAGS: ['meta'],
    ADD_ATTR: ['name', 'content'],
    FORBID_TAGS: ['link', 'base', 'form', 'iframe', 'object', 'embed', 'audio', 'video', 'source', 'template'],
    FORBID_ATTR: ['http-equiv', 'srcset', 'autofocus'],
  }) as HTMLElement
  const canvas = html.querySelector('meta[name="yeran-canvas"]')?.getAttribute('content')
  const size = /^(\d{1,4})\s*[x×]\s*(\d{1,4})$/i.exec(canvas?.trim() || '')
  const valid = size && [size[1], size[2]].every(value => Number(value) >= 32 && Number(value) <= 4096)
  const width = valid ? Number(size[1]) : 960
  const height = valid ? Number(size[2]) : 540
  const title = html.querySelector('title,h1,h2')?.textContent?.trim()
  html.querySelectorAll('meta').forEach(meta => meta.remove())
  let head = html.querySelector('head')
  if (!head) { head = document.createElement('head'); html.prepend(head) }
  const defaults = document.createElement('style')
  defaults.textContent = 'html,body{margin:0;width:100%;height:100%}body{background:white;color:#20242c;font:20px/1.45 "Segoe UI","Microsoft YaHei",sans-serif}*,*::before,*::after{box-sizing:border-box}'
  head.prepend(defaults)
  if (printing) {
    const finalFrame = document.createElement('style')
    finalFrame.textContent = '*,*::before,*::after{animation-delay:0s!important;animation-duration:0s!important;animation-iteration-count:1!important;animation-fill-mode:forwards!important;transition:none!important}'
    html.append(finalFrame)
  }
  const markup = new XMLSerializer().serializeToString(html)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}">${markup}</foreignObject></svg>`
  const image = document.createElement('img')
  image.width = width
  image.height = height
  image.alt = title || 'HTML'
  image.draggable = false
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  return image
}

export const exampleHtmlFigure = `<meta name="yeran-canvas" content="960x360">
<style>
  body { padding: 32px; }
  h1 { margin: 0 0 20px; font-size: 34px; }
  .row { display: grid; grid-template-columns: 150px 1fr 60px; align-items: center; gap: 18px; margin: 12px 0; padding: 12px 18px; border-left: 5px solid #2563eb; background: #f5f7fa; border-radius: 8px; }
  .track { height: 14px; background: #e2e8f0; border-radius: 8px; }
  .bar { height: 100%; background: #099c79; border-radius: inherit; transform-origin: left; animation: grow .6s ease-out; }
  @keyframes grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
</style>
<h1>项目进度</h1>
<div class="row"><b>设计</b><div class="track"><div class="bar" style="width:90%"></div></div><span>90%</span></div>
<div class="row"><b>开发</b><div class="track"><div class="bar" style="width:65%"></div></div><span>65%</span></div>
<div class="row"><b>验证</b><div class="track"><div class="bar" style="width:40%"></div></div><span>40%</span></div>`
