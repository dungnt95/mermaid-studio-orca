/**
 * Lossless, indentation-based model of a Mermaid `mindmap` source.
 *
 * The scanner mirrors Mermaid 12's mindmap lexer (mindmap.jison) closely enough to give every
 * node exact source offsets, while leaving every byte it does not own (comments, blank lines,
 * directives, frontmatter, CRLF, tabs) untouched. Node `index` is the document order, which is
 * also Mermaid's own node id (`node_<index>` in the rendered SVG).
 *
 * Anything the scanner cannot place with certainty makes `parseMindmap` return `ok: false`
 * (the canvas then stays read-only) instead of guessing.
 */

export type MindmapShape =
  'default' | 'square' | 'rounded' | 'circle' | 'bang' | 'cloud' | 'hexagon'

/** Mermaid's `nodeType` numbers (mindmapDb). */
export const MINDMAP_TYPE: Record<MindmapShape, number> = {
  default: 0,
  rounded: 1,
  square: 2,
  circle: 3,
  cloud: 4,
  bang: 5,
  hexagon: 6
}

export const MINDMAP_SHAPES: readonly MindmapShape[] = [
  'default',
  'square',
  'rounded',
  'circle',
  'bang',
  'cloud',
  'hexagon'
]

export const SHAPE_DELIMS: Record<MindmapShape, { open: string; close: string; label: string }> = {
  default: { open: '', close: '', label: 'Default' },
  square: { open: '[', close: ']', label: 'Square' },
  rounded: { open: '(', close: ')', label: 'Rounded' },
  circle: { open: '((', close: '))', label: 'Circle' },
  bang: { open: '))', close: '((', label: 'Bang' },
  cloud: { open: ')', close: '(', label: 'Cloud' },
  hexagon: { open: '{{', close: '}}', label: 'Hexagon' }
}

export type MindmapQuote = 'none' | 'string' | 'markdown'

export interface MindmapDeco {
  kind: 'icon' | 'class'
  value: string
  /** Source range of the marker plus value (`::icon(x)` / `:::x`). */
  from: number
  to: number
  /** Always true: Mermaid only accepts decorations on their own line below the node. */
  ownLine: boolean
}

export interface MindmapNode {
  /** Document order == Mermaid node id. */
  index: number
  parent: number
  children: number[]
  /** Raw indentation width (Mermaid compares widths, not characters). */
  level: number
  /** Exact leading whitespace of the node's first line. */
  indent: string
  /** Offset of the first line start. */
  lineStart: number
  /** Offset where the statement text starts (after the indent). */
  headFrom: number
  id: string
  shape: MindmapShape
  /** Offset of the opening delimiter, or -1 for default nodes. */
  openFrom: number
  /** Offset right after the closing delimiter, or -1 for default nodes. */
  closeTo: number
  quote: MindmapQuote
  /** Raw inner text range (inside quotes for string/markdown nodes). */
  textFrom: number
  textTo: number
  text: string
  decos: MindmapDeco[]
  /** End of the last owned line's content (no EOL), covering own-line decorations. */
  contentEnd: number
  /** Offset after the last owned line incl. its EOL (own-line decorations included). */
  endOffset: number
  /** `endOffset` of the last descendant (or own). */
  subtreeEnd: number
  /** Index of the last node of this subtree. */
  lastIndex: number
  /** Indent ranges ([from,to)) of every owned statement line (node line + own-line decos). */
  indentRanges: { from: number; to: number }[]
}

export interface MindmapModel {
  text: string
  eol: '\n' | '\r\n'
  nodes: MindmapNode[]
  /** Indent step used when a child is inserted under a childless node. */
  unit: string
  /** Offset right after the `mindmap` header line's EOL (or EOF if no trailing newline). */
  headerEnd: number
}

export type MindmapParse = { ok: true; model: MindmapModel } | { ok: false; reason: string }

interface Line {
  start: number
  end: number
  next: number
}

