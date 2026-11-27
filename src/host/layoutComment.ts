import type { LayoutBlock, LayoutEngine, LayoutMode, NodePosition } from '../core/layout/sidecar'
import { isValidSize } from '../core/layout/sidecar'

/**
 * One diagram's manual layout as a single Mermaid comment line at the end of the diagram:
 *
 *   %% studio-layout: v2;e=elk;m=auto;n=A:120,40;B:300,40,180x60
 *
 * `e` engine (omitted = none), `m` mode (omitted = manual), `n` node list (always last, `;`
 * separated, `id:x,y` or `id:x,y,WxH`, integers only, sorted by id). Ids escape `% ; : , =`,
 * whitespace and control characters as `%XX`, so a payload never holds `%%`, a newline or a
 * separator. Mermaid ignores `%%` lines, so other viewers render the diagram unchanged.
 */
export const LAYOUT_COMMENT_PREFIX = '%% studio-layout:'
const VERSION = 'v2'
const COMMENT_RE = /^[ \t]*%%[ \t]*studio-layout:[ \t]*(.*?)[ \t]*$/
// eslint-disable-next-line no-control-regex
const ESCAPE_RE = /[%;:,=\s\u0000-\u001f\u007f]/gu

export type StoredLayout = Pick<LayoutBlock, 'mode' | 'engine' | 'nodes'>

const esc = (id: string): string => id.replace(ESCAPE_RE, (c) => encodeURIComponent(c))
const int = (n: number): number => Math.round(n) + 0 // +0 turns -0 into 0

/** Whether a block has anything worth writing. */
export function hasStoredLayout(block: StoredLayout): boolean {
  return block.mode === 'manual' || Object.keys(block.nodes).length > 0
}

export function encodeLayout(block: StoredLayout): string {
  const head = [VERSION]
  if (block.engine) head.push(`e=${block.engine}`)
  if (block.mode === 'auto') head.push('m=auto')
  const nodes = Object.keys(block.nodes)
    .sort()
    .map((id) => {
      const p: NodePosition | undefined = Object.getOwnPropertyDescriptor(block.nodes, id)?.value
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
      const size =
        isValidSize(p.w) && isValidSize(p.h)
          ? `,${Math.max(1, int(p.w))}x${Math.max(1, int(p.h))}`
          : ''
      return `${esc(id)}:${int(p.x)},${int(p.y)}${size}`
    })
    .filter((n): n is string => n !== null)
  if (nodes.length > 0) nodes[0] = `n=${nodes[0]}`
  return [...head, ...nodes].join(';')
}

const INT_RE = /^-?\d+$/

export function decodeLayout(payload: string): StoredLayout | null {
  const parts = payload.split(';')
  if (parts[0] !== VERSION) return null
  let mode: LayoutMode = 'manual'
  let engine: LayoutEngine | undefined
  const nodes: Record<string, NodePosition> = {}
  let inNodes = false
  for (const part of parts.slice(1)) {
    let entry = part
    if (!inNodes) {
      if (part.startsWith('e=')) {
        const v = part.slice(2)
        if (v === 'elk' || v === 'dagre') engine = v
        continue
      }
      if (part.startsWith('m=')) {
        if (part.slice(2) === 'auto') mode = 'auto'
        continue
      }
      if (!part.startsWith('n=')) continue
      inNodes = true
      entry = part.slice(2)
    }
    const colon = entry.indexOf(':')
    if (colon <= 0) continue
    let id: string
    try {
      id = decodeURIComponent(entry.slice(0, colon))
    } catch {
      continue
    }
    const [x, y, size, ...rest] = entry.slice(colon + 1).split(',')
    if (rest.length > 0 || !INT_RE.test(x ?? '') || !INT_RE.test(y ?? '')) continue
    const pos: NodePosition = { x: Number(x) + 0, y: Number(y) + 0 }
    if (size !== undefined) {
      const m = /^(\d+)x(\d+)$/.exec(size)
      if (!m || Number(m[1]) < 1 || Number(m[2]) < 1) continue
      pos.w = Number(m[1])
      pos.h = Number(m[2])
    }
    Object.defineProperty(nodes, id, {
      value: pos,
      enumerable: true,
      writable: true,
      configurable: true
    })
  }
  return { mode, ...(engine ? { engine } : {}), nodes }
}

export interface StrippedText {
  text: string
  /** Raw payload of the layout comment, or null when the text has none. */
  payload: string | null
}

/** Removes the layout comment (the last non-blank line) from a diagram's text. */
export function stripLayoutComment(text: string): StrippedText {
  let end = text.length
  // Walk back over trailing blank lines to the last content line.
  for (;;) {
    const lineStart = text.lastIndexOf('\n', end - 1) + 1
    const line = text.slice(lineStart, end).replace(/\r$/, '')
    if (line.trim() === '' && lineStart > 0) {
      end = lineStart - 1
      continue
    }
    const m = COMMENT_RE.exec(line)
    if (!m) return { text, payload: null }
    // Drop the line with its own eol; at EOF drop the preceding eol instead.
    const lineEnd = end > lineStart && text[end - 1] === '\r' ? end - 1 : end
    const eolAfter = text.startsWith('\r\n', lineEnd) ? 2 : text.startsWith('\n', lineEnd) ? 1 : 0
    if (eolAfter > 0 || lineStart === 0) {
      return { text: text.slice(0, lineStart) + text.slice(lineEnd + eolAfter), payload: m[1] }
    }
    const eolBefore = text.startsWith('\r\n', lineStart - 2) ? 2 : 1
    return { text: text.slice(0, lineStart - eolBefore), payload: m[1] }
  }
}

/** Appends the layout comment as the last line (existing one replaced). */
export function appendLayoutComment(text: string, payload: string): string {
  const base = stripLayoutComment(text).text
  const line = `${LAYOUT_COMMENT_PREFIX} ${payload}`
  if (base === '') return line
  const eol = base.includes('\r\n') ? '\r\n' : '\n'
  return base.endsWith('\n') ? base + line + eol : base + eol + line
}
