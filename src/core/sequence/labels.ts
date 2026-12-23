/**
 * Label text helpers for sequence diagrams. Message/note/alias text ends at `;`, `#` (comment)
 * or a newline, so editable text is stored with Mermaid entity codes (`#59;`, `#35;`) and
 * `<br/>` for line breaks.
 */

const ENTITY = /#\w+;/g

/** Returns the index of the first `#` that starts a comment (i.e. not an entity like `#35;`). */
export function findCommentStart(s: string, from = 0): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] !== '#') continue
    if (/^#\w+;/.test(s.slice(i))) {
      i += s.slice(i).match(/^#\w+;/)![0].length - 1
      continue
    }
    return i
  }
  return -1
}

/** Source text → what the user edits (numeric entities decoded, `<br/>` → newline). */
export function decodeLabel(raw: string): string {
  return raw.replace(/<br\s*\/?>/gi, '\n').replace(/#(\d+);/g, (m, n: string) => {
    const code = Number(n)
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
  })
}

/** Edited text → source text safe inside a message/note/alias/label. Empty → null. */
export function encodeLabel(value: string): string {
  const normalized = value.replace(/\r\n?/g, '\n').trim()
  let out = ''
  let cursor = 0
  const escapePlain = (chunk: string): string =>
    chunk.replace(/[#;]/g, (c) => (c === '#' ? '#35;' : '#59;')).replace(/\n/g, '<br/>')
  for (const m of normalized.matchAll(ENTITY)) {
    out += escapePlain(normalized.slice(cursor, m.index)) + m[0]
    cursor = (m.index ?? 0) + m[0].length
  }
  out += escapePlain(normalized.slice(cursor))
  return out
}

/** Normalisation used when comparing label text from the model and from Mermaid's db. */
export function normalizeLabel(text: string | undefined): string {
  if (text === undefined) return ''
  // Mermaid stores entity codes in its placeholder form (ﬂ°°35¶ß = &#35;).
  const restored = text
    .replace(/&#(\d+);/g, (_m, n: string) => `#${n};`)
    .replace(/ﬂ°°(\d+)¶ß/g, (_m, n: string) => `#${n};`)
    .replace(/ﬂ°(\w+)¶ß/g, (_m, n: string) => `#${n};`)
  return decodeLabel(restored)
    .replace(/^\s*:?(?:no)?wrap:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}
