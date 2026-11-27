import { createDevHost } from './devHost'
import { joinEmbeddedLayout, splitEmbeddedLayout } from './embeddedLayout'
import { mergeDocValues } from './merge'
import type { DocValue, FileKind, StudioHost } from './types'

function currentScheme(): 'light' | 'dark' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

/** Orca session host when `window.orca.document` exists, otherwise the in-memory dev host. */
export async function createHost(fileKind: FileKind): Promise<StudioHost> {
  const orca = window.orca
  if (!orca?.document) return createDevHost(fileKind)

  let lastMergeConflicted = false
  const session = await orca.document.session<DocValue>({
    decode: (c) => (c.kind === 'text' ? splitEmbeddedLayout(c.text, fileKind) : { text: '', layout: null }),
    encode: (v) => ({ kind: 'text', text: joinEmbeddedLayout(v, fileKind) }),
    merge: (b, o, m) => {
      const r = mergeDocValues(b, o, m)
      lastMergeConflicted = r.conflicted
      return r.value
    },
    debounceMs: 250
  })
  orca.on('editor.flush', () => session.flush())
  const initial = session.value
  let startupChecked = false

  return {
    kind: 'orca',
    fileKind,
    initial,
    readOnly: session.readOnly,
    change: (next) => session.change(next),
    flush: () => session.flush(),
    onReplace(handler) {
      const d = session.onReplace((value) => {
        const conflicted = lastMergeConflicted
        lastMergeConflicted = false
        handler(value, { conflicted })
      })
      if (!startupChecked) {
        startupChecked = true
        // An outside write between session creation and the first subscription would be lost.
        if (session.value !== initial) {
          queueMicrotask(() => handler(session.value, { conflicted: false }))
        }
      }
      return () => d.dispose()
    },
    async saveAs(request) {
      if (!orca.files) return 'unavailable'
      const r = await orca.files.saveAs(request)
      return r.status
    },
    colorScheme: currentScheme,
    onColorScheme(handler) {
      const d = orca.on('theme', (t) => handler(t.colorScheme))
      return () => d.dispose()
    }
  }
}
