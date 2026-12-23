import { joinEmbeddedLayout, splitEmbeddedLayout } from './embeddedLayout'
import { mergeDocValues } from './merge'
import type { DocValue, FileKind, ReplaceInfo, SaveAsRequest, StudioHost } from './types'

const DEBOUNCE_MS = 250

const DEFAULT_MERMAID = `flowchart TD
  A[Start] --> B{Check}
  B -->|yes| C[Done]
  B -->|no| D[Retry]
  D --> B
`

const DEFAULT_JSON = `{
  "name": "Mermaid Studio",
  "features": ["diagrams", "visualization"]
}
`

const DEFAULT_YAML = `name: Mermaid Studio
features:
  - diagrams
  - visualization
`

const DEFAULT_MARKDOWN = `# Mermaid Studio

\`\`\`mermaid
flowchart LR
  A --> B --> C
\`\`\`

Some text between diagrams.

\`\`\`mermaid
sequenceDiagram
  Alice->>Bob: Hello
  Bob-->>Alice: Hi
\`\`\`
`

function applyScheme(scheme: 'light' | 'dark'): void {
  const cl = document.documentElement.classList
  cl.toggle('dark', scheme === 'dark')
  cl.toggle('light', scheme === 'light')
}

export function createDevHost(fileKind: FileKind): StudioHost {
  let fileText =
    typeof window.__studioDevInitial === 'string'
      ? window.__studioDevInitial
      : {
          mermaid: DEFAULT_MERMAID,
          markdown: DEFAULT_MARKDOWN,
          json: DEFAULT_JSON,
          yaml: DEFAULT_YAML
        }[fileKind]
  const initial = splitEmbeddedLayout(fileText, fileKind)
  let base: DocValue = initial
  let draft: DocValue | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const replaceHandlers = new Set<(v: DocValue, i: ReplaceInfo) => void>()
  const schemeHandlers = new Set<(s: 'light' | 'dark') => void>()
  const saved: SaveAsRequest[] = []
  let changeCount = 0
  let startupChecked = false

  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
  let scheme: 'light' | 'dark' = media?.matches ? 'dark' : 'light'
  applyScheme(scheme)
  media?.addEventListener('change', (e) => {
    scheme = e.matches ? 'dark' : 'light'
    applyScheme(scheme)
    schemeHandlers.forEach((h) => h(scheme))
  })

  const commit = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    if (!draft) return
    base = draft
    fileText = joinEmbeddedLayout(draft, fileKind)
    draft = null
  }

  const flush = async (): Promise<void> => commit()

  const replaceFromOutside = (text: string): void => {
    const outside = splitEmbeddedLayout(text, fileKind)
    let value = outside
    let conflicted = false
    if (draft) {
      const r = mergeDocValues(base, outside, draft)
      value = r.value
      conflicted = r.conflicted
      draft = null
      if (timer) clearTimeout(timer)
      timer = null
      fileText = joinEmbeddedLayout(value, fileKind)
    } else {
      fileText = text
    }
    base = value
    replaceHandlers.forEach((h) => h(value, { conflicted }))
  }

  window.__studioDev = {
    getFileText: () => fileText,
    replaceFromOutside,
    saved,
    flush,
    changeCount: () => changeCount
  }

  return {
    kind: 'dev',
    fileKind,
    initial,
    readOnly: false,
    change(next) {
      changeCount++
      draft = next
      if (timer) clearTimeout(timer)
      timer = setTimeout(commit, DEBOUNCE_MS)
    },
    flush,
    onReplace(handler) {
      replaceHandlers.add(handler)
      if (!startupChecked) {
        startupChecked = true
        // An outside write between host creation and the first subscription is applied now.
        if (base !== initial) {
          const missed = base
          queueMicrotask(() => handler(missed, { conflicted: false }))
        }
      }
      return () => replaceHandlers.delete(handler)
    },
    async saveAs(request) {
      saved.push(request)
      return 'saved'
    },
    colorScheme: () => scheme,
    onColorScheme(handler) {
      schemeHandlers.add(handler)
      return () => schemeHandlers.delete(handler)
    }
  }
}
