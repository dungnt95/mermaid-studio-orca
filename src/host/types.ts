import type { LayoutSidecar } from '../core/layout/sidecar'

/** Which custom editor entry opened the document. Orca does not tell a text editor the file
 *  name, so each manifest entry (editor/mmd.html, editor/md.html) declares its kind. */
export type FileKind = 'mermaid' | 'markdown'

/**
 * The document as the app sees it: the file text with the embedded layout line removed, plus
 * the parsed layout (the former `<file>.mermaid-layout.json` sidecar, now stored as a
 * `%% studio-layout: …` comment on the last line of each diagram; see layoutComment.ts).
 * `layout` is null when the file has none.
 */
export type DocValue = {
  text: string
  layout: LayoutSidecar | null
}

export type ReplaceInfo = {
  /** True when an outside write and local edits touched the same lines; the outside side won
   *  for those hunks, so the shell should tell the person. */
  conflicted: boolean
}

export type SaveAsRequest = {
  suggestedName: string
  mimeType: string
  data: string | ArrayBuffer
}

export type SaveAsResult = 'saved' | 'cancelled' | 'unavailable'

export interface StudioHost {
  readonly kind: 'orca' | 'dev'
  readonly fileKind: FileKind
  /** Document at startup. */
  readonly initial: DocValue
  readonly readOnly: boolean
  /** Schedule the full new value; the host debounces and sends it. No-op when read-only. */
  change(next: DocValue): void
  /** Send pending changes now. */
  flush(): Promise<void>
  /** The file changed outside the editor (agent, git, Source view) or a conflict merged. Never
   *  fires for this editor's own accepted edits. Returns an unsubscribe function. */
  onReplace(handler: (value: DocValue, info: ReplaceInfo) => void): () => void
  /** Save dialog for exports; must be called from a click or key press. */
  saveAs(request: SaveAsRequest): Promise<SaveAsResult>
  colorScheme(): 'light' | 'dark'
  onColorScheme(handler: (scheme: 'light' | 'dark') => void): () => void
}
