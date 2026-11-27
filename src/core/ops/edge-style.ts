import type {
  EdgeArrowType,
  EdgeChainStatement,
  EdgeConnectorToken,
  EdgeModel,
  EdgeStroke,
  FlowModel
} from '../flow'
import type { Patch } from '../patch'
import {
  buildDeleteStatementPatch,
  buildInsertAfterPatch,
  buildReplaceStatementLinesPatch,
  connectorToStandaloneOp,
  formatEdgeLabel,
  isReservedKeyword,
  splitSegmentForPairUpdate
} from './shared'
import type { OpContext, OpResult } from './types'

export const EDGE_CURVES = [
  'basis',
  'linear',
  'step',
  'stepBefore',
  'stepAfter',
  'cardinal',
  'catmullRom',
  'monotoneX',
  'monotoneY',
  'natural',
  'bumpX',
  'bumpY'
] as const

export type EdgeCurve = (typeof EDGE_CURVES)[number]
export type EdgeHead = 'none' | 'arrow' | 'circle' | 'cross'
export type EdgeLine = 'normal' | 'thick' | 'dotted' | 'invisible'

export interface EdgeAppearance {
  head: EdgeHead
  both: boolean
  line: EdgeLine
  edgeId?: string
  animate?: boolean
  animation?: 'fast' | 'slow'
  curve?: EdgeCurve
}

const EDGE_CURVE_SET: ReadonlySet<string> = new Set(EDGE_CURVES)
const VALID_HEADS: ReadonlySet<string> = new Set(['none', 'arrow', 'circle', 'cross'])
const VALID_LINES: ReadonlySet<string> = new Set(['normal', 'thick', 'dotted', 'invisible'])

function arrowTypeToHeadAndBoth(arrowType: EdgeArrowType): { head: EdgeHead; both: boolean } {
  switch (arrowType) {
    case 'arrow_open':
      return { head: 'none', both: false }
    case 'arrow_point':
      return { head: 'arrow', both: false }
    case 'arrow_circle':
      return { head: 'circle', both: false }
    case 'arrow_cross':
      return { head: 'cross', both: false }
    case 'double_arrow_point':
      return { head: 'arrow', both: true }
    case 'double_arrow_circle':
      return { head: 'circle', both: true }
    case 'double_arrow_cross':
      return { head: 'cross', both: true }
  }
}

function headAndBothToArrowType(head: EdgeHead, both: boolean): EdgeArrowType {
  switch (head) {
    case 'none':
      return 'arrow_open'
    case 'arrow':
      return both ? 'double_arrow_point' : 'arrow_point'
    case 'circle':
      return both ? 'double_arrow_circle' : 'arrow_circle'
    case 'cross':
      return both ? 'double_arrow_cross' : 'arrow_cross'
  }
}

function getInlineDelimiters(
  arrowType: EdgeArrowType,
  stroke: EdgeStroke
): { inlineStart: string; inlineEnd: string } | null {
  if (stroke === 'invisible') return null
  const fam = stroke === 'thick' ? '=' : stroke === 'dotted' ? '.' : '-'
  const startBase = stroke === 'dotted' ? '-.' : fam.repeat(2)
  const endBase = stroke === 'dotted' ? '.-' : fam.repeat(2)

  switch (arrowType) {
    case 'arrow_open':
      return {
        inlineStart: startBase,
        inlineEnd: stroke === 'dotted' ? '.-' : fam.repeat(3)
      }
    case 'arrow_point':
      return { inlineStart: startBase, inlineEnd: `${endBase}>` }
    case 'arrow_circle':
      return { inlineStart: startBase, inlineEnd: `${endBase}o` }
    case 'arrow_cross':
      return { inlineStart: startBase, inlineEnd: `${endBase}x` }
    case 'double_arrow_point':
      return { inlineStart: `<${startBase}`, inlineEnd: `${endBase}>` }
    case 'double_arrow_circle':
      return { inlineStart: `o${startBase}`, inlineEnd: `${endBase}o` }
    case 'double_arrow_cross':
      return { inlineStart: `x${startBase}`, inlineEnd: `${endBase}x` }
  }
}

function findEdgePairInSegment(
  ctx: OpContext,
  edge: EdgeModel
): { fromIndex: number; toIndex: number } {
  const stmt = ctx.statements[edge.stmtIndex] as EdgeChainStatement
  const seg = stmt.segments[edge.segmentIndex]
  const firstEdgeIdx = ctx.model.edges.findIndex(
    (e) => e.stmtIndex === edge.stmtIndex && e.segmentIndex === edge.segmentIndex
  )
  const offset = edge.index - firstEdgeIdx
  const toLen = seg.toGroup.length
  return { fromIndex: Math.floor(offset / toLen), toIndex: offset % toLen }
}

