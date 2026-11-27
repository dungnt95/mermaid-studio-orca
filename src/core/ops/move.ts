import type { NodeDeclarationRef, Statement } from '../flow'
import type { Patch } from '../patch'
import {
  buildDeleteStatementPatch,
  buildInsertAfterPatch,
  buildInsertBeforePatch,
  computeSubgraphScopes,
  detectIndent,
  getStatementIndent
} from './shared'
import type { OpContext, OpResult } from './types'

export type MoveDirection = 'up' | 'down'

function scopesEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function findEffectiveDeclStmtIndex(
  ctx: OpContext,
  declarations: readonly NodeDeclarationRef[]
): number {
  for (let i = declarations.length - 1; i >= 0; i--) {
    const d = declarations[i]
    if (
      ctx.statements[d.stmtIndex]?.kind === 'nodeDecl' &&
      (d.labelRange !== undefined || d.shapeToken !== undefined || d.metadataRange !== undefined)
    ) {
      return d.stmtIndex
    }
  }
  for (let i = declarations.length - 1; i >= 0; i--) {
    const d = declarations[i]
    if (ctx.statements[d.stmtIndex]?.kind === 'nodeDecl') {
      return d.stmtIndex
    }
  }
  for (let i = declarations.length - 1; i >= 0; i--) {
    const d = declarations[i]
    if (d.labelRange !== undefined || d.shapeToken !== undefined || d.metadataRange !== undefined) {
      return d.stmtIndex
    }
  }
  return declarations[0].stmtIndex
}

function collectDeclaredNodeIds(stmt: Statement): Set<string> {
  const ids = new Set<string>()
  if (stmt.kind === 'nodeDecl') {
    for (const t of stmt.nodes) ids.add(t.id)
  } else if (stmt.kind === 'edgeChain') {
    for (const g of stmt.groups) {
      for (const t of g) ids.add(t.id)
    }
  }
  return ids
}

function hasAttributeConflict(a: Statement, b: Statement): string | null {
  const tokensA = a.kind === 'nodeDecl' ? a.nodes : a.kind === 'edgeChain' ? a.groups.flat() : []
  const tokensB = b.kind === 'nodeDecl' ? b.nodes : b.kind === 'edgeChain' ? b.groups.flat() : []
  if (tokensA.length === 0 || tokensB.length === 0) return null

  for (const ta of tokensA) {
    const aHasAttr =
      ta.label !== undefined ||
      ta.shape !== undefined ||
      ta.metadata !== undefined ||
      ta.className !== undefined
    if (!aHasAttr) continue
    for (const tb of tokensB) {
      if (ta.id !== tb.id) continue
      const bHasAttr =
        tb.label !== undefined ||
        tb.shape !== undefined ||
        tb.metadata !== undefined ||
        tb.className !== undefined
      if (bHasAttr) {
        return ta.id
      }
    }
  }
  return null
}

function hasEarlierMention(ctx: OpContext, nodeId: string, beforeStmtIdx: number): boolean {
  for (let i = 0; i < beforeStmtIdx; i++) {
    const s = ctx.statements[i]
    if (s.kind === 'nodeDecl' && s.nodes.some((t) => t.id === nodeId)) return true
    if (s.kind === 'edgeChain' && s.groups.some((g) => g.some((t) => t.id === nodeId))) return true
  }
  return false
}

/**
 * Move a node's effective declaration statement up or down past the adjacent non-blank
 * statement (or sibling subgraph block) within the same subgraph scope.
 * Preserves edge order and returns `{ ok: false }` at scope boundaries or when moving
 * would reorder edges or break declaration-dependent statements.
 */
