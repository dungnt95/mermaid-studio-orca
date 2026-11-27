export interface TextRange {
  start: number
  end: number
}

export type StatementKind =
  | 'header'
  | 'frontmatter'
  | 'directive'
  | 'comment'
  | 'blank'
  | 'nodeDecl'
  | 'edgeChain'
  | 'subgraphStart'
  | 'subgraphEnd'
  | 'direction'
  | 'classDef'
  | 'class'
  | 'style'
  | 'linkStyle'
  | 'click'
  | 'opaque'

export type EdgeStroke = 'normal' | 'thick' | 'dotted' | 'invisible'

export type EdgeArrowType =
  | 'arrow_point'
  | 'arrow_open'
  | 'arrow_circle'
  | 'arrow_cross'
  | 'double_arrow_point'
  | 'double_arrow_circle'
  | 'double_arrow_cross'

export type ConnectorKind =
  | 'arrow'
  | 'open'
  | 'circle'
  | 'cross'
  | 'double_arrow'
  | 'double_circle'
  | 'double_cross'
  | 'dotted_arrow'
  | 'dotted_open'
  | 'dotted_circle'
  | 'dotted_cross'
  | 'dotted_double_arrow'
  | 'dotted_double_circle'
  | 'dotted_double_cross'
  | 'thick_arrow'
  | 'thick_open'
  | 'thick_circle'
  | 'thick_cross'
  | 'thick_double_arrow'
  | 'thick_double_circle'
  | 'thick_double_cross'
  | 'invisible'

export interface NodeMetadata {
  range: TextRange
  raw: string
  shape?: string
  shapeRange?: TextRange
  label?: string
  labelRange?: TextRange
  entries: Record<string, string>
}

export interface NodeToken {
  range: TextRange
  id: string
  idRange: TextRange
  shape?: string
  shapeRange?: TextRange
  openBracketRange?: TextRange
  closeBracketRange?: TextRange
  label?: string
  labelRange?: TextRange
  rawLabelRange?: TextRange
  className?: string
  classRange?: TextRange
  classNameRange?: TextRange
  metadata?: NodeMetadata
  metadataRange?: TextRange
}

export interface EdgeConnectorToken {
  range: TextRange
  startOpRange: TextRange
  endOpRange: TextRange
  raw: string
  kind: ConnectorKind
  stroke: EdgeStroke
  arrowType: EdgeArrowType
  length: number
  edgeId?: string
  edgeIdRange?: TextRange
  edgeIdPrefixRange?: TextRange
}

export interface EdgeSegment {
  segmentIndex: number
  fromGroup: NodeToken[]
  fromRange: TextRange
  fromAmpersands: TextRange[]
  connector: EdgeConnectorToken
  label?: string
  labelRange?: TextRange
  labelTokenRange?: TextRange
  labelSyntax?: 'pipe' | 'inline'
  toGroup: NodeToken[]
  toRange: TextRange
  toAmpersands: TextRange[]
}

export interface StatementBase {
  kind: StatementKind
  start: number
  end: number
  text: string
  bodyStart: number
  bodyEnd: number
}

export interface HeaderStatement extends StatementBase {
  kind: 'header'
  diagramKeyword: string
  direction?: string
  directionToken?: string
  directionRange?: TextRange
}

export interface FrontmatterStatement extends StatementBase {
  kind: 'frontmatter'
}

export interface DirectiveStatement extends StatementBase {
  kind: 'directive'
}

export interface CommentStatement extends StatementBase {
  kind: 'comment'
}

export interface BlankStatement extends StatementBase {
  kind: 'blank'
}

export interface NodeDeclStatement extends StatementBase {
  kind: 'nodeDecl'
  node: NodeToken
  nodes: NodeToken[]
  ampersands: TextRange[]
}

export interface EdgeChainStatement extends StatementBase {
  kind: 'edgeChain'
  groups: NodeToken[][]
  groupRanges: TextRange[]
  groupAmpersands: TextRange[][]
  segments: EdgeSegment[]
}

export interface SubgraphStartStatement extends StatementBase {
  kind: 'subgraphStart'
  id?: string
  idRange?: TextRange
  title?: string
  titleRange?: TextRange
}

export interface SubgraphEndStatement extends StatementBase {
  kind: 'subgraphEnd'
}

export interface DirectionStatement extends StatementBase {
  kind: 'direction'
  direction: string
  directionToken: string
  directionRange: TextRange
}

export interface ClassDefStatement extends StatementBase {
  kind: 'classDef'
  names: string[]
  nameRanges: TextRange[]
  styles: string
  stylesRange: TextRange
}

export interface ClassStatement extends StatementBase {
  kind: 'class'
  nodeIds: string[]
  nodeIdRanges: TextRange[]
  className: string
  classNameRange: TextRange
}

export interface StyleStatement extends StatementBase {
  kind: 'style'
  targetId: string
  targetIdRange: TextRange
  styles: string
  stylesRange: TextRange
}

export interface LinkStyleStatement extends StatementBase {
  kind: 'linkStyle'
  isDefault: boolean
  indices: number[]
  targetRange: TextRange
  interpolate?: string
  interpolateRange?: TextRange
  styles?: string
  stylesRange?: TextRange
}

export interface ClickStatement extends StatementBase {
  kind: 'click'
  nodeIds: string[]
  nodeIdRanges: TextRange[]
}

export interface OpaqueStatement extends StatementBase {
  kind: 'opaque'
}

export type Statement =
  | HeaderStatement
  | FrontmatterStatement
  | DirectiveStatement
  | CommentStatement
  | BlankStatement
  | NodeDeclStatement
  | EdgeChainStatement
  | SubgraphStartStatement
  | SubgraphEndStatement
  | DirectionStatement
  | ClassDefStatement
  | ClassStatement
  | StyleStatement
  | LinkStyleStatement
  | ClickStatement
  | OpaqueStatement

const DIRECTION_MAP: Record<string, string> = {
  LR: 'LR',
  RL: 'RL',
  TB: 'TB',
  BT: 'BT',
  TD: 'TB',
  BR: 'BR',
  '<': 'RL',
  '>': 'LR',
  '^': 'BT',
  v: 'TB'
}

function isHorizontalSpace(ch: string): boolean {
  return ch === ' ' || ch === '\t'
}

/**
 * Scan trailing delimiter/spaces up to and including at most one line break.
 * If `;` ends the statement and non-newline content follows on the same line,
 * stop right after `;` + horizontal spaces so the next statement starts cleanly.
 */
function consumeTrailingTrivia(input: string, from: number): number {
  let i = from
  while (i < input.length && (input[i] === ';' || isHorizontalSpace(input[i]))) {
    i++
  }
  if (i < input.length && input[i] === '\r') {
    i++
    if (i < input.length && input[i] === '\n') i++
  } else if (i < input.length && input[i] === '\n') {
    i++
  }
  return i
}

/**
 * Try scanning YAML frontmatter starting at bodyStart (`---` on its own line).
 */
function scanFrontmatterEnd(input: string, bodyStart: number): number | null {
  if (!input.startsWith('---', bodyStart)) return null
  let i = bodyStart + 3
  while (i < input.length && isHorizontalSpace(input[i])) i++
  if (i >= input.length) return null
  if (input[i] === '\r') i++
  if (input[i] !== '\n') return null
  i++

  while (i < input.length) {
    const lineStart = i
    while (i < input.length && input[i] !== '\n' && input[i] !== '\r') i++
    const line = input.slice(lineStart, i).trim()
    if (line === '---') {
      return i
    }
    if (i < input.length && input[i] === '\r') i++
    if (i < input.length && input[i] === '\n') i++
  }
  return null
}

