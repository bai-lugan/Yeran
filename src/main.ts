import './startup.css'

const startup = document.getElementById('startup')!
const message = document.getElementById('startup-message')!
const retry = document.getElementById('startup-retry')!
const wait = setTimeout(() => {
  message.textContent = '启动时间较长，可以稍等片刻或重新加载。'
  retry.hidden = false
}, 12000)

function ready() {
  clearTimeout(wait)
  startup.remove()
}

function fail(error: unknown) {
  clearTimeout(wait)
  console.error(error)
  message.textContent = '页然启动失败。请重新加载，或复制下方错误信息。'
  const detail = document.getElementById('startup-detail')!
  detail.textContent = (error instanceof Error ? error.message : String(error)).slice(0, 500)
  detail.hidden = false
  retry.hidden = false
}

// Tiptap owns DOM and undo state outside Vue. Hot-remounting shared components
// can destroy its editor while Vue retains a stale instance. Keep CSS HMR and
// reload JavaScript updates in development.
if(import.meta.hot)import.meta.hot.on('vite:beforeUpdate',event=>{
  if(event.updates.some(update=>update.type==='js-update')){
    window.location.reload()
  }
})
void import('./startup')
  .then(({ startApp }) => startApp(ready, fail))
  .catch(fail)