function nextEdgeId(ctx: OpContext): string {
  const used = new Set<string>()
  for (const id of ctx.model.nodes.keys()) used.add(id)
  for (const sg of ctx.model.subgraphs) used.add(sg.id)
  for (const e of ctx.model.edges) {
    if (e.id) used.add(e.id)
  }
  for (const cd of ctx.model.classDefs.keys()) used.add(cd)

  let n = 1
  while (true) {
    const candidate = `e${n}`
    if (!used.has(candidate) && !isReservedKeyword(candidate)) {
      return candidate
    }
    n++
  }
}

function rewriteEdgeConnector(
  ctx: OpContext,
  edge: EdgeModel,
  arrowType: EdgeArrowType,
  stroke: EdgeStroke
): OpResult {
  const stmt = ctx.statements[edge.stmtIndex]
  if (!stmt || stmt.kind !== 'edgeChain') {
    return { ok: false, reason: `Statement ${edge.stmtIndex} is not an edgeChain` }
  }

  const seg = stmt.segments[edge.segmentIndex]
  const syntheticConnector: EdgeConnectorToken = {
    ...seg.connector,
    arrowType,
    stroke,
    length: Math.max(1, seg.connector.length)
  }
  const op = connectorToStandaloneOp(syntheticConnector)
  const inline = getInlineDelimiters(arrowType, stroke)
  const patches: Patch[] = []

  if (seg.fromGroup.length === 1 && seg.toGroup.length === 1) {
    if (seg.labelSyntax !== 'inline') {
      const currentOp = ctx.text.slice(seg.connector.range.start, seg.connector.range.end)
      if (currentOp !== op) {
        const needsLeadingSpace =
          (op[0] === 'o' || op[0] === 'x') &&
          seg.connector.range.start > 0 &&
          !/\s/.test(ctx.text[seg.connector.range.start - 1])
        patches.push({
          from: seg.connector.range.start,
          to: seg.connector.range.end,
          insert: `${needsLeadingSpace ? ' ' : ''}${op}`
        })
      }
    } else if (inline === null) {
      const formattedLabel = formatEdgeLabel(seg.label ?? '', 'pipe')
      patches.push({
        from: seg.connector.startOpRange.start,
        to: seg.connector.endOpRange.end,
        insert: `${op}|${formattedLabel}|`
      })
    } else {
      const curStart = ctx.text.slice(
        seg.connector.startOpRange.start,
        seg.connector.startOpRange.end
      )
      if (curStart !== inline.inlineStart) {
        const needsLeadingSpace =
          (inline.inlineStart[0] === 'o' || inline.inlineStart[0] === 'x') &&
          seg.connector.startOpRange.start > 0 &&
          !/\s/.test(ctx.text[seg.connector.startOpRange.start - 1])
        patches.push({
          from: seg.connector.startOpRange.start,
          to: seg.connector.startOpRange.end,
          insert: `${needsLeadingSpace ? ' ' : ''}${inline.inlineStart}`
        })
      }
      if (seg.label !== undefined && seg.labelTokenRange) {
        const rawTok = ctx.text.slice(seg.labelTokenRange.start, seg.labelTokenRange.end)
        if (!rawTok.startsWith('"') && /--|==|-\.|~~~/.test(rawTok)) {
          patches.push({
            from: seg.labelTokenRange.start,
            to: seg.labelTokenRange.end,
            insert: formatEdgeLabel(seg.label, 'inline')
          })
        }
      }
      const curEnd = ctx.text.slice(seg.connector.endOpRange.start, seg.connector.endOpRange.end)
      if (curEnd !== inline.inlineEnd) {
        patches.push({
          from: seg.connector.endOpRange.start,
          to: seg.connector.endOpRange.end,
          insert: inline.inlineEnd
        })
      }
    }
  } else {
    const { fromIndex, toIndex } = findEdgePairInSegment(ctx, edge)
    const lines = splitSegmentForPairUpdate(
      ctx,
      stmt,
      edge.segmentIndex,
      fromIndex,
      toIndex,
      (s) => {
        if (s.label === undefined) return op
        if (s.labelSyntax === 'inline' && inline) {
          return `${inline.inlineStart} ${formatEdgeLabel(s.label, 'inline')} ${inline.inlineEnd}`
        }
        return `${op}|${formatEdgeLabel(s.label, 'pipe')}|`
      }
    )
    patches.push(buildReplaceStatementLinesPatch(ctx, edge.stmtIndex, lines))
  }

  patches.sort((a, b) => a.from - b.from || a.to - b.to)
  return {
    ok: true,
    patches,
    expectation: {
      updatedEdges: [
        {
          index: edge.index,
          from: edge.from,
          to: edge.to,
          type: arrowType,
          stroke
        }
      ]
    },
    selection: { edges: [edge.index] }
  }
}