/**
 * Scan statement body starting at `bodyStart` until depth-0 unquoted `;`, `\r`, `\n`, or EOF.
 */
function scanStatementBodyEnd(input: string, bodyStart: number): number {
  let i = bodyStart
  let shapeDataDepth = 0
  let squareDepth = 0
  let parenDepth = 0
  let curlyDepth = 0
  let inString = false
  let inMdString = false

  // Single-line keyword statements don't open shape brackets (except subgraph title `[...]`)
  const headSlice = input.slice(bodyStart, bodyStart + 24)
  const isKeywordStyleLine = /^(?:classDef|class|style|linkStyle|click|direction)\b/.test(headSlice)

  while (i < input.length) {
    const ch = input[i]

    if (inMdString) {
      if (ch === '`' && input[i + 1] === '"') {
        inMdString = false
        i += 2
        continue
      }
      i++
      continue
    }

    if (inString) {
      if (shapeDataDepth > 0 && ch === '\\' && i + 1 < input.length) {
        i += 2
        continue
      }
      if (ch === '"') {
        inString = false
      }
      i++
      continue
    }

    if (shapeDataDepth > 0) {
      if (ch === '"') {
        inString = true
      } else if (ch === '{') {
        shapeDataDepth++
      } else if (ch === '}') {
        shapeDataDepth--
      }
      i++
      continue
    }

    if (ch === '"' && input[i + 1] === '`') {
      inMdString = true
      i += 2
      continue
    }
    if (ch === '"') {
      if (input.indexOf('"', i + 1) !== -1) {
        inString = true
        i++
        continue
      }
    }

    if (
      !isKeywordStyleLine &&
      squareDepth === 0 &&
      parenDepth === 0 &&
      curlyDepth === 0 &&
      ch === '@' &&
      input[i + 1] === '{'
    ) {
      shapeDataDepth = 1
      i += 2
      continue
    }

    if (!isKeywordStyleLine) {
      if (ch === '[') {
        squareDepth++
        i++
        continue
      }
      if (ch === ']') {
        if (squareDepth > 0) squareDepth--
        i++
        continue
      }
      if (ch === '(') {
        parenDepth++
        i++
        continue
      }
      if (ch === ')') {
        if (parenDepth > 0) parenDepth--
        i++
        continue
      }
      if (ch === '{') {
        curlyDepth++
        i++
        continue
      }
      if (ch === '}') {
        if (curlyDepth > 0) curlyDepth--
        i++
        continue
      }
    }

    if (squareDepth === 0 && parenDepth === 0 && curlyDepth === 0) {
      if (ch === ';' || ch === '\r' || ch === '\n') {
        break
      }
    }

    i++
  }

  while (i > bodyStart && isHorizontalSpace(input[i - 1])) {
    i--
  }
  return i
}

/**
 * Check if a vertexStatement body contains a top-level link operator (outside quotes, @{...}, and brackets).
 */
function hasTopLevelLink(body: string): boolean {
  let i = 0
  let shapeDataDepth = 0
  let squareDepth = 0
  let parenDepth = 0
  let curlyDepth = 0
  let inString = false
  let inMdString = false

  while (i < body.length) {
    const ch = body[i]
    if (inMdString) {
      if (ch === '`' && body[i + 1] === '"') {
        inMdString = false
        i += 2
        continue
      }
      i++
      continue
    }
    if (inString) {
      if (shapeDataDepth > 0 && ch === '\\' && i + 1 < body.length) {
        i += 2
        continue
      }
      if (ch === '"') inString = false
      i++
      continue
    }
    if (shapeDataDepth > 0) {
      if (ch === '"') inString = true
      else if (ch === '{') shapeDataDepth++
      else if (ch === '}') shapeDataDepth--
      i++
      continue
    }

    if (ch === '"' && body[i + 1] === '`') {
      inMdString = true
      i += 2
      continue
    }
    if (ch === '"') {
      inString = true
      i++
      continue
    }
    if (
      squareDepth === 0 &&
      parenDepth === 0 &&
      curlyDepth === 0 &&
      ch === '@' &&
      body[i + 1] === '{'
    ) {
      shapeDataDepth = 1
      i += 2
      continue
    }
    if (ch === '[') {
      squareDepth++
      i++
      continue
    }
    if (ch === ']') {
      if (squareDepth > 0) squareDepth--
      i++
      continue
    }
    if (ch === '(') {
      parenDepth++
      i++
      continue
    }
    if (ch === ')') {
      if (parenDepth > 0) parenDepth--
      i++
      continue
    }
    if (ch === '{') {
      curlyDepth++
      i++
      continue
    }
    if (ch === '}') {
      if (curlyDepth > 0) curlyDepth--
      i++
      continue
    }

    if (squareDepth === 0 && parenDepth === 0 && curlyDepth === 0) {
      const rest = body.slice(i)
      if (
        /^(?:[xo<]?--+[xo>-]|[xo<]?==+[xo>=]|[xo<]?-?\.+-[xo>]?|~~~+|[xo<]?--\s|[xo<]?==\s|[xo<]?-\.\s)/.test(
          rest
        ) ||
        /^(?:[xo<]?--(?=[^\s>\-.])|[xo<]?==(?=[^\s=])|[xo<]?-\.(?=[^\s.]))/.test(rest)
      ) {
        return true
      }
    }
    i++
  }
  return false
}

function classifyBody(body: string, seenHeader: boolean): StatementKind {
  if (!seenHeader && /^(?:flowchart-elk|flowchart|graph|swimlane-beta)(?:\s|$)/.test(body)) {
    return 'header'
  }
  if (/^subgraph(?:\s|$)/.test(body)) return 'subgraphStart'
  if (body === 'end') return 'subgraphEnd'
  if (/^direction\s+(?:TB|BT|RL|LR|TD)\b/.test(body)) return 'direction'
  if (/^classDef(?:\s|$)/.test(body)) return 'classDef'
  if (/^class(?:\s|$)/.test(body)) return 'class'
  if (/^style(?:\s|$)/.test(body)) return 'style'
  if (/^linkStyle(?:\s|$)/.test(body)) return 'linkStyle'
  if (/^click(?:\s|$)/.test(body)) return 'click'
  if (/^accTitle\s*:/.test(body) || /^accDescr\s*[:{]/.test(body)) return 'opaque'

  if (hasTopLevelLink(body)) return 'edgeChain'
  if (body.length > 0) return 'nodeDecl'
  return 'opaque'
}

// ============================================================================
// Token Scanners (all offsets relative to `src` then shifted by `baseOffset`)
// ============================================================================

function unquoteLabel(raw: string): string {
  const t = raw.trim()
  if (t.startsWith('"`') && t.endsWith('`"') && t.length >= 4) {
    return t.slice(2, -2)
  }
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
    return t.slice(1, -1)
  }
  return t
}

function trimRange(src: string, start: number, end: number): TextRange {
  let s = start
  let e = end
  while (s < e && isHorizontalSpace(src[s])) s++
  while (e > s && isHorizontalSpace(src[e - 1])) e--
  return { start: s, end: e }
}

