import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import './pagination-fixes.css'
import './mermaid.css'
import './block-controls.css'
import './object-layout.css'
import './theme'
import './theme.css'

export function startApp(ready: () => void, fail: (error: unknown) => void) {
  const app = createApp(App, { onReady: () => {
    app.config.errorHandler = undefined
    ready()
  } })
  app.config.errorHandler = fail
  app.mount('#app')
}