/**
 * Pure read helper for UI: returns the current head, bidirectional flag, line style,
 * edge id, and metadata attributes of edge `index`.
 */
export function getEdgeAppearance(model: FlowModel, index: number): EdgeAppearance {
  const edge = Number.isInteger(index) ? model.edges[index] : undefined
  if (!edge) {
    return { head: 'arrow', both: false, line: 'normal' }
  }
  const { head, both } = arrowTypeToHeadAndBoth(edge.connector.arrowType)
  const appearance: EdgeAppearance = {
    head,
    both,
    line: edge.connector.stroke
  }
  if (edge.id !== undefined) appearance.edgeId = edge.id
  if (edge.animate !== undefined) appearance.animate = edge.animate
  if (edge.animation !== undefined) appearance.animation = edge.animation
  if (edge.curve !== undefined && EDGE_CURVE_SET.has(edge.curve)) {
    appearance.curve = edge.curve as EdgeCurve
  }
  return appearance
}

/**
 * Change the arrowhead (`head` + `both`) of an edge while preserving its line style.
 */
export function setEdgeArrow(
  ctx: OpContext,
  args: { index: number; head: EdgeHead; both: boolean }
): OpResult {
  if (!Number.isInteger(args.index) || args.index < 0 || args.index >= ctx.model.edges.length) {
    return { ok: false, reason: `Edge index ${args.index} out of bounds` }
  }
  if (!VALID_HEADS.has(args.head)) {
    return { ok: false, reason: `Unknown arrowhead "${args.head}"` }
  }

  const edge = ctx.model.edges[args.index]
  const line = edge.connector.stroke
  if (line === 'invisible' && args.head !== 'none') {
    return {
      ok: false,
      reason: 'Invisible edges (~~~) do not support arrowheads in Mermaid syntax'
    }
  }

  const arrowType = headAndBothToArrowType(args.head, args.both)
  return rewriteEdgeConnector(ctx, edge, arrowType, line)
}

/**
 * Change the line style (`normal` | `thick` | `dotted` | `invisible`) of an edge
 * while preserving its arrowheads where Mermaid syntax allows.
 */
export function setEdgeLine(ctx: OpContext, args: { index: number; line: EdgeLine }): OpResult {
  if (!Number.isInteger(args.index) || args.index < 0 || args.index >= ctx.model.edges.length) {
    return { ok: false, reason: `Edge index ${args.index} out of bounds` }
  }
  if (!VALID_LINES.has(args.line)) {
    return { ok: false, reason: `Unknown line style "${args.line}"` }
  }

  const edge = ctx.model.edges[args.index]
  const arrowType = edge.connector.arrowType
  if (args.line === 'invisible' && arrowType !== 'arrow_open') {
    return {
      ok: false,
      reason: 'Invisible line style (~~~) cannot have arrowheads; set arrowhead to none first'
    }
  }

  return rewriteEdgeConnector(ctx, edge, arrowType, args.line)
}

function formatEdgeMetaBlock(entries: Record<string, string>): string {
  const parts: string[] = []
  for (const [k, v] of Object.entries(entries)) {
    parts.push(`${k}: ${v}`)
  }
  return `@{ ${parts.join(', ')} }`
}

/**
 * Set or clear Mermaid v11+ edge metadata (`animate`, `animation`, `curve`).
 * Assigns a unique edge id (`e1`, `e2`, ...) before the connector if absent,
 * and upserts or removes the `id@{ ... }` metadata statement right after the edge.
 */