/**
 * Scan quoted `"..."` or markdown ``"`...`"`` starting at `i` (where `src[i] === '"'`).
 */
function scanQuoted(
  src: string,
  i: number
): { text: string; innerStart: number; innerEnd: number; next: number } {
  if (src[i] === '"' && src[i + 1] === '`') {
    const end = src.indexOf('`"', i + 2)
    if (end !== -1) {
      return { text: src.slice(i + 2, end), innerStart: i + 2, innerEnd: end, next: end + 2 }
    }
  }
  if (src[i] === '"') {
    const end = src.indexOf('"', i + 1)
    if (end !== -1) {
      return { text: src.slice(i + 1, end), innerStart: i + 1, innerEnd: end, next: end + 1 }
    }
  }
  return { text: '', innerStart: i + 1, innerEnd: i + 1, next: i + 1 }
}

const SHAPE_DELIMITERS: { open: string; close: string; shape: string }[] = [
  { open: '(((', close: ')))', shape: 'doublecircle' },
  { open: '((', close: '))', shape: 'circle' },
  { open: '([', close: '])', shape: 'stadium' },
  { open: '[[', close: ']]', shape: 'subroutine' },
  { open: '[(', close: ')]', shape: 'cylinder' },
  { open: '(-', close: '-)', shape: 'ellipse' },
  { open: '{{', close: '}}', shape: 'hexagon' },
  { open: '[/', close: '/]', shape: 'lean_right' },
  { open: '[\\', close: '\\]', shape: 'lean_left' },
  { open: '[/', close: '\\]', shape: 'trapezoid' },
  { open: '[\\', close: '/]', shape: 'inv_trapezoid' },
  { open: '[|', close: ']', shape: 'rect' },
  { open: '[', close: ']', shape: 'square' },
  { open: '(', close: ')', shape: 'round' },
  { open: '{', close: '}', shape: 'diamond' },
  { open: '>', close: ']', shape: 'odd' }
]

interface ShapeReadResult {
  label: string
  shape: string
  next: number
  shapeRange: TextRange
  openBracketRange: TextRange
  closeBracketRange: TextRange
  labelRange: TextRange
  rawLabelRange: TextRange
}

function tryReadShape(src: string, i: number, baseOffset: number): ShapeReadResult | null {
  if (src.startsWith('[/', i) || src.startsWith('[\\', i)) {
    const open = src.slice(i, i + 2)
    let j = i + 2
    while (j < src.length && isHorizontalSpace(src[j])) j++
    if (src[j] === '"') {
      const q = scanQuoted(src, j)
      let k = q.next
      while (k < src.length && isHorizontalSpace(src[k])) k++
      if (src.startsWith('/]', k) || src.startsWith('\\]', k)) {
        const close = src.slice(k, k + 2)
        const shape =
          open === '[/'
            ? close === '/]'
              ? 'lean_right'
              : 'trapezoid'
            : close === '\\]'
              ? 'lean_left'
              : 'inv_trapezoid'
        return {
          label: q.text,
          shape,
          next: k + 2,
          shapeRange: { start: baseOffset + i, end: baseOffset + k + 2 },
          openBracketRange: { start: baseOffset + i, end: baseOffset + i + 2 },
          closeBracketRange: { start: baseOffset + k, end: baseOffset + k + 2 },
          labelRange: { start: baseOffset + q.innerStart, end: baseOffset + q.innerEnd },
          rawLabelRange: { start: baseOffset + i + 2, end: baseOffset + k }
        }
      }
    } else {
      let scan = i + 2
      while (scan < src.length - 1) {
        if ((src[scan] === '/' || src[scan] === '\\') && src[scan + 1] === ']') {
          const close = src.slice(scan, scan + 2)
          const shape =
            open === '[/'
              ? close === '/]'
                ? 'lean_right'
                : 'trapezoid'
              : close === '\\]'
                ? 'lean_left'
                : 'inv_trapezoid'
          const trimmed = trimRange(src, i + 2, scan)
          return {
            label: src.slice(trimmed.start, trimmed.end),
            shape,
            next: scan + 2,
            shapeRange: { start: baseOffset + i, end: baseOffset + scan + 2 },
            openBracketRange: { start: baseOffset + i, end: baseOffset + i + 2 },
            closeBracketRange: { start: baseOffset + scan, end: baseOffset + scan + 2 },
            labelRange: { start: baseOffset + trimmed.start, end: baseOffset + trimmed.end },
            rawLabelRange: { start: baseOffset + i + 2, end: baseOffset + scan }
          }
        }
        scan++
      }
    }
  }

  for (const delim of SHAPE_DELIMITERS) {
    if (delim.open === '[/' || delim.open === '[\\') continue
    if (!src.startsWith(delim.open, i)) continue

    let j = i + delim.open.length
    if (delim.open === '[|') {
      const pipeIdx = src.indexOf('|', j)
      if (pipeIdx !== -1) j = pipeIdx + 1
    }

    let contentStart = j
    while (contentStart < src.length && isHorizontalSpace(src[contentStart])) contentStart++
    if (src[contentStart] === '"') {
      const q = scanQuoted(src, contentStart)
      let k = q.next
      while (k < src.length && isHorizontalSpace(src[k])) k++
      if (src.startsWith(delim.close, k)) {
        return {
          label: q.text,
          shape: delim.shape,
          next: k + delim.close.length,
          shapeRange: { start: baseOffset + i, end: baseOffset + k + delim.close.length },
          openBracketRange: { start: baseOffset + i, end: baseOffset + i + delim.open.length },
          closeBracketRange: {
            start: baseOffset + k,
            end: baseOffset + k + delim.close.length
          },
          labelRange: { start: baseOffset + q.innerStart, end: baseOffset + q.innerEnd },
          rawLabelRange: { start: baseOffset + j, end: baseOffset + k }
        }
      }
    }

    const closeIdx = src.indexOf(delim.close, j)
    if (closeIdx !== -1) {
      const trimmed = trimRange(src, j, closeIdx)
      const rawInner = src.slice(trimmed.start, trimmed.end)
      let label = unquoteLabel(rawInner)
      let labelStart = trimmed.start
      let labelEnd = trimmed.end
      if (rawInner.startsWith('"`') && rawInner.endsWith('`"') && rawInner.length >= 4) {
        labelStart += 2
        labelEnd -= 2
      } else if (rawInner.startsWith('"') && rawInner.endsWith('"') && rawInner.length >= 2) {
        labelStart += 1
        labelEnd -= 1
      } else {
        label = rawInner
      }
      return {
        label,
        shape: delim.shape,
        next: closeIdx + delim.close.length,
        shapeRange: { start: baseOffset + i, end: baseOffset + closeIdx + delim.close.length },
        openBracketRange: { start: baseOffset + i, end: baseOffset + i + delim.open.length },
        closeBracketRange: {
          start: baseOffset + closeIdx,
          end: baseOffset + closeIdx + delim.close.length
        },
        labelRange: { start: baseOffset + labelStart, end: baseOffset + labelEnd },
        rawLabelRange: { start: baseOffset + j, end: baseOffset + closeIdx }
      }
    }
  }
  return null
}

/**
 * Parse `@{ ... }` YAML-subset metadata block with exact ranges.
 * Mirrors js-yaml key: value rules (requires whitespace/newline after `:`) and block scalars `|` / `>`.
 */
