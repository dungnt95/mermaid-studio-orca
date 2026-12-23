import type { ChangeSet } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

/** Map CodeMirror offsets (one character per newline) back to the original file's EOLs. */
export function applyDocumentChanges(raw: string, normalized: string, changes: ChangeSet): string {
  if (!raw.includes('\r')) return normalized
  const eol = raw.match(/\r\n?|\n/)![0]
  let extra = 0
  let crlf = raw.indexOf('\r\n')
  const rawOffset = (offset: number): number => {
    while (crlf >= 0 && crlf < offset + extra) {
      extra++
      crlf = raw.indexOf('\r\n', crlf + 2)
    }
    return offset + extra
  }
  let result = ''
  let cursor = 0
  changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
    result += raw.slice(cursor, rawOffset(from)) + inserted.sliceString(0, inserted.length, eol)
    cursor = rawOffset(to)
  })
  return result + raw.slice(cursor)
}

/**
 * Replaces the whole document with `next` in a single transaction (one undo step),
 * dispatching only the changed middle so cursor and scroll position survive.
 * Returns false when the document already equals `next`.
 */
export function replaceDocument(view: EditorView, next: string, userEvent: string): boolean {
  const current = view.state.doc.toString()
  if (current === next) return false
  let from = 0
  const maxPrefix = Math.min(current.length, next.length)
  while (from < maxPrefix && current.charCodeAt(from) === next.charCodeAt(from)) from++
  let tail = 0
  const maxTail = maxPrefix - from
  while (
    tail < maxTail &&
    current.charCodeAt(current.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)
  ) {
    tail++
  }
  view.dispatch({
    changes: { from, to: current.length - tail, insert: next.slice(from, next.length - tail) },
    userEvent,
    scrollIntoView: true
  })
  return true
}