export function setEdgeMeta(
  ctx: OpContext,
  args: {
    index: number
    animate?: boolean | null
    animation?: 'fast' | 'slow' | null
    curve?: EdgeCurve | null
  }
): OpResult {
  if (!Number.isInteger(args.index) || args.index < 0 || args.index >= ctx.model.edges.length) {
    return { ok: false, reason: `Edge index ${args.index} out of bounds` }
  }
  if (args.animate !== undefined && args.animate !== null && typeof args.animate !== 'boolean') {
    return { ok: false, reason: `Invalid animate value` }
  }
  if (
    args.animation !== undefined &&
    args.animation !== null &&
    args.animation !== 'fast' &&
    args.animation !== 'slow'
  ) {
    return { ok: false, reason: `Invalid animation "${args.animation}"` }
  }
  if (args.curve !== undefined && args.curve !== null && !EDGE_CURVE_SET.has(args.curve)) {
    return { ok: false, reason: `Unsupported curve "${args.curve}"` }
  }

  const edge = ctx.model.edges[args.index]
  const stmt = ctx.statements[edge.stmtIndex]
  if (!stmt || stmt.kind !== 'edgeChain') {
    return { ok: false, reason: `Statement ${edge.stmtIndex} is not an edgeChain` }
  }

  const seg = stmt.segments[edge.segmentIndex]
  const targetId = edge.id ?? nextEdgeId(ctx)

  // Build updated metadata entries
  const nextEntries: Record<string, string> = { ...(edge.metaEntries ?? {}) }
  if (args.animate === null) delete nextEntries.animate
  else if (args.animate !== undefined) nextEntries.animate = String(args.animate)

  if (args.animation === null) delete nextEntries.animation
  else if (args.animation !== undefined) nextEntries.animation = args.animation

  if (args.curve === null) delete nextEntries.curve
  else if (args.curve !== undefined) nextEntries.curve = args.curve

  const hasEntries = Object.keys(nextEntries).length > 0
  const patches: Patch[] = []

  if (edge.id === undefined) {
    if (!hasEntries && edge.metaStmtIndex === undefined) {
      // Clearing keys when no id and no metadata exist is a clean no-op
      return {
        ok: true,
        patches: [],
        expectation: {
          updatedEdges: [{ index: edge.index, from: edge.from, to: edge.to }]
        },
        selection: { edges: [edge.index] }
      }
    }

    const isGroup = seg.fromGroup.length > 1 || seg.toGroup.length > 1
    const { fromIndex, toIndex } = isGroup
      ? findEdgePairInSegment(ctx, edge)
      : { fromIndex: 0, toIndex: 0 }
    const isLastStartFirstEnd = fromIndex === seg.fromGroup.length - 1 && toIndex === 0

    if (!isGroup || isLastStartFirstEnd) {
      const insertPos = seg.connector.startOpRange.start
      const needsLeadingSpace = insertPos > 0 && !/\s/.test(ctx.text[insertPos - 1])
      patches.push({
        from: insertPos,
        to: insertPos,
        insert: `${needsLeadingSpace ? ' ' : ''}${targetId}@`
      })
      if (hasEntries) {
        const metaLine = `${targetId}${formatEdgeMetaBlock(nextEntries)}`
        patches.push(buildInsertAfterPatch(ctx, edge.stmtIndex, metaLine))
      }
    } else {
      const lines = splitSegmentForPairUpdate(
        ctx,
        stmt,
        edge.segmentIndex,
        fromIndex,
        toIndex,
        (s) => {
          const connText = ctx.text.slice(
            s.connector.startOpRange.start,
            s.labelTokenRange ? s.labelTokenRange.end : s.connector.endOpRange.end
          )
          return `${targetId}@${connText}`
        }
      )
      if (hasEntries) {
        lines.push(`${targetId}${formatEdgeMetaBlock(nextEntries)}`)
      }
      patches.push(buildReplaceStatementLinesPatch(ctx, edge.stmtIndex, lines))
    }
  } else {
    // Edge already has an id
    if (edge.metaStmtIndex !== undefined && edge.metaRange) {
      if (!hasEntries) {
        patches.push(buildDeleteStatementPatch(ctx, edge.metaStmtIndex))
      } else {
        patches.push({
          from: edge.metaRange.start,
          to: edge.metaRange.end,
          insert: formatEdgeMetaBlock(nextEntries)
        })
      }
    } else if (hasEntries) {
      const metaLine = `${targetId}${formatEdgeMetaBlock(nextEntries)}`
      patches.push(buildInsertAfterPatch(ctx, edge.stmtIndex, metaLine))
    }
  }

  patches.sort((a, b) => a.from - b.from || a.to - b.to)

  return {
    ok: true,
    patches,
    expectation: {
      updatedEdges: [
        {
          index: edge.index,
          from: edge.from,
          to: edge.to,
          ...(edge.id !== undefined || hasEntries ? { id: targetId } : {}),
          ...(args.animate !== undefined ? { animate: args.animate } : {}),
          ...(args.animation !== undefined ? { animation: args.animation } : {}),
          ...(args.curve !== undefined ? { interpolate: args.curve } : {})
        }
      ]
    },
    selection: { edges: [edge.index] }
  }
}