function readShapeData(
  src: string,
  i: number,
  baseOffset: number
): { metadata: NodeMetadata; next: number } {
  let j = i + 2
  let depth = 1
  let inStr = false
  const contentStart = j
  while (j < src.length && depth > 0) {
    const ch = src[j]
    if (inStr) {
      if (ch === '\\' && j + 1 < src.length) {
        j += 2
        continue
      }
      if (ch === '"') inStr = false
    } else {
      if (ch === '"') inStr = true
      else if (ch === '{') depth++
      else if (ch === '}') depth--
    }
    j++
  }
  const contentEnd = depth === 0 ? j - 1 : j
  const rawYaml = src.slice(contentStart, contentEnd)
  const entries: Record<string, string> = {}
  let shape: string | undefined
  let shapeRange: TextRange | undefined
  let label: string | undefined
  let labelRange: TextRange | undefined

  let k = 0
  while (k < rawYaml.length) {
    // Skip delimiters/whitespace/comments
    while (
      k < rawYaml.length &&
      (rawYaml[k] === ' ' ||
        rawYaml[k] === '\t' ||
        rawYaml[k] === '\r' ||
        rawYaml[k] === '\n' ||
        rawYaml[k] === ',')
    ) {
      k++
    }
    if (k >= rawYaml.length) break

    const keyMatch = rawYaml.slice(k).match(/^([A-Za-z_][A-Za-z0-9_-]*)[ \t]*:(?=[ \t\r\n]|$)/)
    if (!keyMatch) {
      // Non-mapping scalar (e.g. `shape:circle` without space after `:`) -> skip line/comma
      while (
        k < rawYaml.length &&
        rawYaml[k] !== ',' &&
        rawYaml[k] !== '\n' &&
        rawYaml[k] !== '\r'
      ) {
        k++
      }
      continue
    }

    const key = keyMatch[1]
    k += keyMatch[0].length
    while (k < rawYaml.length && isHorizontalSpace(rawYaml[k])) k++

    let value = ''
    let valStart = k
    let valEnd = k

    if (rawYaml[k] === '"') {
      let p = k + 1
      let unescaped = ''
      while (p < rawYaml.length) {
        if (rawYaml[p] === '\\' && p + 1 < rawYaml.length) {
          const esc = rawYaml[p + 1]
          unescaped += esc === 'n' ? '\n' : esc === 'r' ? '\r' : esc === 't' ? '\t' : esc
          p += 2
          continue
        }
        if (rawYaml[p] === '"') {
          break
        }
        unescaped += rawYaml[p]
        p++
      }
      if (p < rawYaml.length && rawYaml[p] === '"') {
        value = unescaped
        valStart = k + 1
        valEnd = p
        k = p + 1
      } else {
        value = unescaped
        valStart = k + 1
        valEnd = p
        k = p
      }
    } else if (rawYaml[k] === "'") {
      const closeSq = rawYaml.indexOf("'", k + 1)
      if (closeSq !== -1) {
        value = rawYaml.slice(k + 1, closeSq)
        valStart = k + 1
        valEnd = closeSq
        k = closeSq + 1
      } else {
        k++
      }
    } else if (
      (rawYaml[k] === '|' || rawYaml[k] === '>') &&
      (k + 1 >= rawYaml.length || rawYaml[k + 1] === '\n' || rawYaml[k + 1] === '\r')
    ) {
      // YAML block scalar
      const isFolded = rawYaml[k] === '>'
      k++
      if (rawYaml[k] === '\r') k++
      if (rawYaml[k] === '\n') k++
      const lines: string[] = []
      let baseIndent: number | null = null
      const blockStart = k
      let blockEnd = k
      while (k < rawYaml.length) {
        const lineStart = k
        let indent = 0
        while (k < rawYaml.length && (rawYaml[k] === ' ' || rawYaml[k] === '\t')) {
          indent++
          k++
        }
        let lineEnd = k
        while (lineEnd < rawYaml.length && rawYaml[lineEnd] !== '\n' && rawYaml[lineEnd] !== '\r') {
          lineEnd++
        }
        const trimmedLine = rawYaml.slice(k, lineEnd)
        if (trimmedLine.length === 0) {
          lines.push('')
          k = lineEnd
          if (rawYaml[k] === '\r') k++
          if (rawYaml[k] === '\n') k++
          continue
        }
        if (baseIndent === null) {
          baseIndent = indent
        }
        if (
          indent < baseIndent ||
          (indent <= baseIndent && /^[A-Za-z_][A-Za-z0-9_-]*\s*:/.test(trimmedLine))
        ) {
          k = lineStart
          break
        }
        lines.push(rawYaml.slice(lineStart + baseIndent, lineEnd))
        blockEnd = lineEnd
        k = lineEnd
        if (rawYaml[k] === '\r') k++
        if (rawYaml[k] === '\n') k++
      }
      value = (isFolded ? lines.join(' ') : lines.join('\n')) + '\n'
      valStart = blockStart
      valEnd = blockEnd
    } else {
      const start = k
      while (
        k < rawYaml.length &&
        rawYaml[k] !== ',' &&
        rawYaml[k] !== '\n' &&
        rawYaml[k] !== '\r'
      ) {
        k++
      }
      const tr = trimRange(rawYaml, start, k)
      valStart = tr.start
      valEnd = tr.end
      value = rawYaml.slice(valStart, valEnd)
    }

    entries[key] = value
    const docRange: TextRange = {
      start: baseOffset + contentStart + valStart,
      end: baseOffset + contentStart + valEnd
    }
    if (key === 'shape') {
      shape = value
      shapeRange = docRange
    } else if (key === 'label') {
      label = value
      labelRange = docRange
    }
  }

  return {
    metadata: {
      range: { start: baseOffset + i, end: baseOffset + j },
      raw: rawYaml,
      shape,
      shapeRange,
      label,
      labelRange,
      entries
    },
    next: j
  }
}

/**
 * Read a node idString starting at `i`, stopping before whitespace, shape openers, `:::`, `@{`, or link operators.
 */
function readIdString(src: string, i: number): { id: string; next: number } {
  let j = i
  while (j < src.length) {
    const ch = src[j]
    if (/\s/.test(ch)) break
    if (ch === '[' || ch === '(' || ch === '{' || ch === '>') break
    if (ch === '"' || ch === '|') break
    if (src.startsWith(':::', j)) break
    if (src.startsWith('@{', j)) break
    if (ch === '@' && j > i && src[j + 1] !== '{' && src[j + 1] !== '"') {
      break
    }
    if (ch === '<') break
    if (ch === '~' && src.startsWith('~~~', j)) break
    if (ch === '=' && src[j + 1] === '=') break
    if (ch === '-' && (src[j + 1] === '-' || src[j + 1] === '.')) {
      break
    }
    j++
  }
  return { id: src.slice(i, j), next: j }
}

function classifyConnector(stroke: EdgeStroke, arrowType: EdgeArrowType): ConnectorKind {
  if (stroke === 'invisible') return 'invisible'
  const suffix =
    arrowType === 'arrow_point'
      ? 'arrow'
      : arrowType === 'arrow_open'
        ? 'open'
        : arrowType === 'arrow_circle'
          ? 'circle'
          : arrowType === 'arrow_cross'
            ? 'cross'
            : arrowType === 'double_arrow_point'
              ? 'double_arrow'
              : arrowType === 'double_arrow_circle'
                ? 'double_circle'
                : 'double_cross'
  if (stroke === 'normal') return suffix
  return `${stroke}_${suffix}` as ConnectorKind
}