function lineAt(text: string, pos: number): Line {
  const nl = text.indexOf('\n', pos)
  if (nl < 0) return { start: pos, end: text.length, next: text.length }
  return { start: pos, end: nl > pos && text[nl - 1] === '\r' ? nl - 1 : nl, next: nl + 1 }
}

const FAIL = Symbol('fail')
type Fail = typeof FAIL

function matchSticky(re: RegExp, text: string, pos: number): RegExpExecArray | null {
  re.lastIndex = pos
  return re.exec(text)
}

const ID_RE = /[^\r\n()[\]{}]+/y
const DESC_RE = /[^)\](}]+/y
const PLAIN_STRING_RE = /[^"]+/y
const MD_STRING_RE = /[^`"]+/y

/** Lexer order of INITIAL node openers (the exotic `-)` / `(-` are not supported). */
const OPENERS = ['))', ')', '((', '{{', '(', '['] as const
/** NODE-state closers in lexer order. */
const CLOSERS = ['))', ')', ']', '}}', '(-', '-)', '((', '('] as const

function typeToShape(opener: string, closer: string): MindmapShape {
  switch (opener) {
    case '[':
      return 'square'
    case '(':
      return closer === ')' ? 'rounded' : 'cloud'
    case '((':
      return 'circle'
    case ')':
      return 'cloud'
    case '))':
      return 'bang'
    default:
      return 'hexagon'
  }
}

interface Statement {
  id: string
  shape: MindmapShape
  openFrom: number
  closeTo: number
  quote: MindmapQuote
  textFrom: number
  textTo: number
  /** Offset where the node part ended (decorations follow). */
  end: number
}

function parseNodePart(text: string, start: number): Statement | Fail {
  if (text.startsWith('-)', start) || text.startsWith('(-', start)) return FAIL
  let p = start
  let id = ''
  const opener0 = OPENERS.find((o) => text.startsWith(o, p))
  if (!opener0) {
    const m = matchSticky(ID_RE, text, p)
    if (!m) return FAIL
    p += m[0].length
    id = m[0]
  }
  const opener = opener0 ?? OPENERS.find((o) => text.startsWith(o, p))
  if (!opener) {
    // Default (border-less) node: the whole id run is the text; trailing blanks are not text.
    const trimmed = id.replace(/[ \t]+$/, '')
    return {
      id: trimmed,
      shape: 'default',
      openFrom: -1,
      closeTo: -1,
      quote: 'none',
      textFrom: start,
      textTo: start + trimmed.length,
      end: start + trimmed.length
    }
  }
  const openFrom = p
  p += opener.length
  let quote: MindmapQuote = 'none'
  let textFrom = p
  let textTo: number
  if (text.startsWith('"`', p)) {
    const end = text.indexOf('`"', p + 2)
    if (end < 0) return FAIL
    const m = matchSticky(MD_STRING_RE, text, p + 2)
    if (!m || p + 2 + m[0].length !== end) return FAIL
    quote = 'markdown'
    textFrom = p + 2
    textTo = end
    p = end + 2
  } else if (text[p] === '"') {
    const end = text.indexOf('"', p + 1)
    if (end < 0) return FAIL
    const m = matchSticky(PLAIN_STRING_RE, text, p + 1)
    if (!m || p + 1 + m[0].length !== end) return FAIL
    quote = 'string'
    textFrom = p + 1
    textTo = end
    p = end + 1
  } else {
    const m = matchSticky(DESC_RE, text, p)
    if (!m) return FAIL
    textTo = p + m[0].length
    p = textTo
  }
  const closer = CLOSERS.find((c) => text.startsWith(c, p))
  if (!closer) return FAIL
  p += closer.length
  return {
    id,
    shape: typeToShape(opener, closer),
    openFrom,
    closeTo: p,
    quote,
    textFrom,
    textTo,
    end: p
  }
}

/**
 * Parses decorations (own-line `::icon(x)` / `:::class`) or, after a node, only blanks and an
 * optional `%%` comment (Mermaid has no inline decorations). Returns the end of the last line
 * content consumed, or FAIL on foreign content.
 */
