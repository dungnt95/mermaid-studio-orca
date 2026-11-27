import type { Patch } from '../patch'
import {
  buildDeleteStatementPatch,
  buildReplaceStatementLinesPatch,
  computeSubgraphScopes,
  hasNodeDecoration,
  reindexLinkStyles,
  removeNodesFromEdgeChain,
  sliceToken
} from './shared'
import type { OpContext, OpResult } from './types'

export function deleteNode(ctx: OpContext, args: { ids: string[] }): OpResult {
  if (!args.ids || args.ids.length === 0) {
    return { ok: false, reason: 'No node ids specified' }
  }

  const targetIds = new Set<string>()
  for (const id of args.ids) {
    if (ctx.model.nodes.has(id)) {
      targetIds.add(id)
    }
  }
  if (targetIds.size === 0) {
    return { ok: false, reason: 'No matching nodes found' }
  }

  const scopes = computeSubgraphScopes(ctx.statements)
  // Track node IDs guaranteed to survive within each subgraph scope (and top-level `undefined`).
  const guaranteedByScope = new Map<number | undefined, Set<string>>()
  const markGuaranteed = (nodeId: string, stmtIndex: number): void => {
    const scope = scopes[stmtIndex] ?? []
    const addScope = (key: number | undefined): void => {
      let set = guaranteedByScope.get(key)
      if (!set) {
        set = new Set<string>()
        guaranteedByScope.set(key, set)
      }
      set.add(nodeId)
    }
    addScope(undefined)
    for (const sgIdx of scope) addScope(sgIdx)
  }

  for (let i = 0; i < ctx.statements.length; i++) {
    const stmt = ctx.statements[i]
    if (stmt.kind === 'nodeDecl') {
      for (const t of stmt.nodes) {
        if (!targetIds.has(t.id)) markGuaranteed(t.id, i)
      }
    } else if (stmt.kind === 'edgeChain') {
      const survGroups = stmt.groups.map((g) => g.filter((t) => !targetIds.has(t.id)))
      for (let s = 0; s < stmt.segments.length; s++) {
        if (survGroups[s].length > 0 && survGroups[s + 1].length > 0) {
          for (const t of survGroups[s]) markGuaranteed(t.id, i)
          for (const t of survGroups[s + 1]) markGuaranteed(t.id, i)
        }
      }
      for (const group of survGroups) {
        for (const t of group) {
          if (hasNodeDecoration(t)) markGuaranteed(t.id, i)
        }
      }
    } else if (stmt.kind === 'style') {
      if (!targetIds.has(stmt.targetId)) markGuaranteed(stmt.targetId, i)
    }
  }

  const isSurvivingElsewhere = (nodeId: string, stmtIndex: number): boolean => {
    const scope = scopes[stmtIndex] ?? []
    const innerSg = scope.length > 0 ? scope[scope.length - 1] : undefined
    return guaranteedByScope.get(innerSg)?.has(nodeId) ?? false
  }

  const patches: Patch[] = []

  for (let stmtIndex = 0; stmtIndex < ctx.statements.length; stmtIndex++) {
    const stmt = ctx.statements[stmtIndex]

    if (stmt.kind === 'nodeDecl') {
      const surviving = stmt.nodes.filter((t) => !targetIds.has(t.id))
      if (surviving.length < stmt.nodes.length) {
        if (surviving.length === 0) {
          patches.push(buildDeleteStatementPatch(ctx, stmtIndex))
        } else {
          patches.push({
            from: stmt.bodyStart,
            to: stmt.bodyEnd,
            insert: surviving.map((t) => sliceToken(ctx.text, t)).join(' & ')
          })
        }
      }
      continue
    }

    if (stmt.kind === 'edgeChain') {
      const touchesTarget = stmt.groups.some((group) => group.some((t) => targetIds.has(t.id)))
      if (touchesTarget) {
        const lines = removeNodesFromEdgeChain(
          ctx,
          stmt,
          stmtIndex,
          targetIds,
          isSurvivingElsewhere,
          markGuaranteed
        )
        patches.push(buildReplaceStatementLinesPatch(ctx, stmtIndex, lines))
      }
      continue
    }

    if (stmt.kind === 'class') {
      const survivingIds: string[] = []
      for (const id of stmt.nodeIds) {
        if (!targetIds.has(id)) survivingIds.push(id)
      }
      if (survivingIds.length < stmt.nodeIds.length) {
        if (survivingIds.length === 0 || stmt.nodeIdRanges.length === 0) {
          patches.push(buildDeleteStatementPatch(ctx, stmtIndex))
        } else {
          patches.push({
            from: stmt.nodeIdRanges[0].start,
            to: stmt.nodeIdRanges[stmt.nodeIdRanges.length - 1].end,
            insert: survivingIds.join(',')
          })
        }
      }
      continue
    }

    if (stmt.kind === 'style') {
      if (targetIds.has(stmt.targetId)) {
        patches.push(buildDeleteStatementPatch(ctx, stmtIndex))
      }
      continue
    }

    if (stmt.kind === 'click') {
      const survivingIds: string[] = []
      for (const id of stmt.nodeIds) {
        if (!targetIds.has(id)) survivingIds.push(id)
      }
      if (survivingIds.length < stmt.nodeIds.length) {
        if (survivingIds.length === 0 || stmt.nodeIdRanges.length === 0) {
          patches.push(buildDeleteStatementPatch(ctx, stmtIndex))
        } else {
          patches.push({
            from: stmt.nodeIdRanges[0].start,
            to: stmt.nodeIdRanges[stmt.nodeIdRanges.length - 1].end,
            insert: survivingIds.join(',')
          })
        }
      }
    }
  }

  const oldToNew = new Map<number, number | null>()
  const removedEdges: Array<{ index: number; from: string; to: string }> = []
  let nextIdx = 0
  for (const edge of ctx.model.edges) {
    if (targetIds.has(edge.from) || targetIds.has(edge.to)) {
      oldToNew.set(edge.index, null)
      removedEdges.push({ index: edge.index, from: edge.from, to: edge.to })
    } else {
      oldToNew.set(edge.index, nextIdx++)
    }
  }

  const { patches: lsPatches, linkStyleMapping } = reindexLinkStyles(ctx, oldToNew)
  patches.push(...lsPatches)
  patches.sort((a, b) => a.from - b.from || a.to - b.to)

  return {
    ok: true,
    patches,
    expectation: {
      removedNodes: [...targetIds],
      removedEdges,
      linkStyleMapping
    },
    selection: { nodes: [], edges: [] }
  }
}