function inferArrowType(startChar: string, endChar: string): EdgeArrowType {
  const hasStart = startChar === '<' || startChar === 'o' || startChar === 'x'
  const hasEnd = endChar === '>' || endChar === 'o' || endChar === 'x'
  if (hasStart && hasEnd) {
    if (startChar === 'o' || endChar === 'o') return 'double_arrow_circle'
    if (startChar === 'x' || endChar === 'x') return 'double_arrow_cross'
    return 'double_arrow_point'
  }
  if (endChar === '>' || startChar === '<') return 'arrow_point'
  if (endChar === 'o' || startChar === 'o') return 'arrow_circle'
  if (endChar === 'x' || startChar === 'x') return 'arrow_cross'
  return 'arrow_open'
}

function inferOperatorProps(op: string): {
  stroke: EdgeStroke
  arrowType: EdgeArrowType
  length: number
} {
  if (op.startsWith('~~~')) {
    return {
      stroke: 'invisible',
      arrowType: 'arrow_open',
      length: Math.max(1, op.length - 2)
    }
  }
  const startChar = op[0]
  const endChar = op[op.length - 1]
  const arrowType = inferArrowType(startChar, endChar)

  if (op.includes('==')) {
    const eqCount = (op.match(/=/g) ?? []).length
    return { stroke: 'thick', arrowType, length: Math.max(1, eqCount - 1) }
  }
  if (op.includes('.')) {
    const dotCount = (op.match(/\./g) ?? []).length
    return { stroke: 'dotted', arrowType, length: Math.max(1, dotCount) }
  }
  const dashCount = (op.match(/-/g) ?? []).length
  const hasArrowOrEndCap = arrowType !== 'arrow_open'
  return {
    stroke: 'normal',
    arrowType,
    length: Math.max(1, hasArrowOrEndCap ? dashCount - 1 : dashCount - 2)
  }
}

interface LinkReadResult {
  connector: EdgeConnectorToken
  label?: string
  labelRange?: TextRange
  labelTokenRange?: TextRange
  labelSyntax?: 'pipe' | 'inline'
  next: number
}

function tryReadLink(src: string, i: number, baseOffset: number): LinkReadResult | null {
  let j = i
  while (j < src.length && isHorizontalSpace(src[j])) j++

  let edgeId: string | undefined
  let edgeIdRange: TextRange | undefined
  let edgeIdPrefixRange: TextRange | undefined
  const idMatch = src.slice(j).match(/^([^\s"[\](){}|]+)@(?=[^{"])/)
  if (idMatch) {
    edgeId = idMatch[1]
    edgeIdRange = { start: baseOffset + j, end: baseOffset + j + edgeId.length }
    edgeIdPrefixRange = { start: baseOffset + j, end: baseOffset + j + idMatch[0].length }
    j += idMatch[0].length
  }

  const rest = src.slice(j)

  // 1. Complete LINK without inline text (check BEFORE START_LINK!)
  const completeMatch = rest.match(/^(?:[xo<]?--+[xo>-]|[xo<]?==+[xo>=]|[xo<]?-?\.+-[xo>]?|~~~+)/)
  if (completeMatch) {
    const op = completeMatch[0]
    const opStart = j
    const opEnd = j + op.length
    const opRange: TextRange = { start: baseOffset + opStart, end: baseOffset + opEnd }
    const props = inferOperatorProps(op)
    j = opEnd
    while (j < src.length && isHorizontalSpace(src[j])) j++

    let label: string | undefined
    let labelRange: TextRange | undefined
    let labelTokenRange: TextRange | undefined
    let labelSyntax: 'pipe' | 'inline' | undefined

    if (src[j] === '|') {
      const pipeStart = j
      j++
      const labelStart = j
      while (j < src.length && isHorizontalSpace(src[j])) j++
      if (src[j] === '"') {
        const q = scanQuoted(src, j)
        label = q.text
        labelRange = { start: baseOffset + q.innerStart, end: baseOffset + q.innerEnd }
        j = q.next
        while (j < src.length && src[j] !== '|') j++
        if (src[j] === '|') j++
        labelTokenRange = { start: baseOffset + pipeStart, end: baseOffset + j }
        labelSyntax = 'pipe'
      } else {
        const endPipe = src.indexOf('|', labelStart)
        if (endPipe !== -1) {
          const trimmed = trimRange(src, labelStart, endPipe)
          label = src.slice(trimmed.start, trimmed.end)
          labelRange = { start: baseOffset + trimmed.start, end: baseOffset + trimmed.end }
          j = endPipe + 1
          labelTokenRange = { start: baseOffset + pipeStart, end: baseOffset + j }
          labelSyntax = 'pipe'
        }
      }
    }

    return {
      connector: {
        range: opRange,
        startOpRange: opRange,
        endOpRange: opRange,
        raw: op,
        kind: classifyConnector(props.stroke, props.arrowType),
        stroke: props.stroke,
        arrowType: props.arrowType,
        length: props.length,
        edgeId,
        edgeIdRange,
        edgeIdPrefixRange
      },
      label,
      labelRange,
      labelTokenRange,
      labelSyntax,
      next: j
    }
  }

  // 2. START_LINK edgeText LINK
  const startMatch = rest.match(/^(?:([xo<]?--)|([xo<]?==)|([xo<]?-\.))/)
  if (startMatch) {
    const startOp = startMatch[0]
    const startOpStart = j
    const startOpEnd = j + startOp.length
    const family: 'normal' | 'thick' | 'dotted' = startMatch[1]
      ? 'normal'
      : startMatch[2]
        ? 'thick'
        : 'dotted'
    j = startOpEnd
    const textStart = j
    const endRegex =
      family === 'normal'
        ? /^[xo<]?--+[xo>-]/
        : family === 'thick'
          ? /^[xo<]?==+[xo>=]/
          : /^[xo<]?-?\.+-[xo>]?/

    while (j < src.length) {
      if (src[j] === '"') {
        const q = scanQuoted(src, j)
        j = q.next
        continue
      }
      const m = src.slice(j).match(endRegex)
      if (m) {
        const endOpStart = j
        const endOpEnd = j + m[0].length
        const trimmed = trimRange(src, textStart, endOpStart)
        const rawTrimmed = src.slice(trimmed.start, trimmed.end)
        let labelStart = trimmed.start
        let labelEnd = trimmed.end
        let label = rawTrimmed
        if (rawTrimmed.startsWith('"`') && rawTrimmed.endsWith('`"') && rawTrimmed.length >= 4) {
          labelStart += 2
          labelEnd -= 2
          label = rawTrimmed.slice(2, -2)
        } else if (
          rawTrimmed.startsWith('"') &&
          rawTrimmed.endsWith('"') &&
          rawTrimmed.length >= 2
        ) {
          labelStart += 1
          labelEnd -= 1
          label = rawTrimmed.slice(1, -1)
        }

        const startChar = startOp[0]
        const endChar = m[0][m[0].length - 1]
        const arrowType = inferArrowType(startChar, endChar)
        const stroke: EdgeStroke = family
        const fullOpRange: TextRange = {
          start: baseOffset + startOpStart,
          end: baseOffset + endOpEnd
        }

        return {
          connector: {
            range: fullOpRange,
            startOpRange: { start: baseOffset + startOpStart, end: baseOffset + startOpEnd },
            endOpRange: { start: baseOffset + endOpStart, end: baseOffset + endOpEnd },
            raw: `${startOp}...${m[0]}`,
            kind: classifyConnector(stroke, arrowType),
            stroke,
            arrowType,
            length: 1,
            edgeId,
            edgeIdRange,
            edgeIdPrefixRange
          },
          label,
          labelRange: { start: baseOffset + labelStart, end: baseOffset + labelEnd },
          labelTokenRange: { start: baseOffset + trimmed.start, end: baseOffset + trimmed.end },
          labelSyntax: 'inline',
          next: endOpEnd
        }
      }
      j++
    }
  }

  return null
}