function parseTail(
  text: string,
  pos: number,
  ownLine: boolean,
  decos: MindmapDeco[]
): { contentEnd: number } | Fail {
  let p = pos
  for (;;) {
    while (text[p] === ' ' || text[p] === '\t') p++
    if (p >= text.length || text[p] === '\n' || text[p] === '\r') return { contentEnd: p }
    if (ownLine && text.startsWith('::icon(', p)) {
      const close = text.indexOf(')', p + 7)
      if (close < 0 || close === p + 7) return FAIL
      decos.push({ kind: 'icon', value: text.slice(p + 7, close), from: p, to: close + 1, ownLine })
      p = close + 1
      continue
    }
    if (ownLine && text.startsWith(':::', p)) {
      const line = lineAt(text, p)
      if (line.end === p + 3) return FAIL
      decos.push({
        kind: 'class',
        value: text.slice(p + 3, line.end),
        from: p,
        to: line.end,
        ownLine
      })
      return { contentEnd: line.end }
    }
    if (text.startsWith('%%', p)) return { contentEnd: lineAt(text, p).end }
    return FAIL
  }
}

function detectUnit(nodes: MindmapNode[]): string {
  const counts = new Map<string, number>()
  for (const n of nodes) {
    if (n.parent < 0) continue
    const parent = nodes[n.parent]
    if (n.indent.length > parent.indent.length && n.indent.startsWith(parent.indent)) {
      const diff = n.indent.slice(parent.indent.length)
      counts.set(diff, (counts.get(diff) ?? 0) + 1)
    }
  }
  let best = ''
  let bestCount = 0
  for (const [diff, count] of counts) {
    if (count > bestCount) {
      best = diff
      bestCount = count
    }
  }
  if (best) return best
  if (nodes[0]?.indent.includes('\t')) return '\t'
  return '  '
}

