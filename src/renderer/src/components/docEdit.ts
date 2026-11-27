import type { EditorView } from '@codemirror/view'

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