function parseStyledVertex(
  src: string,
  i: number,
  baseOffset: number
): { token: NodeToken | null; next: number } {
  let j = i
  while (j < src.length && isHorizontalSpace(src[j])) j++
  if (j >= src.length) return { token: null, next: j }

  const tokenStart = j
  const { id, next: afterId } = readIdString(src, j)
  if (!id) return { token: null, next: j }
  const idRange: TextRange = { start: baseOffset + tokenStart, end: baseOffset + afterId }
  j = afterId

  let shape: string | undefined
  let shapeRange: TextRange | undefined
  let openBracketRange: TextRange | undefined
  let closeBracketRange: TextRange | undefined
  let label: string | undefined
  let labelRange: TextRange | undefined
  let rawLabelRange: TextRange | undefined
  let className: string | undefined
  let classRange: TextRange | undefined
  let classNameRange: TextRange | undefined
  let metadata: NodeMetadata | undefined
  let metadataRange: TextRange | undefined

  const shapeInfo = tryReadShape(src, j, baseOffset)
  if (shapeInfo) {
    label = shapeInfo.label
    shape = shapeInfo.shape
    shapeRange = shapeInfo.shapeRange
    openBracketRange = shapeInfo.openBracketRange
    closeBracketRange = shapeInfo.closeBracketRange
    labelRange = shapeInfo.labelRange
    rawLabelRange = shapeInfo.rawLabelRange
    j = shapeInfo.next
  }

  if (src.startsWith(':::', j)) {
    const clsStart = j
    j += 3
    const clsNameStart = j
    const clsRes = readIdString(src, j)
    if (clsRes.id) {
      className = clsRes.id
      classRange = { start: baseOffset + clsStart, end: baseOffset + clsRes.next }
      classNameRange = { start: baseOffset + clsNameStart, end: baseOffset + clsRes.next }
      j = clsRes.next
    }
  }

  if (src.startsWith('@{', j)) {
    const md = readShapeData(src, j, baseOffset)
    metadata = md.metadata
    metadataRange = md.metadata.range
    if (md.metadata.shape !== undefined) {
      shape = md.metadata.shape
    }
    if (md.metadata.label !== undefined) {
      label = md.metadata.label
      if (labelRange === undefined && md.metadata.labelRange) {
        labelRange = md.metadata.labelRange
      }
    }
    j = md.next
  }

  return {
    token: {
      range: { start: baseOffset + tokenStart, end: baseOffset + j },
      id,
      idRange,
      shape,
      shapeRange,
      openBracketRange,
      closeBracketRange,
      label,
      labelRange,
      rawLabelRange,
      className,
      classRange,
      classNameRange,
      metadata,
      metadataRange
    },
    next: j
  }
}

function parseNodeGroup(
  src: string,
  i: number,
  baseOffset: number
): {
  tokens: NodeToken[]
  range?: TextRange
  ampersands: TextRange[]
  next: number
} {
  const tokens: NodeToken[] = []
  const ampersands: TextRange[] = []
  let j = i

  while (j < src.length) {
    const first = parseStyledVertex(src, j, baseOffset)
    if (!first.token) break
    tokens.push(first.token)
    j = first.next

    let k = j
    while (k < src.length && isHorizontalSpace(src[k])) k++
    if (k > j && src[k] === '&' && k + 1 < src.length && isHorizontalSpace(src[k + 1])) {
      ampersands.push({ start: baseOffset + k, end: baseOffset + k + 1 })
      j = k + 2
      continue
    }
    break
  }

  const range =
    tokens.length > 0
      ? { start: tokens[0].range.start, end: tokens[tokens.length - 1].range.end }
      : undefined

  return { tokens, range, ampersands, next: j }
}

function parseEdgeChainBody(
  body: string,
  baseOffset: number
): {
  groups: NodeToken[][]
  groupRanges: TextRange[]
  groupAmpersands: TextRange[][]
  segments: EdgeSegment[]
} {
  const groups: NodeToken[][] = []
  const groupRanges: TextRange[] = []
  const groupAmpersands: TextRange[][] = []
  const segments: EdgeSegment[] = []
  let j = 0

  const firstGroup = parseNodeGroup(body, j, baseOffset)
  if (firstGroup.tokens.length === 0 || !firstGroup.range) {
    return { groups, groupRanges, groupAmpersands, segments }
  }
  groups.push(firstGroup.tokens)
  groupRanges.push(firstGroup.range)
  groupAmpersands.push(firstGroup.ampersands)
  j = firstGroup.next

  while (j < body.length) {
    const linkRes = tryReadLink(body, j, baseOffset)
    if (!linkRes) break
    const nextGroup = parseNodeGroup(body, linkRes.next, baseOffset)
    if (nextGroup.tokens.length === 0 || !nextGroup.range) break

    const segIdx = segments.length
    segments.push({
      segmentIndex: segIdx,
      fromGroup: groups[groups.length - 1],
      fromRange: groupRanges[groupRanges.length - 1],
      fromAmpersands: groupAmpersands[groupAmpersands.length - 1],
      connector: linkRes.connector,
      label: linkRes.label,
      labelRange: linkRes.labelRange,
      labelTokenRange: linkRes.labelTokenRange,
      labelSyntax: linkRes.labelSyntax,
      toGroup: nextGroup.tokens,
      toRange: nextGroup.range,
      toAmpersands: nextGroup.ampersands
    })

    groups.push(nextGroup.tokens)
    groupRanges.push(nextGroup.range)
    groupAmpersands.push(nextGroup.ampersands)
    j = nextGroup.next
  }

  return { groups, groupRanges, groupAmpersands, segments }
}

