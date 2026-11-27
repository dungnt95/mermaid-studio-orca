/**
 * A text patch against the diagram source (offsets are UTF-16 code unit offsets
 * into the block text, exactly like CodeMirror ChangeSpec). Patches in one array
 * refer to the ORIGINAL text (non-overlapping, sorted by `from`), so they can be
 * dispatched as a single CodeMirror transaction (one undo step).
 */
export interface Patch {
  from: number
  to: number
  insert: string
}

/** Applies non-overlapping patches (relative to the original text). */
export function applyPatches(text: string, patches: readonly Patch[]): string {
  const sorted = [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
  let out = ''
  let cursor = 0
  for (const p of sorted) {
    if (p.from < cursor || p.to < p.from || p.to > text.length) {
      throw new RangeError(`Invalid or overlapping patch ${p.from}-${p.to}`)
    }
    out += text.slice(cursor, p.from) + p.insert
    cursor = p.to
  }
  return out + text.slice(cursor)
}
