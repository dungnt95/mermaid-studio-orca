import { parseSidecar, serializeSidecar } from '../core/layout/sidecar'
import type { DocValue } from './types'

export const LAYOUT_KEY = 'mermaid-studio-layout'

const OPENER_RE = /^---[ \t]*\r?\n/
const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const LINE_PREFIX = `${LAYOUT_KEY}:`

function detectEol(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

function compactLayoutJson(layout: NonNullable<DocValue['layout']>): string {
  return JSON.stringify(JSON.parse(serializeSidecar(layout)))
}

/** Separates the embedded layout line from the file text. Never loses data: an invalid layout
 *  line stays in the text and `layout` is null. */
export function splitEmbeddedLayout(fileText: string): DocValue {
  const match = FRONTMATTER_RE.exec(fileText)
  if (!match) return { text: fileText, layout: null }
  const opener = OPENER_RE.exec(fileText)
  if (!opener) return { text: fileText, layout: null }

  const innerStart = opener[0].length
  const inner = match[1]
  const lines = inner.split('\n')
  let offset = innerStart
  let found = -1
  let lineStart = 0
  let lineEnd = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith(LINE_PREFIX)) {
      found = i
      lineStart = offset
      lineEnd = offset + line.replace(/\r$/, '').length
      lineEnd += fileText.startsWith('\r\n', lineEnd) ? 2 : 1
      break
    }
    offset += line.length + 1
  }
  if (found < 0) return { text: fileText, layout: null }

  const layout = parseSidecar(lines[found].slice(LINE_PREFIX.length).trim())
  if (!layout) return { text: fileText, layout: null }

  const remaining = lines.filter((_, i) => i !== found)
  if (remaining.every((l) => l.trim() === '')) {
    return { text: fileText.slice(match[0].length), layout }
  }
  return { text: fileText.slice(0, lineStart) + fileText.slice(lineEnd), layout }
}

/** Inverse of {@link splitEmbeddedLayout}. */
export function joinEmbeddedLayout(value: DocValue): string {
  const { text, layout } = value
  if (!layout || layout.blocks.length === 0) return text
  const line = `${LAYOUT_KEY}: ${compactLayoutJson(layout)}`
  const eol = detectEol(text)
  const match = FRONTMATTER_RE.exec(text)
  const opener = OPENER_RE.exec(text)
  if (!match || !opener) return `---${eol}${line}${eol}---${eol}${text}`
  // Insert before the closing `---` line: right after the inner content.
  const innerEnd = opener[0].length + match[1].length
  return text.slice(0, innerEnd) + eol + line + text.slice(innerEnd)
}