export function moveStatement(
  ctx: OpContext,
  args: { id: string; direction: MoveDirection }
): OpResult {
  const { id, direction } = args
  if (direction !== 'up' && direction !== 'down') {
    return { ok: false, reason: `Invalid move direction "${String(direction)}"` }
  }

  const node = ctx.model.nodes.get(id)
  if (!node) {
    return { ok: false, reason: `Node "${id}" not found` }
  }
  if (node.declarations.length === 0) {
    return { ok: false, reason: `Node "${id}" has no declaration statement` }
  }

  const stmtIdx = findEffectiveDeclStmtIndex(ctx, node.declarations)
  const movingStmt = ctx.statements[stmtIdx]
  if (!movingStmt) {
    return { ok: false, reason: `Statement ${stmtIdx} not found` }
  }

  const scopes = computeSubgraphScopes(ctx.statements)
  const myScope = scopes[stmtIdx] ?? []
  const myInnerStart = myScope.length > 0 ? myScope[myScope.length - 1] : undefined
  const headerIdx = ctx.model.headerStmtIndex ?? -1

  let unitStart = -1
  let unitEnd = -1

  if (direction === 'up') {
    for (let i = stmtIdx - 1; i >= 0; i--) {
      const s = ctx.statements[i]
      if (s.kind === 'blank') continue

      if (myInnerStart !== undefined && i === myInnerStart) {
        return { ok: false, reason: 'Already at top boundary of subgraph' }
      }

      const iScope = scopes[i] ?? []
      if (iScope.length < myScope.length) {
        return { ok: false, reason: 'Already at top boundary of scope' }
      }

      if (s.kind === 'subgraphEnd' && scopesEqual(iScope, myScope)) {
        const childSg = ctx.model.subgraphs.find((sg) => sg.endStmtIndex === i)
        if (!childSg) {
          return { ok: false, reason: 'Cannot cross unmatched subgraph boundary' }
        }
        unitStart = childSg.startStmtIndex
        unitEnd = i
        break
      }

      if (scopesEqual(iScope, myScope)) {
        if (
          s.kind === 'header' ||
          s.kind === 'frontmatter' ||
          (s.kind === 'directive' && i <= headerIdx) ||
          i <= headerIdx
        ) {
          return { ok: false, reason: 'Already at top boundary' }
        }
        unitStart = i
        unitEnd = i
        break
      }

      return { ok: false, reason: 'Already at top boundary of scope' }
    }

    if (unitStart === -1) {
      return { ok: false, reason: 'Already at top boundary' }
    }
  } else {
    for (let i = stmtIdx + 1; i < ctx.statements.length; i++) {
      const s = ctx.statements[i]
      if (s.kind === 'blank') continue

      const iScope = scopes[i] ?? []
      if (iScope.length < myScope.length) {
        return {
          ok: false,
          reason:
            myInnerStart !== undefined
              ? 'Already at bottom boundary of subgraph'
              : 'Already at bottom boundary of scope'
        }
      }

      if (s.kind === 'subgraphStart' && scopesEqual(iScope, myScope)) {
        const childSg = ctx.model.subgraphs.find((sg) => sg.startStmtIndex === i)
        if (!childSg || childSg.endStmtIndex === undefined) {
          return { ok: false, reason: 'Cannot cross unclosed subgraph boundary' }
        }
        unitStart = i
        unitEnd = childSg.endStmtIndex
        break
      }

      if (scopesEqual(iScope, myScope)) {
        unitStart = i
        unitEnd = i
        break
      }

      return { ok: false, reason: 'Already at bottom boundary of scope' }
    }

    if (unitStart === -1) {
      return { ok: false, reason: 'Already at bottom boundary' }
    }
  }

  // Enforce invariants:
  // 1. Must not change edge order
  if (movingStmt.kind === 'edgeChain') {
    for (let k = unitStart; k <= unitEnd; k++) {
      if (ctx.statements[k].kind === 'edgeChain') {
        return {
          ok: false,
          reason: 'Cannot move edge statement across another edge without changing edge order'
        }
      }
    }
  }

  // 2. Must not reorder conflicting declarations or move first declaration past dependent class/click
  const declaredIds = collectDeclaredNodeIds(movingStmt)
  for (let k = unitStart; k <= unitEnd; k++) {
    const target = ctx.statements[k]
    const conflictId = hasAttributeConflict(movingStmt, target)
    if (conflictId !== null) {
      return {
        ok: false,
        reason: `Cannot reorder conflicting declarations for "${conflictId}"`
      }
    }
    if (direction === 'down' && (target.kind === 'class' || target.kind === 'click')) {
      for (const nid of target.nodeIds) {
        if (declaredIds.has(nid) && !hasEarlierMention(ctx, nid, stmtIdx)) {
          return {
            ok: false,
            reason: `Cannot move "${nid}" past "${target.kind}" statement that depends on its declaration`
          }
        }
      }
    }
  }

  const prevStmt = stmtIdx > 0 ? ctx.statements[stmtIdx - 1] : undefined
  const startsOwnLine = !prevStmt || /\r?\n$/.test(prevStmt.text)
  const moveIndent = startsOwnLine
    ? getStatementIndent(ctx, stmtIdx)
    : detectIndent(ctx, direction === 'up' ? unitStart : unitEnd)

  const body = ctx.text.slice(movingStmt.bodyStart, movingStmt.bodyEnd)
  const patches: Patch[] = [
    buildDeleteStatementPatch(ctx, stmtIdx),
    direction === 'up'
      ? buildInsertBeforePatch(ctx, unitStart, body, moveIndent)
      : buildInsertAfterPatch(ctx, unitEnd, body, moveIndent)
  ].sort((a, b) => a.from - b.from || a.to - b.to)

  return {
    ok: true,
    patches,
    expectation: {},
    selection: { nodes: [id] }
  }
}
