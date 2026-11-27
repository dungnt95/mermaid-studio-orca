import type {
  EdgeChainStatement,
  EdgeConnectorToken,
  EdgeSegment,
  NodeToken,
  OpExpectation,
  Statement
} from '../flow'
import type { Patch } from '../patch'
import type { EdgeKind, OpContext } from './types'

export const RESERVED_KEYWORDS: Record<string, true> = {
  end: true,
  graph: true,
  subgraph: true,
  flowchart: true,
  'flowchart-elk': true,
  'swimlane-beta': true,
  style: true,
  class: true,
  classdef: true,
  linkstyle: true,
  click: true,
  direction: true,
  default: true
}

export function isReservedKeyword(id: string): boolean {
  return Object.hasOwn(RESERVED_KEYWORDS, id.toLowerCase())
}
export function isValidNodeId(id: string): boolean {
  if (!id || isReservedKeyword(id)) return false
  return !/[\s[\](){}"'`;,&<>|=~]/.test(id)
}

export function nextNodeId(ctx: OpContext): string {
  const used = new Set<string>()
  for (const id of ctx.model.nodes.keys()) used.add(id)
  for (const sg of ctx.model.subgraphs) used.add(sg.id)
  for (const edge of ctx.model.edges) {
    if (edge.id) used.add(edge.id)
  }

  let n = 1
  while (true) {
    const candidate = `N${n}`
    if (!used.has(candidate) && !isReservedKeyword(candidate)) {
      return candidate
    }
    n++
  }
}

export function detectLineEnding(text: string): '\r\n' | '\n' {
  const idx = text.indexOf('\n')
  if (idx > 0 && text[idx - 1] === '\r') return '\r\n'
  if (text.includes('\r\n')) return '\r\n'
  return '\n'
}

export function getLineIndent(text: string, offset: number): string {
  let lineStart = offset
  while (lineStart > 0 && text[lineStart - 1] !== '\n' && text[lineStart - 1] !== '\r') {
    lineStart--
  }
  let wsEnd = lineStart
  while (wsEnd < text.length && (text[wsEnd] === ' ' || text[wsEnd] === '\t')) {
    wsEnd++
  }
  return text.slice(lineStart, wsEnd)
}

export function getStatementIndent(ctx: OpContext, stmtIndex: number): string {
  const stmt = ctx.statements[stmtIndex]
  if (!stmt) return '  '
  return getLineIndent(ctx.text, stmt.bodyStart)
}

function isBodyIndentCarrier(stmt: Statement): boolean {
  return (
    stmt.kind !== 'blank' &&
    stmt.kind !== 'header' &&
    stmt.kind !== 'frontmatter' &&
    stmt.kind !== 'directive' &&
    stmt.kind !== 'comment'
  )
}

export function detectIndent(ctx: OpContext, nearStmtIndex?: number): string {
  const { statements } = ctx
  if (statements.length === 0) return '  '

  const start =
    nearStmtIndex !== undefined
      ? Math.max(0, Math.min(nearStmtIndex, statements.length - 1))
      : statements.length - 1

  if (isBodyIndentCarrier(statements[start])) {
    return getStatementIndent(ctx, start)
  }

  for (let i = start - 1; i >= 0; i--) {
    if (isBodyIndentCarrier(statements[i])) {
      return getStatementIndent(ctx, i)
    }
  }
  for (let i = start + 1; i < statements.length; i++) {
    if (isBodyIndentCarrier(statements[i])) {
      return getStatementIndent(ctx, i)
    }
  }
  return '  '
}

/**
 * Quote only when needed: `"..."` if label is empty, has leading/trailing spaces,
 * or contains chars outside `[\p{L}\p{N} _.,-]`.
 */
export function needsQuoting(label: string): boolean {
  if (label.length === 0) return true
  if (/^\s|\s$/.test(label)) return true
  return /[^\p{L}\p{N} _.,-]/u.test(label)
}

export function escapeLabelText(label: string): string {
  return label.replace(/"/g, '&quot;').replace(/\r\n|\r|\n/g, '<br/>')
}

export function formatNodeLabel(label: string): string {
  if (label.length === 0) return '" "'
  const safe = escapeLabelText(label)
  return needsQuoting(safe) ? `"${safe}"` : safe
}

export function formatEdgeLabel(label: string, syntax: 'pipe' | 'inline' = 'pipe'): string {
  const safe = escapeLabelText(label)
  if (safe.length === 0) return '" "'
  if (needsQuoting(safe)) return `"${safe}"`
  if (syntax === 'inline' && /--|==|-\.|~~~/.test(safe)) {
    return `"${safe}"`
  }
  return safe
}

export interface EdgeKindSpec {
  kind: EdgeKind
  op: string
  inlineStart: string | null
  inlineEnd: string | null
  type: 'arrow_point' | 'arrow_open' | 'arrow_circle' | 'arrow_cross' | 'double_arrow_point'
  stroke: 'normal' | 'thick' | 'dotted' | 'invisible'
}

const EDGE_KIND_SPECS: Record<EdgeKind, EdgeKindSpec> = {
  arrow: {
    kind: 'arrow',
    op: '-->',
    inlineStart: '--',
    inlineEnd: '-->',
    type: 'arrow_point',
    stroke: 'normal'
  },
  open: {
    kind: 'open',
    op: '---',
    inlineStart: '--',
    inlineEnd: '---',
    type: 'arrow_open',
    stroke: 'normal'
  },
  'dotted-arrow': {
    kind: 'dotted-arrow',
    op: '-.->',
    inlineStart: '-.',
    inlineEnd: '.->',
    type: 'arrow_point',
    stroke: 'dotted'
  },
  dotted: {
    kind: 'dotted',
    op: '-.-',
    inlineStart: '-.',
    inlineEnd: '.-',
    type: 'arrow_open',
    stroke: 'dotted'
  },
  'thick-arrow': {
    kind: 'thick-arrow',
    op: '==>',
    inlineStart: '==',
    inlineEnd: '==>',
    type: 'arrow_point',
    stroke: 'thick'
  },
  thick: {
    kind: 'thick',
    op: '===',
    inlineStart: '==',
    inlineEnd: '===',
    type: 'arrow_open',
    stroke: 'thick'
  },
  circle: {
    kind: 'circle',
    op: '--o',
    inlineStart: '--',
    inlineEnd: '--o',
    type: 'arrow_circle',
    stroke: 'normal'
  },
  cross: {
    kind: 'cross',
    op: '--x',
    inlineStart: '--',
    inlineEnd: '--x',
    type: 'arrow_cross',
    stroke: 'normal'
  },
  bidirectional: {
    kind: 'bidirectional',
    op: '<-->',
    inlineStart: '<--',
    inlineEnd: '-->',
    type: 'double_arrow_point',
    stroke: 'normal'
  },
  invisible: {
    kind: 'invisible',
    op: '~~~',
    inlineStart: null,
    inlineEnd: null,
    type: 'arrow_open',
    stroke: 'invisible'
  }
}

export function getEdgeKindSpec(kind: EdgeKind): EdgeKindSpec {
  return EDGE_KIND_SPECS[kind]
}

export function connectorToStandaloneOp(connector: EdgeConnectorToken): string {
  const len = Math.max(1, connector.length)
  if (connector.stroke === 'invisible') {
    return '~'.repeat(len + 2)
  }
  if (connector.stroke === 'dotted') {
    const dots = '.'.repeat(len)
    switch (connector.arrowType) {
      case 'arrow_point':
        return `-${dots}->`
      case 'arrow_open':
        return `-${dots}-`
      case 'arrow_circle':
        return `-${dots}-o`
      case 'arrow_cross':
        return `-${dots}-x`
      case 'double_arrow_point':
        return `<-${dots}->`
      case 'double_arrow_circle':
        return `o-${dots}-o`
      case 'double_arrow_cross':
        return `x-${dots}-x`
    }
  }
  const ch = connector.stroke === 'thick' ? '=' : '-'
  const bar = ch.repeat(len + 1)
  switch (connector.arrowType) {
    case 'arrow_point':
      return `${bar}>`
    case 'arrow_open':
      return `${bar}${ch}`
    case 'arrow_circle':
      return `${bar}o`
    case 'arrow_cross':
      return `${bar}x`
    case 'double_arrow_point':
      return `<${bar}>`
    case 'double_arrow_circle':
      return `o${bar}o`
    case 'double_arrow_cross':
      return `x${bar}x`
  }
}

export function hasNodeDecoration(token: NodeToken): boolean {
  return (
    token.shape !== undefined ||
    token.label !== undefined ||
    token.className !== undefined ||
    token.metadata !== undefined
  )
}

export function sliceToken(text: string, token: NodeToken): string {
  return text.slice(token.range.start, token.range.end)
}

/**
 * Returns, for each statement index, the array of enclosing `subgraphStart` statement indices
 * from outermost to innermost.
 */
export function computeSubgraphScopes(statements: readonly Statement[]): number[][] {
  const scopes: number[][] = []
  const stack: number[] = []
  for (let i = 0; i < statements.length; i++) {
    const stmt = statements[i]
    if (stmt.kind === 'subgraphStart') {
      scopes.push([...stack])
      stack.push(i)
    } else if (stmt.kind === 'subgraphEnd') {
      if (stack.length > 0) stack.pop()
      scopes.push([...stack])
    } else {
      scopes.push([...stack])
    }
  }
  return scopes
}

export interface InsertionPoint {
  mode: 'after' | 'before'
  stmtIndex: number
  indent: string
}

export function findClassDefBlockStart(ctx: OpContext): number {
  return ctx.statements.findIndex((s) => s.kind === 'classDef')
}

/**
 * Insert a new statement after `stmtIndex`, preserving line endings and semicolon-separated neighbors.
 */
export function buildInsertAfterPatch(
  ctx: OpContext,
  stmtIndex: number,
  lineBody: string,
  indent?: string
): Patch {
  const stmt = ctx.statements[stmtIndex]
  const eol = detectLineEnding(ctx.text)
  const actualIndent = indent ?? detectIndent(ctx, stmtIndex)

  if (!stmt) {
    const prefix = ctx.text.length > 0 && !/\r?\n$/.test(ctx.text) ? eol : ''
    return {
      from: ctx.text.length,
      to: ctx.text.length,
      insert: `${prefix}${actualIndent}${lineBody}${eol}`
    }
  }

  if (/\r?\n$/.test(stmt.text)) {
    return {
      from: stmt.end,
      to: stmt.end,
      insert: `${actualIndent}${lineBody}${eol}`
    }
  }

  if (stmt.end === ctx.text.length) {
    return {
      from: stmt.end,
      to: stmt.end,
      insert: `${eol}${actualIndent}${lineBody}`
    }
  }

  return {
    from: stmt.end,
    to: stmt.end,
    insert: `${eol}${actualIndent}${lineBody}${eol}`
  }
}

/**
 * Insert a new statement before `stmtIndex`, preserving line endings and semicolon-separated neighbors.
 */
export function buildInsertBeforePatch(
  ctx: OpContext,
  stmtIndex: number,
  lineBody: string,
  indent?: string
): Patch {
  const stmt = ctx.statements[stmtIndex]
  const eol = detectLineEnding(ctx.text)
  const actualIndent = indent ?? detectIndent(ctx, stmtIndex)

  if (!stmt) {
    return buildInsertAfterPatch(ctx, ctx.statements.length - 1, lineBody, actualIndent)
  }

  const prev = stmtIndex > 0 ? ctx.statements[stmtIndex - 1] : undefined
  if (!prev || /\r?\n$/.test(prev.text)) {
    return {
      from: stmt.start,
      to: stmt.start,
      insert: `${actualIndent}${lineBody}${eol}`
    }
  }

  return {
    from: stmt.start,
    to: stmt.start,
    insert: `${eol}${actualIndent}${lineBody}${eol}`
  }
}

export function buildInsertAtPointPatch(
  ctx: OpContext,
  point: InsertionPoint,
  lineBody: string
): Patch {
  return point.mode === 'after'
    ? buildInsertAfterPatch(ctx, point.stmtIndex, lineBody, point.indent)
    : buildInsertBeforePatch(ctx, point.stmtIndex, lineBody, point.indent)
}

/**
 * Delete statement `stmtIndex` cleanly, keeping surrounding `;`-separated statements intact.
 */
export function buildDeleteStatementPatch(ctx: OpContext, stmtIndex: number): Patch {
  const stmt = ctx.statements[stmtIndex]
  const eol = detectLineEnding(ctx.text)
  const prev = stmtIndex > 0 ? ctx.statements[stmtIndex - 1] : undefined
  const endsWithNewline = /\r?\n$/.test(stmt.text)
  const prevEndsWithNewline = !prev || /\r?\n$/.test(prev.text)

  // If this statement started on the same line after `;` and ended the line with `\n`,
  // keep the `\n` so the following line doesn't collapse onto the preceding statement.
  if (!prevEndsWithNewline && endsWithNewline) {
    return { from: stmt.start, to: stmt.end, insert: eol }
  }

  // If this statement started the line with indent and was followed by `;` on the same line,
  // preserve its leading indent for the next statement on that line.
  if (prevEndsWithNewline && !endsWithNewline && stmt.end < ctx.text.length) {
    return { from: stmt.bodyStart, to: stmt.end, insert: '' }
  }

  return { from: stmt.start, to: stmt.end, insert: '' }
}

/**
 * Replace statement `stmtIndex`'s body with 1+ lines (using the statement's indentation and EOL).
 */
export function buildReplaceStatementLinesPatch(
  ctx: OpContext,
  stmtIndex: number,
  lines: readonly string[]
): Patch {
  const stmt = ctx.statements[stmtIndex]
  if (lines.length === 0) {
    return buildDeleteStatementPatch(ctx, stmtIndex)
  }
  const eol = detectLineEnding(ctx.text)
  const indent = getStatementIndent(ctx, stmtIndex)
  const joined = lines.join(`${eol}${indent}`)
  return { from: stmt.bodyStart, to: stmt.bodyEnd, insert: joined }
}

function subgraphContainsBoth(
  ctx: OpContext,
  subgraphStartIdx: number,
  from: string,
  to: string
): boolean {
  const sg = ctx.model.subgraphs.find((s) => s.startStmtIndex === subgraphStartIdx)
  if (!sg) return false
  const memberSet = new Set<string>(sg.memberIds)
  // Also consider nested subgraphs whose ids are in memberIds
  const expand = (id: string): boolean => {
    if (memberSet.has(id)) return true
    return false
  }
  if (expand(from) && expand(to)) return true

  // Check nested subgraph membership transitively
  const allMembers = new Set<string>(sg.memberIds)
  let changed = true
  while (changed) {
    changed = false
    for (const child of ctx.model.subgraphs) {
      if (allMembers.has(child.id)) {
        for (const m of child.memberIds) {
          if (!allMembers.has(m)) {
            allMembers.add(m)
            changed = true
          }
        }
      }
    }
  }
  return allMembers.has(from) && allMembers.has(to)
}

/**
 * Find the insertion point at the end of the edge region for connecting `from -> to`.
 * Avoids pulling nodes into an unrelated subgraph while keeping new edges after existing edges.
 */
export function findEdgeInsertionPoint(ctx: OpContext, from: string, to: string): InsertionPoint {
  const { statements } = ctx
  const scopes = computeSubgraphScopes(statements)

  let lastEdgeIdx = -1
  for (let i = statements.length - 1; i >= 0; i--) {
    if (statements[i].kind === 'edgeChain') {
      lastEdgeIdx = i
      break
    }
  }

  if (lastEdgeIdx !== -1) {
    const scope = scopes[lastEdgeIdx]
    if (scope.length === 0) {
      return {
        mode: 'after',
        stmtIndex: lastEdgeIdx,
        indent: getStatementIndent(ctx, lastEdgeIdx)
      }
    }
    // Find deepest enclosing subgraph containing both `from` and `to`
    let exitSubgraphStart: number | undefined
    for (let k = scope.length - 1; k >= 0; k--) {
      if (subgraphContainsBoth(ctx, scope[k], from, to)) {
        break
      }
      exitSubgraphStart = scope[k]
    }
    if (exitSubgraphStart === undefined) {
      return {
        mode: 'after',
        stmtIndex: lastEdgeIdx,
        indent: getStatementIndent(ctx, lastEdgeIdx)
      }
    }
    const sg = ctx.model.subgraphs.find((s) => s.startStmtIndex === exitSubgraphStart)
    if (sg?.endStmtIndex !== undefined) {
      return {
        mode: 'after',
        stmtIndex: sg.endStmtIndex,
        indent: getStatementIndent(ctx, sg.endStmtIndex)
      }
    }
    return {
      mode: 'after',
      stmtIndex: lastEdgeIdx,
      indent: getStatementIndent(ctx, lastEdgeIdx)
    }
  }

  // No edges yet: insert after last top-level nodeDecl or subgraphEnd before metadata block,
  // or before first metadata statement, or after header.
  const firstMetaIdx = statements.findIndex(
    (s) =>
      s.kind === 'classDef' ||
      s.kind === 'class' ||
      s.kind === 'style' ||
      s.kind === 'linkStyle' ||
      s.kind === 'click'
  )

  const searchLimit = firstMetaIdx !== -1 ? firstMetaIdx : statements.length
  for (let i = searchLimit - 1; i >= 0; i--) {
    const s = statements[i]
    if (s.kind === 'nodeDecl' || s.kind === 'subgraphEnd') {
      if (scopes[i].length === 0) {
        return { mode: 'after', stmtIndex: i, indent: getStatementIndent(ctx, i) }
      }
    }
  }

  if (firstMetaIdx !== -1) {
    return {
      mode: 'before',
      stmtIndex: firstMetaIdx,
      indent: detectIndent(ctx, firstMetaIdx)
    }
  }

  const headerIdx = ctx.model.headerStmtIndex
  if (headerIdx !== undefined) {
    return {
      mode: 'after',
      stmtIndex: headerIdx,
      indent: detectIndent(ctx, headerIdx)
    }
  }

  return {
    mode: 'after',
    stmtIndex: statements.length - 1,
    indent: detectIndent(ctx)
  }
}

/**
 * Reindex all indexed `linkStyle` statements according to `oldToNew` edge index mapping.
 * `default` statements are untouched; statements whose indices all become `null` are deleted.
 */
export function reindexLinkStyles(
  ctx: OpContext,
  oldToNew: ReadonlyMap<number, number | null>
): {
  patches: Patch[]
  linkStyleMapping: NonNullable<OpExpectation['linkStyleMapping']>
} {
  const patches: Patch[] = []

  for (const ls of ctx.model.linkStyles) {
    if (ls.isDefault) continue

    const nextIndices: number[] = []
    let changed = false
    for (const oldIdx of ls.indices) {
      const mapped = oldToNew.has(oldIdx) ? oldToNew.get(oldIdx)! : oldIdx
      if (mapped === null) {
        changed = true
      } else {
        if (mapped !== oldIdx) changed = true
        if (!nextIndices.includes(mapped)) {
          nextIndices.push(mapped)
        }
      }
    }

    if (!changed && nextIndices.length === ls.indices.length) {
      continue
    }

    if (nextIndices.length === 0) {
      patches.push(buildDeleteStatementPatch(ctx, ls.stmtIndex))
    } else {
      patches.push({
        from: ls.targetRange.start,
        to: ls.targetRange.end,
        insert: nextIndices.join(',')
      })
    }
  }

  const indexMap: Record<number, number | null> = {}
  for (let i = 0; i < ctx.model.edges.length; i++) {
    indexMap[i] = oldToNew.has(i) ? oldToNew.get(i)! : i
  }

  return {
    patches,
    linkStyleMapping: { indexMap }
  }
}

/**
 * Check whether node `nodeId` appears in any surviving statement other than `excludeStmtIndex`
 * within the same subgraph scope (or globally if at depth 0).
 */
export function nodeSurvivesElsewhere(
  ctx: OpContext,
  nodeId: string,
  excludeStmtIndex: number,
  excludedIds: ReadonlySet<string> = new Set()
): boolean {
  if (excludedIds.has(nodeId)) return false
  const scopes = computeSubgraphScopes(ctx.statements)
  const targetScope = scopes[excludeStmtIndex] ?? []
  const targetInnerSg = targetScope.length > 0 ? targetScope[targetScope.length - 1] : undefined

  for (let i = 0; i < ctx.statements.length; i++) {
    if (i === excludeStmtIndex) continue
    const stmt = ctx.statements[i]

    // If the excluded statement is inside a subgraph, we require another reference inside
    // that same subgraph (or a nested subgraph inside it) so we don't accidentally eject
    // the node from its subgraph.
    if (targetInnerSg !== undefined) {
      const stmtScope = scopes[i]
      if (!stmtScope.includes(targetInnerSg)) continue
    }

    if (stmt.kind === 'nodeDecl') {
      if (stmt.nodes.some((t) => t.id === nodeId)) return true
    } else if (stmt.kind === 'edgeChain') {
      for (const group of stmt.groups) {
        if (group.some((t) => t.id === nodeId)) return true
      }
    } else if (stmt.kind === 'style' && targetInnerSg === undefined) {
      if (stmt.targetId === nodeId) return true
    }
  }
  return false
}

/**
 * Slice a segment's connector + label text (`fromRange.end .. toRange.start`),
 * optionally stripping its `edgeId@` prefix.
 */
export function sliceSegmentConnector(text: string, seg: EdgeSegment, keepEdgeId: boolean): string {
  const start = seg.fromRange.end
  const end = seg.toRange.start
  if (keepEdgeId || !seg.connector.edgeIdPrefixRange) {
    return text.slice(start, end)
  }
  const p = seg.connector.edgeIdPrefixRange
  return text.slice(start, p.start) + text.slice(p.end, end)
}

function renderChainSliceWithBareSet(
  text: string,
  startOffset: number,
  endOffset: number,
  tokensToBare: ReadonlySet<NodeToken>
): string {
  if (tokensToBare.size === 0) return text.slice(startOffset, endOffset)
  const sorted = [...tokensToBare]
    .filter((t) => t.range.start >= startOffset && t.range.end <= endOffset)
    .sort((a, b) => a.range.start - b.range.start)
  if (sorted.length === 0) return text.slice(startOffset, endOffset)

  let out = ''
  let cursor = startOffset
  for (const t of sorted) {
    out += text.slice(cursor, t.range.start) + t.id
    cursor = t.range.end
  }
  return out + text.slice(cursor, endOffset)
}

/**
 * Rewrite one `edgeChain` statement into equivalent statement bodies without the removed edge
 * at `segmentIndex` (or specific `(fromIndex, toIndex)` pair inside `&` groups),
 * while keeping decorated node declarations and any nodes that would otherwise vanish.
 */
export function splitChainAt(
  ctx: OpContext,
  stmt: EdgeChainStatement,
  stmtIndex: number,
  segmentIndex: number,
  pair?: { fromIndex: number; toIndex: number }
): string[] {
  const { text } = ctx
  const K = stmt.segments.length
  const seg = stmt.segments[segmentIndex]
  if (!seg) return []

  const M = seg.fromGroup.length
  const N = seg.toGroup.length
  const isWholeSegment =
    pair === undefined || (M === 1 && N === 1 && pair.fromIndex === 0 && pair.toIndex === 0)

  const lines: string[] = []
  const emittedTokens = new Set<NodeToken>()

  const prefixText =
    segmentIndex > 0
      ? text.slice(stmt.groups[0][0].range.start, stmt.groupRanges[segmentIndex].end)
      : undefined
  if (prefixText !== undefined) {
    for (let g = 0; g <= segmentIndex; g++) {
      for (const t of stmt.groups[g]) emittedTokens.add(t)
    }
  }

  const suffixTokensSet = new Set<NodeToken>()
  const suffixNodeIds = new Set<string>()
  if (segmentIndex + 1 < K) {
    for (let g = segmentIndex + 1; g <= K; g++) {
      for (const t of stmt.groups[g]) {
        suffixTokensSet.add(t)
        suffixNodeIds.add(t.id)
      }
    }
  }

  const prefixNodeIds = new Set<string>()
  if (segmentIndex > 0) {
    for (let g = 0; g <= segmentIndex; g++) {
      for (const t of stmt.groups[g]) prefixNodeIds.add(t.id)
    }
  }

  if (isWholeSegment) {
    // Emit isolated fromGroup declarations if no prefix exists
    if (segmentIndex === 0) {
      for (const t of seg.fromGroup) {
        if (
          hasNodeDecoration(t) ||
          (!suffixNodeIds.has(t.id) && !nodeSurvivesElsewhere(ctx, t.id, stmtIndex))
        ) {
          lines.push(sliceToken(text, t))
        }
      }
    }

    if (prefixText !== undefined) lines.push(prefixText)

    if (segmentIndex + 1 < K) {
      lines.push(text.slice(stmt.groupRanges[segmentIndex + 1].start, stmt.groupRanges[K].end))
    }

    // Emit isolated toGroup declarations if no suffix exists
    if (segmentIndex === K - 1) {
      for (const t of seg.toGroup) {
        if (
          hasNodeDecoration(t) ||
          (!prefixNodeIds.has(t.id) && !nodeSurvivesElsewhere(ctx, t.id, stmtIndex))
        ) {
          lines.push(sliceToken(text, t))
        }
      }
    }

    return lines
  }

  // Partial removal inside `&` group
  const { fromIndex, toIndex } = pair!

  if (prefixText !== undefined) {
    lines.push(prefixText)
  } else if (N === 1 && toIndex === 0) {
    // fromGroup[fromIndex] loses its only edge in this segment
    const droppedFrom = seg.fromGroup[fromIndex]
    if (
      hasNodeDecoration(droppedFrom) ||
      (!suffixNodeIds.has(droppedFrom.id) && !nodeSurvivesElsewhere(ctx, droppedFrom.id, stmtIndex))
    ) {
      lines.push(sliceToken(text, droppedFrom))
    }
  }

  const formatToken = (t: NodeToken): string => {
    if (emittedTokens.has(t)) return t.id
    emittedTokens.add(t)
    return sliceToken(text, t)
  }

  for (let f = 0; f < M; f++) {
    const survivingTo: number[] = []
    for (let t = 0; t < N; t++) {
      if (f === fromIndex && t === toIndex) continue
      survivingTo.push(t)
    }
    if (survivingTo.length === 0) continue

    const fromStr = formatToken(seg.fromGroup[f])
    const keepEdgeId = f === M - 1 && survivingTo[0] === 0
    const connSlice = sliceSegmentConnector(text, seg, keepEdgeId)
    const toStr = survivingTo.map((t) => formatToken(seg.toGroup[t])).join(' & ')
    lines.push(`${fromStr}${connSlice}${toStr}`)
  }

  if (segmentIndex + 1 < K) {
    const bareInSuffix = new Set<NodeToken>()
    for (const t of seg.toGroup) {
      if (emittedTokens.has(t) && hasNodeDecoration(t)) {
        bareInSuffix.add(t)
      }
    }
    lines.push(
      renderChainSliceWithBareSet(
        text,
        stmt.groupRanges[segmentIndex + 1].start,
        stmt.groupRanges[K].end,
        bareInSuffix
      )
    )
  } else if (M === 1 && fromIndex === 0) {
    const droppedTo = seg.toGroup[toIndex]
    if (
      hasNodeDecoration(droppedTo) ||
      (!prefixNodeIds.has(droppedTo.id) && !nodeSurvivesElsewhere(ctx, droppedTo.id, stmtIndex))
    ) {
      lines.push(sliceToken(text, droppedTo))
    }
  }

  return lines
}

/**
 * Rewrite one segment of an `edgeChain` statement when modifying a single `(fromIndex, toIndex)` pair
 * inside an `&` group, preserving exact edge order and decorations.
 */
export function splitSegmentForPairUpdate(
  ctx: OpContext,
  stmt: EdgeChainStatement,
  segmentIndex: number,
  fromIndex: number,
  toIndex: number,
  buildUpdatedConnectorAndLabel: (seg: EdgeSegment) => string
): string[] {
  const { text } = ctx
  const K = stmt.segments.length
  const seg = stmt.segments[segmentIndex]
  const M = seg.fromGroup.length
  const N = seg.toGroup.length

  const lines: string[] = []
  const emittedTokens = new Set<NodeToken>()

  if (segmentIndex > 0) {
    lines.push(text.slice(stmt.groups[0][0].range.start, stmt.groupRanges[segmentIndex].end))
    for (let g = 0; g <= segmentIndex; g++) {
      for (const t of stmt.groups[g]) emittedTokens.add(t)
    }
  }

  const formatToken = (t: NodeToken): string => {
    if (emittedTokens.has(t)) return t.id
    emittedTokens.add(t)
    return sliceToken(text, t)
  }

  const updatedConn = buildUpdatedConnectorAndLabel(seg)

  for (let f = 0; f < M; f++) {
    if (f !== fromIndex) {
      const fromStr = formatToken(seg.fromGroup[f])
      const keepEdgeId = f === M - 1
      const connSlice = sliceSegmentConnector(text, seg, keepEdgeId)
      const toStr = seg.toGroup.map((t) => formatToken(t)).join(' & ')
      lines.push(`${fromStr}${connSlice}${toStr}`)
      continue
    }

    // Split row `f === fromIndex` cleanly in exact `toGroup` order:
    // [0..toIndex-1], [toIndex] (updated), [toIndex+1..N-1]
    if (toIndex > 0) {
      const beforeIndices = Array.from({ length: toIndex }, (_, idx) => idx)
      const fromStr = formatToken(seg.fromGroup[f])
      const keepEdgeId = f === M - 1
      const connSlice = sliceSegmentConnector(text, seg, keepEdgeId)
      const toStr = beforeIndices.map((t) => formatToken(seg.toGroup[t])).join(' & ')
      lines.push(`${fromStr}${connSlice}${toStr}`)
    }

    {
      const fromStr = formatToken(seg.fromGroup[f])
      const keepEdgeId = f === M - 1 && toIndex === 0
      const edgeIdPrefix =
        keepEdgeId && seg.connector.edgeIdPrefixRange
          ? text.slice(seg.connector.edgeIdPrefixRange.start, seg.connector.edgeIdPrefixRange.end)
          : ''
      const toStr = formatToken(seg.toGroup[toIndex])
      lines.push(`${fromStr} ${edgeIdPrefix}${updatedConn} ${toStr}`)
    }

    if (toIndex + 1 < N) {
      const afterIndices = Array.from({ length: N - toIndex - 1 }, (_, idx) => toIndex + 1 + idx)
      const fromStr = formatToken(seg.fromGroup[f])
      const connSlice = sliceSegmentConnector(text, seg, false)
      const toStr = afterIndices.map((t) => formatToken(seg.toGroup[t])).join(' & ')
      lines.push(`${fromStr}${connSlice}${toStr}`)
    }
  }

  if (segmentIndex + 1 < K) {
    const bareInSuffix = new Set<NodeToken>()
    for (const t of seg.toGroup) {
      if (emittedTokens.has(t) && hasNodeDecoration(t)) {
        bareInSuffix.add(t)
      }
    }
    lines.push(
      renderChainSliceWithBareSet(
        text,
        stmt.groupRanges[segmentIndex + 1].start,
        stmt.groupRanges[K].end,
        bareInSuffix
      )
    )
  }

  return lines
}

/**
 * Rewrite an `edgeChain` statement removing all references to `removedIds`,
 * splitting chains where middle groups disappear and keeping surviving decorated/isolated nodes.
 */
export function removeNodesFromEdgeChain(
  ctx: OpContext,
  stmt: EdgeChainStatement,
  stmtIndex: number,
  removedIds: ReadonlySet<string>,
  isSurvivingElsewhere?: (nodeId: string, stmtIndex: number) => boolean,
  markEmitted?: (nodeId: string, stmtIndex: number) => void
): string[] {
  const { text } = ctx
  const K = stmt.segments.length
  const survivingGroups = stmt.groups.map((g) => g.filter((t) => !removedIds.has(t.id)))

  const lines: string[] = []
  const coveredInRun = new Set<number>()

  // Identify maximal contiguous segment runs where all groups in [runStart .. runEnd + 1] are non-empty
  const runs: Array<{ startSeg: number; endSeg: number }> = []
  let s = 0
  while (s < K) {
    if (survivingGroups[s].length > 0 && survivingGroups[s + 1].length > 0) {
      const startSeg = s
      while (s < K && survivingGroups[s].length > 0 && survivingGroups[s + 1].length > 0) {
        s++
      }
      const endSeg = s - 1
      runs.push({ startSeg, endSeg })
      for (let g = startSeg; g <= endSeg + 1; g++) {
        coveredInRun.add(g)
      }
    } else {
      s++
    }
  }

  const runNodeIds = new Set<string>()
  for (const r of runs) {
    for (let g = r.startSeg; g <= r.endSeg + 1; g++) {
      for (const t of survivingGroups[g]) {
        runNodeIds.add(t.id)
      }
    }
  }

  const formatGroup = (g: number): string => {
    const orig = stmt.groups[g]
    const surv = survivingGroups[g]
    if (surv.length === orig.length) {
      return text.slice(stmt.groupRanges[g].start, stmt.groupRanges[g].end)
    }
    return surv.map((t) => sliceToken(text, t)).join(' & ')
  }

  const emitIsolatedGroup = (g: number): void => {
    for (const t of survivingGroups[g]) {
      const elsewhere = isSurvivingElsewhere
        ? isSurvivingElsewhere(t.id, stmtIndex)
        : nodeSurvivesElsewhere(ctx, t.id, stmtIndex, removedIds)
      if (hasNodeDecoration(t) || (!runNodeIds.has(t.id) && !elsewhere)) {
        lines.push(sliceToken(text, t))
        markEmitted?.(t.id, stmtIndex)
      }
    }
  }

  let runIdx = 0
  let g = 0
  while (g <= K) {
    if (runIdx < runs.length && g === runs[runIdx].startSeg) {
      const r = runs[runIdx]
      let chainStr = formatGroup(r.startSeg)
      for (let segIdx = r.startSeg; segIdx <= r.endSeg; segIdx++) {
        const seg = stmt.segments[segIdx]
        const lastOrigFrom = seg.fromGroup[seg.fromGroup.length - 1]
        const firstOrigTo = seg.toGroup[0]
        const keepEdgeId = !removedIds.has(lastOrigFrom.id) && !removedIds.has(firstOrigTo.id)
        const connSlice = sliceSegmentConnector(text, seg, keepEdgeId)
        chainStr += connSlice + formatGroup(segIdx + 1)
      }
      lines.push(chainStr)
      g = r.endSeg + 2
      runIdx++
    } else {
      if (!coveredInRun.has(g)) {
        emitIsolatedGroup(g)
      }
      g++
    }
  }

  return lines
}
