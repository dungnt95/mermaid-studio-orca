import type { EdgeChainStatement, EdgeModel } from '../flow'
import type { Patch } from '../patch'
import {
  buildInsertAtPointPatch,
  buildReplaceStatementLinesPatch,
  connectorToStandaloneOp,
  escapeLabelText,
  findEdgeInsertionPoint,
  formatEdgeLabel,
  getEdgeKindSpec,
  reindexLinkStyles,
  splitChainAt,
  splitSegmentForPairUpdate
} from './shared'
import type { EdgeKind, OpContext, OpResult } from './types'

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
  return {
    fromIndex: Math.floor(offset / seg.toGroup.length),
    toIndex: offset % seg.toGroup.length
  }
}

export function connect(
  ctx: OpContext,
  args: { from: string; to: string; kind?: EdgeKind; label?: string }
): OpResult {
  const { from, to } = args
  if (!ctx.model.nodes.has(from) && !ctx.model.subgraphs.some((sg) => sg.id === from)) {
    return { ok: false, reason: `Source node "${from}" not found` }
  }
  if (!ctx.model.nodes.has(to) && !ctx.model.subgraphs.some((sg) => sg.id === to)) {
    return { ok: false, reason: `Target node "${to}" not found` }
  }

  const kind: EdgeKind = args.kind ?? 'arrow'
  const spec = getEdgeKindSpec(kind)
  if (!spec) {
    return { ok: false, reason: `Unknown edge kind "${kind}"` }
  }

  const hasLabel = args.label !== undefined && args.label !== ''
  const expectedLabel = hasLabel ? escapeLabelText(args.label!) : undefined
  const line = hasLabel
    ? `${from} ${spec.op}|${formatEdgeLabel(args.label!, 'pipe')}| ${to}`
    : `${from} ${spec.op} ${to}`

  const point = findEdgeInsertionPoint(ctx, from, to)
  const patch = buildInsertAtPointPatch(ctx, point, line)

  const addedNodes: string[] = []
  if (!ctx.model.nodes.has(from)) addedNodes.push(from)
  if (to !== from && !ctx.model.nodes.has(to)) addedNodes.push(to)

  const oldToNew = new Map<number, number | null>()
  for (let i = 0; i < ctx.model.edges.length; i++) {
    oldToNew.set(i, i)
  }
  const { linkStyleMapping } = reindexLinkStyles(ctx, oldToNew)

  const newEdgeIndex = ctx.model.edges.length
  return {
    ok: true,
    patches: [patch],
    expectation: {
      ...(addedNodes.length > 0 ? { addedNodes } : {}),
      addedEdges: [
        {
          from,
          to,
          ...(expectedLabel !== undefined ? { label: expectedLabel } : {}),
          type: spec.type,
          stroke: spec.stroke
        }
      ],
      linkStyleMapping
    },
    selection: { edges: [newEdgeIndex] }
  }
}

export function deleteEdge(ctx: OpContext, args: { index: number }): OpResult {
  if (!Number.isInteger(args.index) || args.index < 0 || args.index >= ctx.model.edges.length) {
    return { ok: false, reason: `Edge index ${args.index} out of bounds` }
  }

  const edge = ctx.model.edges[args.index]
  const stmt = ctx.statements[edge.stmtIndex]
  if (!stmt || stmt.kind !== 'edgeChain') {
    return { ok: false, reason: `Statement ${edge.stmtIndex} is not an edgeChain` }
  }

  const pair = findEdgePairInSegment(ctx, edge)
  const lines = splitChainAt(ctx, stmt, edge.stmtIndex, edge.segmentIndex, pair)
  const mainPatch = buildReplaceStatementLinesPatch(ctx, edge.stmtIndex, lines)

  const oldToNew = new Map<number, number | null>()
  for (let i = 0; i < ctx.model.edges.length; i++) {
    if (i < edge.index) oldToNew.set(i, i)
    else if (i === edge.index) oldToNew.set(i, null)
    else oldToNew.set(i, i - 1)
  }
  const { patches: lsPatches, linkStyleMapping } = reindexLinkStyles(ctx, oldToNew)

  const patches = [mainPatch, ...lsPatches].sort((a, b) => a.from - b.from || a.to - b.to)
  return {
    ok: true,
    patches,
    expectation: {
      removedEdges: [{ index: edge.index, from: edge.from, to: edge.to }],
      linkStyleMapping
    },
    selection: { edges: [] }
  }
}

