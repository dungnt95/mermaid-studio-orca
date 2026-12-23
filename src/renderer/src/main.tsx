import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createHost } from '../../host/createHost'
import type { FileKind } from '../../host/types'
import PluginApp from './PluginApp'

const root = createRoot(document.getElementById('root')!)
const declaredKind = document.documentElement.dataset.fileKind
const fileKind: FileKind =
  declaredKind === 'markdown' || declaredKind === 'json' || declaredKind === 'yaml'
    ? declaredKind
    : 'mermaid'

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