function parseSubgraphStartBody(
  body: string,
  baseOffset: number,
  hasTrailingWhitespaceBeforeEol: boolean
): { id?: string; idRange?: TextRange; title?: string; titleRange?: TextRange } {
  const kwMatch = body.match(/^subgraph\b[ \t]*/)
  if (!kwMatch) return {}
  const afterKw = kwMatch[0].length
  if (afterKw >= body.length) return {}

  const rest = body.slice(afterKw)
  const bracketIdx = rest.indexOf('[')
  if (bracketIdx !== -1 && rest.endsWith(']')) {
    const rawId = rest.slice(0, bracketIdx)
    const idTrim = trimRange(rest, 0, bracketIdx)
    let id: string | undefined
    let idRange: TextRange | undefined
    if (idTrim.end > idTrim.start) {
      const idToken = rawId.slice(idTrim.start, idTrim.end)
      id = unquoteLabel(idToken)
      if (idToken.startsWith('"') && idToken.endsWith('"') && idToken.length >= 2) {
        idRange = {
          start: baseOffset + afterKw + idTrim.start + 1,
          end: baseOffset + afterKw + idTrim.end - 1
        }
      } else {
        idRange = {
          start: baseOffset + afterKw + idTrim.start,
          end: baseOffset + afterKw + idTrim.end
        }
      }
    }

    const innerStart = bracketIdx + 1
    const innerEnd = rest.length - 1
    const titleTrim = trimRange(rest, innerStart, innerEnd)
    const titleToken = rest.slice(titleTrim.start, titleTrim.end)
    let title = unquoteLabel(titleToken)
    let tStart = titleTrim.start
    let tEnd = titleTrim.end
    if (titleToken.startsWith('"`') && titleToken.endsWith('`"') && titleToken.length >= 4) {
      tStart += 2
      tEnd -= 2
    } else if (titleToken.startsWith('"') && titleToken.endsWith('"') && titleToken.length >= 2) {
      tStart += 1
      tEnd -= 1
    } else {
      title = titleToken
    }
    return {
      id,
      idRange,
      title,
      titleRange: { start: baseOffset + afterKw + tStart, end: baseOffset + afterKw + tEnd }
    }
  }

  const trimmed = trimRange(rest, 0, rest.length)
  const rawToken = rest.slice(trimmed.start, trimmed.end)
  const unquoted = unquoteLabel(rawToken)
  let tStart = trimmed.start
  let tEnd = trimmed.end
  let isQuoted = false
  if (rawToken.startsWith('"`') && rawToken.endsWith('`"') && rawToken.length >= 4) {
    tStart += 2
    tEnd -= 2
    isQuoted = true
  } else if (rawToken.startsWith('"') && rawToken.endsWith('"') && rawToken.length >= 2) {
    tStart += 1
    tEnd -= 1
    isQuoted = true
  }

  if (/\s/.test(unquoted) || (!isQuoted && hasTrailingWhitespaceBeforeEol)) {
    return {
      title: unquoted,
      titleRange: { start: baseOffset + afterKw + tStart, end: baseOffset + afterKw + tEnd }
    }
  }

  return {
    id: unquoted,
    idRange: { start: baseOffset + afterKw + tStart, end: baseOffset + afterKw + tEnd },
    title: unquoted,
    titleRange: { start: baseOffset + afterKw + tStart, end: baseOffset + afterKw + tEnd }
  }
}

function splitCommaRanges(
  src: string,
  start: number,
  end: number,
  baseOffset: number
): { items: string[]; ranges: TextRange[] } {
  const items: string[] = []
  const ranges: TextRange[] = []
  let cur = start
  while (cur <= end) {
    const comma = src.indexOf(',', cur)
    const segEnd = comma !== -1 && comma < end ? comma : end
    const tr = trimRange(src, cur, segEnd)
    if (tr.end > tr.start) {
      items.push(src.slice(tr.start, tr.end))
      ranges.push({ start: baseOffset + tr.start, end: baseOffset + tr.end })
    }
    if (comma === -1 || comma >= end) break
    cur = comma + 1
  }
  return { items, ranges }
}