export function setEdgeKind(ctx: OpContext, args: { index: number; kind: EdgeKind }): OpResult {
  if (!Number.isInteger(args.index) || args.index < 0 || args.index >= ctx.model.edges.length) {
    return { ok: false, reason: `Edge index ${args.index} out of bounds` }
  }

  const spec = getEdgeKindSpec(args.kind)
  if (!spec) {
    return { ok: false, reason: `Unknown edge kind "${args.kind}"` }
  }

  const edge = ctx.model.edges[args.index]
  const stmt = ctx.statements[edge.stmtIndex]
  if (!stmt || stmt.kind !== 'edgeChain') {
    return { ok: false, reason: `Statement ${edge.stmtIndex} is not an edgeChain` }
  }

  const seg = stmt.segments[edge.segmentIndex]
  const patches: Patch[] = []

  if (seg.fromGroup.length === 1 && seg.toGroup.length === 1) {
    if (seg.labelSyntax !== 'inline') {
      const currentOp = ctx.text.slice(seg.connector.range.start, seg.connector.range.end)
      if (currentOp !== spec.op) {
        patches.push({
          from: seg.connector.range.start,
          to: seg.connector.range.end,
          insert: spec.op
        })
      }
    } else if (spec.inlineStart === null || spec.inlineEnd === null) {
      const formattedLabel = formatEdgeLabel(seg.label ?? '', 'pipe')
      patches.push({
        from: seg.connector.startOpRange.start,
        to: seg.connector.endOpRange.end,
        insert: `${spec.op}|${formattedLabel}|`
      })
    } else {
      const curStart = ctx.text.slice(
        seg.connector.startOpRange.start,
        seg.connector.startOpRange.end
      )
      if (curStart !== spec.inlineStart) {
        patches.push({
          from: seg.connector.startOpRange.start,
          to: seg.connector.startOpRange.end,
          insert: spec.inlineStart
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
      if (curEnd !== spec.inlineEnd) {
        patches.push({
          from: seg.connector.endOpRange.start,
          to: seg.connector.endOpRange.end,
          insert: spec.inlineEnd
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
        if (s.label === undefined) return spec.op
        if (s.labelSyntax === 'inline' && spec.inlineStart && spec.inlineEnd) {
          return `${spec.inlineStart} ${formatEdgeLabel(s.label, 'inline')} ${spec.inlineEnd}`
        }
        return `${spec.op}|${formatEdgeLabel(s.label, 'pipe')}|`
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
          type: spec.type,
          stroke: spec.stroke
        }
      ]
    },
    selection: { edges: [edge.index] }
  }
}

export function setEdgeLabel(
  ctx: OpContext,
  args: { index: number; label: string | null }
): OpResult {
  if (!Number.isInteger(args.index) || args.index < 0 || args.index >= ctx.model.edges.length) {
    return { ok: false, reason: `Edge index ${args.index} out of bounds` }
  }

  const edge = ctx.model.edges[args.index]
  const stmt = ctx.statements[edge.stmtIndex]
  if (!stmt || stmt.kind !== 'edgeChain') {
    return { ok: false, reason: `Statement ${edge.stmtIndex} is not an edgeChain` }
  }

  const seg = stmt.segments[edge.segmentIndex]
  const targetLabel = args.label === null || args.label === '' ? null : args.label
  const expectedLabel = targetLabel === null ? '' : escapeLabelText(targetLabel)
  const patches: Patch[] = []

  if (seg.fromGroup.length === 1 && seg.toGroup.length === 1) {
    if (targetLabel === null) {
      if (seg.label !== undefined) {
        if (seg.labelSyntax === 'pipe' && seg.labelTokenRange) {
          patches.push({
            from: seg.connector.range.end,
            to: seg.labelTokenRange.end,
            insert: ''
          })
        } else if (seg.labelSyntax === 'inline') {
          patches.push({
            from: seg.connector.startOpRange.start,
            to: seg.connector.endOpRange.end,
            insert: connectorToStandaloneOp(seg.connector)
          })
        }
      }
    } else if (seg.labelSyntax === 'inline' && seg.labelTokenRange) {
      const formatted = formatEdgeLabel(targetLabel, 'inline')
      const lead = seg.connector.startOpRange.end === seg.labelTokenRange.start ? ' ' : ''
      const trail = seg.labelTokenRange.end === seg.connector.endOpRange.start ? ' ' : ''
      const insert = `${lead}${formatted}${trail}`
      if (ctx.text.slice(seg.labelTokenRange.start, seg.labelTokenRange.end) !== insert) {
        patches.push({
          from: seg.labelTokenRange.start,
          to: seg.labelTokenRange.end,
          insert
        })
      }
    } else if (seg.labelSyntax === 'pipe' && seg.labelTokenRange) {
      const insert = `|${formatEdgeLabel(targetLabel, 'pipe')}|`
      if (ctx.text.slice(seg.labelTokenRange.start, seg.labelTokenRange.end) !== insert) {
        patches.push({
          from: seg.labelTokenRange.start,
          to: seg.labelTokenRange.end,
          insert
        })
      }
    } else {
      patches.push({
        from: seg.connector.range.end,
        to: seg.connector.range.end,
        insert: `|${formatEdgeLabel(targetLabel, 'pipe')}|`
      })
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
        if (targetLabel === null) {
          return connectorToStandaloneOp(s.connector)
        }
        if (s.labelSyntax === 'inline' && s.connector.stroke !== 'invisible') {
          const startOp = ctx.text.slice(
            s.connector.startOpRange.start,
            s.connector.startOpRange.end
          )
          const endOp = ctx.text.slice(s.connector.endOpRange.start, s.connector.endOpRange.end)
          return `${startOp} ${formatEdgeLabel(targetLabel, 'inline')} ${endOp}`
        }
        return `${connectorToStandaloneOp(s.connector)}|${formatEdgeLabel(targetLabel, 'pipe')}|`
      }
    )
    patches.push(buildReplaceStatementLinesPatch(ctx, edge.stmtIndex, lines))
  }

  return {
    ok: true,
    patches,
    expectation: {
      updatedEdges: [
        {
          index: edge.index,
          from: edge.from,
          to: edge.to,
          label: expectedLabel
        }
      ]
    },
    selection: { edges: [edge.index] }
  }
}