export function parseMindmap(text: string): MindmapParse {
  const nl = text.indexOf('\n')
  const eol: '\n' | '\r\n' = nl > 0 && text[nl - 1] === '\r' ? '\r\n' : '\n'
  let pos = 0

  // Frontmatter.
  if (text.startsWith('---')) {
    const first = lineAt(text, 0)
    if (text.slice(first.start, first.end).trimEnd() === '---') {
      let p = first.next
      let closed = false
      while (p < text.length) {
        const l = lineAt(text, p)
        p = l.next
        if (text.slice(l.start, l.end).trimEnd() === '---') {
          closed = true
          break
        }
        if (l.next >= text.length) break
      }
      if (!closed) return { ok: false, reason: 'Unterminated frontmatter.' }
      pos = p
    }
  }

  // Header: blank / comment / directive lines, then `mindmap`.
  let headerDone = false
  while (pos < text.length && !headerDone) {
    const l = lineAt(text, pos)
    const s = text.slice(l.start, l.end)
    if (/^\s*$/.test(s) || (/^\s*%%/.test(s) && !/^\s*%%\{/.test(s))) {
      pos = l.next
    } else if (/^\s*%%\{/.test(s)) {
      let cur = l
      while (!text.slice(cur.start, cur.end).includes('}%%') && cur.next < text.length) {
        cur = lineAt(text, cur.next)
      }
      pos = cur.next
    } else {
      const m = /^\s*mindmap\b/i.exec(s)
      if (!m) return { ok: false, reason: 'Not a mindmap.' }
      if (!/^\s*(%%.*)?$/.test(s.slice(m[0].length))) {
        return { ok: false, reason: 'Content on the `mindmap` line is not editable.' }
      }
      pos = l.next
      headerDone = true
    }
  }
  if (!headerDone) return { ok: false, reason: 'Not a mindmap.' }
  const headerEnd = pos

  const nodes: MindmapNode[] = []
  const stack: number[] = []
  let current: MindmapNode | null = null

  while (pos < text.length) {
    const l = lineAt(text, pos)
    const s = text.slice(l.start, l.end)
    if (/^\s*$/.test(s) || /^\s*%%/.test(s)) {
      pos = l.next
      continue
    }
    const indentLen = /^[ \t]*/.exec(s)![0].length
    const bodyFrom = l.start + indentLen
    if (/\s/.test(text[bodyFrom]))
      return { ok: false, reason: 'Unusual whitespace in indentation.' }
    const indent = text.slice(l.start, bodyFrom)

    if (text.startsWith('::icon(', bodyFrom) || text.startsWith(':::', bodyFrom)) {
      if (!current) return { ok: false, reason: 'Decoration before the first node.' }
      const tail = parseTail(text, bodyFrom, true, current.decos)
      if (tail === FAIL)
        return { ok: false, reason: `Unsupported syntax on line ${lineNo(text, l.start)}.` }
      const last = lineAt(text, tail.contentEnd)
      current.indentRanges.push({ from: l.start, to: bodyFrom })
      current.contentEnd = last.end
      current.endOffset = last.next
      pos = last.next
      continue
    }

    const stmt = parseNodePart(text, bodyFrom)
    if (stmt === FAIL)
      return { ok: false, reason: `Unsupported syntax on line ${lineNo(text, l.start)}.` }
    const decos: MindmapDeco[] = []
    const tail = parseTail(text, stmt.end, false, decos)
    if (tail === FAIL)
      return { ok: false, reason: `Unsupported syntax on line ${lineNo(text, l.start)}.` }
    const lastLine = lineAt(text, tail.contentEnd)

    const level = indent.length
    while (stack.length > 0 && nodes[stack[stack.length - 1]].level >= level) stack.pop()
    if (nodes.length > 0 && stack.length === 0) {
      return { ok: false, reason: `There can be only one root (line ${lineNo(text, l.start)}).` }
    }
    const node: MindmapNode = {
      index: nodes.length,
      parent: stack.length > 0 ? stack[stack.length - 1] : -1,
      children: [],
      level,
      indent,
      lineStart: l.start,
      headFrom: bodyFrom,
      id: stmt.shape === 'default' ? stmt.id : text.slice(bodyFrom, stmt.openFrom),
      shape: stmt.shape,
      openFrom: stmt.openFrom,
      closeTo: stmt.closeTo,
      quote: stmt.quote,
      textFrom: stmt.textFrom,
      textTo: stmt.textTo,
      text: text.slice(stmt.textFrom, stmt.textTo),
      decos,
      contentEnd: lastLine.end,
      endOffset: lastLine.next,
      subtreeEnd: lastLine.next,
      lastIndex: nodes.length,
      indentRanges: [{ from: l.start, to: bodyFrom }]
    }
    if (node.parent >= 0) nodes[node.parent].children.push(node.index)
    nodes.push(node)
    stack.push(node.index)
    current = node
    pos = lastLine.next
  }

  if (nodes.length === 0)
    return { ok: true, model: { text, eol, nodes: [], unit: '  ', headerEnd } }

  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]
    if (n.children.length > 0) {
      const last = nodes[n.children[n.children.length - 1]]
      n.subtreeEnd = last.subtreeEnd
      n.lastIndex = last.lastIndex
    } else {
      n.subtreeEnd = n.endOffset
    }
  }
  return { ok: true, model: { text, eol, nodes, unit: detectUnit(nodes), headerEnd } }
}

function lineNo(text: string, offset: number): number {
  let n = 1
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) n++
  return n
}

/** Indent used for a new child of `node`. */
export function childIndent(model: MindmapModel, node: MindmapNode): string {
  if (node.children.length > 0) return model.nodes[node.children[0]].indent
  return node.indent + model.unit
}

/** Source range of a node's own statement (no descendants), for "Show in code". */
export function nodeRange(node: MindmapNode): { from: number; to: number } {
  return { from: node.headFrom, to: node.contentEnd }
}

/** True when `maybeDescendant` lies in the subtree of `node` (inclusive). */
export function inSubtree(node: MindmapNode, maybeDescendant: number): boolean {
  return maybeDescendant >= node.index && maybeDescendant <= node.lastIndex
}
