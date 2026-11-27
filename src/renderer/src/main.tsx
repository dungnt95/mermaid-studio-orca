import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHost } from '../../host/createHost'
import PluginApp from './PluginApp'

const root = createRoot(document.getElementById('root')!)
const fileKind = document.documentElement.dataset.fileKind === 'markdown' ? 'markdown' : 'mermaid'

createHost(fileKind)
  .then((host) => {
    root.render(
      <StrictMode>
        <PluginApp host={host} />
      </StrictMode>
    )
  })
  .catch((err: unknown) => {
    root.render(
      <div role="alert" style={{ padding: 16, fontFamily: 'sans-serif' }}>
        Mermaid Studio failed to start: {err instanceof Error ? err.message : String(err)}
      </div>
    )
  })