function buildStatement(
  kind: StatementKind,
  input: string,
  start: number,
  end: number,
  bodyStart: number,
  bodyEnd: number
): Statement {
  const text = input.slice(start, end)
  const body = input.slice(bodyStart, bodyEnd)
  const base: StatementBase = { kind, start, end, text, bodyStart, bodyEnd }

  switch (kind) {
    case 'header': {
      const m = body.match(/^(flowchart-elk|flowchart|graph|swimlane-beta)(?:[ \t]+([^\s;]+))?/)
      const diagramKeyword = m ? m[1] : body
      const dirToken = m?.[2]
      let directionRange: TextRange | undefined
      if (dirToken && m) {
        const dirOffset = m[0].length - dirToken.length
        directionRange = {
          start: bodyStart + dirOffset,
          end: bodyStart + dirOffset + dirToken.length
        }
      }
      return {
        ...base,
        kind: 'header',
        diagramKeyword,
        direction: dirToken ? (DIRECTION_MAP[dirToken] ?? dirToken) : 'TB',
        directionToken: dirToken,
        directionRange
      }
    }
    case 'subgraphStart': {
      const hasTrailingWs =
        bodyEnd < end &&
        isHorizontalSpace(input[bodyEnd]) &&
        !input.slice(bodyEnd, end).includes(';')
      const sg = parseSubgraphStartBody(body, bodyStart, hasTrailingWs)
      return {
        ...base,
        kind: 'subgraphStart',
        ...sg
      }
    }
    case 'direction': {
      const m = body.match(/^direction[ \t]+(TB|BT|RL|LR|TD)\b/)
      const dirToken = m ? m[1] : 'TB'
      const dirStart = m ? m[0].length - dirToken.length : 0
      return {
        ...base,
        kind: 'direction',
        direction: DIRECTION_MAP[dirToken] ?? dirToken,
        directionToken: dirToken,
        directionRange: { start: bodyStart + dirStart, end: bodyStart + dirStart + dirToken.length }
      }
    }
    case 'classDef': {
      const m = body.match(/^classDef[ \t]+([^\s]+)[ \t]+([\s\S]+)$/)
      if (m) {
        const nameStart = body.indexOf(m[1], 'classDef'.length)
        const { items, ranges } = splitCommaRanges(
          body,
          nameStart,
          nameStart + m[1].length,
          bodyStart
        )
        const stylesStart = body.indexOf(m[2], nameStart + m[1].length)
        const trimmedStyles = trimRange(body, stylesStart, body.length)
        return {
          ...base,
          kind: 'classDef',
          names: items,
          nameRanges: ranges,
          styles: body.slice(trimmedStyles.start, trimmedStyles.end),
          stylesRange: {
            start: bodyStart + trimmedStyles.start,
            end: bodyStart + trimmedStyles.end
          }
        }
      }
      return {
        ...base,
        kind: 'classDef',
        names: [],
        nameRanges: [],
        styles: '',
        stylesRange: { start: bodyEnd, end: bodyEnd }
      }
    }
    case 'class': {
      const m = body.match(/^class[ \t]+([^\s]+)[ \t]+([^\s;]+)/)
      if (m) {
        const idsStart = body.indexOf(m[1], 'class'.length)
        const { items, ranges } = splitCommaRanges(
          body,
          idsStart,
          idsStart + m[1].length,
          bodyStart
        )
        const clsStart = body.indexOf(m[2], idsStart + m[1].length)
        return {
          ...base,
          kind: 'class',
          nodeIds: items,
          nodeIdRanges: ranges,
          className: m[2],
          classNameRange: {
            start: bodyStart + clsStart,
            end: bodyStart + clsStart + m[2].length
          }
        }
      }
      return {
        ...base,
        kind: 'class',
        nodeIds: [],
        nodeIdRanges: [],
        className: '',
        classNameRange: { start: bodyEnd, end: bodyEnd }
      }
    }
    case 'style': {
      const m = body.match(/^style[ \t]+([^\s]+)[ \t]+([\s\S]+)$/)
      if (m) {
        const idStart = body.indexOf(m[1], 'style'.length)
        const stylesStart = body.indexOf(m[2], idStart + m[1].length)
        const trimmedStyles = trimRange(body, stylesStart, body.length)
        return {
          ...base,
          kind: 'style',
          targetId: m[1],
          targetIdRange: { start: bodyStart + idStart, end: bodyStart + idStart + m[1].length },
          styles: body.slice(trimmedStyles.start, trimmedStyles.end),
          stylesRange: {
            start: bodyStart + trimmedStyles.start,
            end: bodyStart + trimmedStyles.end
          }
        }
      }
      const idOnly = body.match(/^style[ \t]+([^\s]+)/)
      const targetId = idOnly?.[1] ?? ''
      const idStart = idOnly ? body.indexOf(targetId, 'style'.length) : body.length
      return {
        ...base,
        kind: 'style',
        targetId,
        targetIdRange: { start: bodyStart + idStart, end: bodyStart + idStart + targetId.length },
        styles: '',
        stylesRange: { start: bodyEnd, end: bodyEnd }
      }
    }
    case 'linkStyle': {
      const m = body.match(
        /^linkStyle[ \t]+(default|[0-9]+(?:[ \t]*,[ \t]*[0-9]+)*)(?:[ \t]+([\s\S]+))?$/
      )
      if (m) {
        const targetToken = m[1]
        const targetStart = body.indexOf(targetToken, 'linkStyle'.length)
        const targetRange: TextRange = {
          start: bodyStart + targetStart,
          end: bodyStart + targetStart + targetToken.length
        }
        const isDefault = targetToken === 'default'
        const indices = isDefault
          ? []
          : targetToken
              .split(',')
              .map((s) => Number.parseInt(s.trim(), 10))
              .filter((n) => !Number.isNaN(n))
        let rest = m[2] ?? ''
        let restOffset = rest ? body.indexOf(rest, targetStart + targetToken.length) : body.length
        let interpolate: string | undefined
        let interpolateRange: TextRange | undefined
        const interpMatch = rest.match(/^interpolate[ \t]+([^\s]+)(?:[ \t]+([\s\S]*))?$/)
        if (interpMatch) {
          interpolate = interpMatch[1]
          const interpStart = rest.indexOf(interpolate, 'interpolate'.length)
          interpolateRange = {
            start: bodyStart + restOffset + interpStart,
            end: bodyStart + restOffset + interpStart + interpolate.length
          }
          if (interpMatch[2] !== undefined) {
            const nextOffset = rest.indexOf(interpMatch[2], interpStart + interpolate.length)
            restOffset += nextOffset
            rest = interpMatch[2]
          } else {
            rest = ''
          }
        }
        const trimmedStyles = trimRange(rest, 0, rest.length)
        const styles =
          trimmedStyles.end > trimmedStyles.start
            ? rest.slice(trimmedStyles.start, trimmedStyles.end)
            : undefined
        const stylesRange =
          styles !== undefined
            ? {
                start: bodyStart + restOffset + trimmedStyles.start,
                end: bodyStart + restOffset + trimmedStyles.end
              }
            : undefined
        return {
          ...base,
          kind: 'linkStyle',
          isDefault,
          indices,
          targetRange,
          interpolate,
          interpolateRange,
          styles,
          stylesRange
        }
      }
      return {
        ...base,
        kind: 'linkStyle',
        isDefault: false,
        indices: [],
        targetRange: { start: bodyEnd, end: bodyEnd }
      }
    }
    case 'click': {
      const m = body.match(/^click[ \t]+([^\s]+)/)
      if (m) {
        const idsStart = body.indexOf(m[1], 'click'.length)
        const { items, ranges } = splitCommaRanges(
          body,
          idsStart,
          idsStart + m[1].length,
          bodyStart
        )
        return {
          ...base,
          kind: 'click',
          nodeIds: items,
          nodeIdRanges: ranges
        }
      }
      return { ...base, kind: 'click', nodeIds: [], nodeIdRanges: [] }
    }
    case 'nodeDecl': {
      const parsed = parseNodeGroup(body, 0, bodyStart)
      if (parsed.tokens.length === 0) {
        return { ...base, kind: 'opaque' }
      }
      return {
        ...base,
        kind: 'nodeDecl',
        node: parsed.tokens[0],
        nodes: parsed.tokens,
        ampersands: parsed.ampersands
      }
    }
    case 'edgeChain': {
      const parsed = parseEdgeChainBody(body, bodyStart)
      if (parsed.segments.length === 0) {
        if (parsed.groups.length === 1 && parsed.groups[0].length > 0) {
          return {
            ...base,
            kind: 'nodeDecl',
            node: parsed.groups[0][0],
            nodes: parsed.groups[0],
            ampersands: parsed.groupAmpersands[0]
          }
        }
        return { ...base, kind: 'opaque' }
      }
      return {
        ...base,
        kind: 'edgeChain',
        ...parsed
      }
    }
    case 'frontmatter':
    case 'directive':
    case 'comment':
    case 'blank':
    case 'subgraphEnd':
    case 'opaque':
    default:
      return { ...base, kind } as Statement
  }
}

export function splitStatements(input: string): Statement[] {
  if (input.length === 0) return []

  const statements: Statement[] = []
  let pos = 0
  let seenHeader = false

  while (pos < input.length) {
    const start = pos
    let i = pos
    while (i < input.length && (input[i] === ' ' || input[i] === '\t' || input[i] === ';')) {
      i++
    }

    // Blank / whitespace / semicolon-only line or trailing whitespace at EOF
    if (i === input.length || input[i] === '\r' || input[i] === '\n') {
      if (i < input.length && input[i] === '\r') {
        i++
        if (i < input.length && input[i] === '\n') i++
      } else if (i < input.length && input[i] === '\n') {
        i++
      }
      statements.push({
        kind: 'blank',
        start,
        end: i,
        text: input.slice(start, i),
        bodyStart: start,
        bodyEnd: start
      })
      pos = i
      continue
    }

    const bodyStart = i
    let kind: StatementKind
    let bodyEnd: number

    const fmEnd = !seenHeader ? scanFrontmatterEnd(input, bodyStart) : null
    if (fmEnd !== null) {
      kind = 'frontmatter'
      bodyEnd = fmEnd
    } else if (input.startsWith('%%{', bodyStart)) {
      const closeIdx = input.indexOf('}%%', bodyStart + 3)
      bodyEnd = closeIdx !== -1 ? closeIdx + 3 : input.length
      kind = 'directive'
    } else if (input.startsWith('%%', bodyStart)) {
      let cEnd = bodyStart + 2
      while (cEnd < input.length && input[cEnd] !== '\n' && input[cEnd] !== '\r') cEnd++
      bodyEnd = cEnd
      kind = 'comment'
    } else if (/^accDescr\s*\{/.test(input.slice(bodyStart, bodyStart + 20))) {
      const openBrace = input.indexOf('{', bodyStart)
      const closeBrace = input.indexOf('}', openBrace + 1)
      bodyEnd = closeBrace !== -1 ? closeBrace + 1 : input.length
      kind = 'opaque'
    } else if (/^acc(?:Title|Descr)\s*:/.test(input.slice(bodyStart, bodyStart + 20))) {
      let aEnd = bodyStart
      while (aEnd < input.length && input[aEnd] !== '\n' && input[aEnd] !== '\r') aEnd++
      bodyEnd = aEnd
      kind = 'opaque'
    } else {
      bodyEnd = scanStatementBodyEnd(input, bodyStart)
      const body = input.slice(bodyStart, bodyEnd)
      kind = classifyBody(body, seenHeader)
      if (kind === 'header') {
        seenHeader = true
      }
    }

    const end = consumeTrailingTrivia(input, bodyEnd)
    statements.push(buildStatement(kind, input, start, end, bodyStart, bodyEnd))
    pos = end
  }

  return statements
}
