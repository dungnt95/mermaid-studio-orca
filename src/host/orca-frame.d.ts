// Minimal ambient typings for the parts of `window.orca` this plugin uses. Trimmed from
// .orca-types/orca-frame/index.d.ts; `orca` is optional because the app also runs in a plain
// browser (dev host) where Orca's frame shell is absent.
import type { SaveAsRequest } from './types'

type OrcaDisposable = { dispose(): void }
type OrcaEditorContent = { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer }

interface OrcaEditorSession<T> {
  readonly value: T
  readonly readOnly: boolean
  change(next: T): void
  flush(): Promise<void>
  onReplace(handler: (value: T) => void): OrcaDisposable
  dispose(): void
}

interface OrcaFrameLike {
  on(
    event: 'theme',
    handler: (payload: { colorScheme: 'light' | 'dark' }) => unknown
  ): OrcaDisposable
  on(event: 'editor.flush', handler: (payload: undefined) => unknown): OrcaDisposable
  readonly files?: {
    saveAs(options: {
      suggestedName?: string
      mimeType?: string
      data: string | ArrayBuffer | ArrayBufferView
    }): Promise<{ status: 'saved' | 'cancelled' }>
  }
  readonly document?: {
    session<T>(options: {
      decode?: (content: OrcaEditorContent) => T
      encode?: (value: T) => OrcaEditorContent
      merge?: (base: T, outside: T, mine: T) => T
      debounceMs?: number
    }): Promise<OrcaEditorSession<T>>
  }
}

declare global {
  interface Window {
    orca?: OrcaFrameLike
    /** Dev host: initial file text. */
    __studioDevInitial?: string
    /** Dev host hooks for tests and manual checks. */
    __studioDev?: {
      getFileText(): string
      replaceFromOutside(text: string): void
      saved: SaveAsRequest[]
      flush(): Promise<void>
      /** Number of host.change calls so far. */
      changeCount(): number
    }
  }
}

export {}
