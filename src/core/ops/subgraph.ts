import type { Statement, SubgraphModel, SubgraphStartStatement } from '../flow'
import type { Patch } from '../patch'
import type { FlowDirection } from './node'
import {
  buildDeleteStatementPatch,
  buildInsertAfterPatch,
  buildInsertBeforePatch,
  computeSubgraphScopes,
  detectIndent,
  detectLineEnding,
  escapeLabelText,
  getLineIndent,
  getStatementIndent,
  isReservedKeyword,
  needsQuoting,
  sliceToken
} from './shared'
import type { OpContext, OpResult } from './types'

const VALID_DIRECTIONS: Record<string, true> = {
  TB: true,
  TD: true,
  BT: true,
  LR: true,
  RL: true
}

function sortPatches(patches: Patch[]): Patch[] {
  return [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
}

function nextSubgraphId(ctx: OpContext): string {
  const used = new Set<string>()
  for (const sg of ctx.model.subgraphs) used.add(sg.id)
  for (const id of ctx.model.nodes.keys()) used.add(id)
  for (const edge of ctx.model.edges) {
    if (edge.id) used.add(edge.id)
  }

  let n = 1
  while (true) {
    const candidate = `S${n}`
    if (!used.has(candidate) && !isReservedKeyword(candidate)) {
      return candidate
    }
    n++
  }
}

function formatSubgraphTitle(title: string): string {
  const safe = escapeLabelText(title)
  if (needsQuoting(safe) || /[[\]";]/.test(safe)) {
    return `"${safe}"`
  }
  return safe
}

function detectSubgraphStepIndent(ctx: OpContext): string {
  for (const sg of ctx.model.subgraphs) {
    const outerIndent = getStatementIndent(ctx, sg.startStmtIndex)
    const endLimit = sg.endStmtIndex ?? ctx.statements.length
    for (let i = sg.startStmtIndex + 1; i < endLimit; i++) {
      const s = ctx.statements[i]
      if (s.kind === 'blank') continue
      const innerIndent = getStatementIndent(ctx, i)
      if (innerIndent.startsWith(outerIndent) && innerIndent.length > outerIndent.length) {
        return innerIndent.slice(outerIndent.length)
      }
    }
  }
  return '  '
}

function getSubgraphMemberIndent(ctx: OpContext, sg: SubgraphModel, stepIndent: string): string {
  const outerIndent = getStatementIndent(ctx, sg.startStmtIndex)
  const endLimit = sg.endStmtIndex ?? ctx.statements.length
  const scopes = computeSubgraphScopes(ctx.statements)
  for (let i = sg.startStmtIndex + 1; i < endLimit; i++) {
    const s = ctx.statements[i]
    if (s.kind === 'blank') continue
    const scope = scopes[i] ?? []
    if (scope[scope.length - 1] === sg.startStmtIndex && startsOnNewLine(ctx, i)) {
      const indent = getStatementIndent(ctx, i)
      if (indent.length > outerIndent.length) return indent
    }
  }
  return outerIndent + stepIndent
}

function startsOnNewLine(ctx: OpContext, stmtIndex: number): boolean {
  if (stmtIndex === 0) return true
  return /\r?\n$/.test(ctx.statements[stmtIndex - 1].text)
}

function reindentBodyLines(
  body: string,
  oldIndent: string,
  newIndent: string,
  eol: string
): string[] {
  const lines = body.split(/\r?\n/)
  if (lines.length <= 1) return [body]
  const out = [lines[0]]
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (oldIndent.length > 0 && line.startsWith(oldIndent)) {
      out.push(newIndent + line.slice(oldIndent.length))
    } else if (newIndent.length > oldIndent.length) {
      out.push(newIndent.slice(oldIndent.length) + line)
    } else {
      out.push(line)
    }
  }
  return [out.join(eol)]
}

function findTrailingClassDefStart(statements: readonly Statement[]): number {
  let lastGraphIdx = -1
  for (let i = 0; i < statements.length; i++) {
    const k = statements[i].kind
    if (
      k === 'nodeDecl' ||
      k === 'edgeChain' ||
      k === 'subgraphStart' ||
      k === 'subgraphEnd' ||
      k === 'direction'
    ) {
      lastGraphIdx = i
    }
  }
  for (let i = lastGraphIdx + 1; i < statements.length; i++) {
    if (statements[i].kind === 'classDef') return i
  }
  return -1
}

function buildMultiLineInsertAfterPatch(
  ctx: OpContext,
  stmtIndex: number,
  lines: readonly string[],
  indent: string
): Patch {
  const eol = detectLineEnding(ctx.text)
  return buildInsertAfterPatch(ctx, stmtIndex, lines.join(`${eol}${indent}`), indent)
}

function buildMultiLineInsertBeforePatch(
  ctx: OpContext,
  stmtIndex: number,
  lines: readonly string[],
  indent: string
): Patch {
  const eol = detectLineEnding(ctx.text)
  return buildInsertBeforePatch(ctx, stmtIndex, lines.join(`${eol}${indent}`), indent)
}

function mergeInsertionPatches(patches: Patch[]): Patch[] {
  const sorted = sortPatches(patches)
  const merged: Patch[] = []
  for (const p of sorted) {
    const prev = merged[merged.length - 1]
    if (prev && prev.from === p.from && prev.to === p.to && prev.from === prev.to) {
      prev.insert += p.insert
    } else {
      merged.push({ ...p })
    }
  }
  return merged
}

/**
 * Wrap `ids` into a new `subgraph S# [title] ... end` block:
 * - Moves member nodes' standalone `nodeDecl` statements into the subgraph.
 * - For members without standalone `nodeDecl` (only in edge chains), adds a bare `id` line inside
 *   the subgraph while keeping all edge statements in place.
 */
export function createSubgraph(ctx: OpContext, args: { ids: string[]; title?: string }): OpResult {
  if (ctx.model.headerStmtIndex === undefined) {
    return { ok: false, reason: 'No flowchart header found' }
  }

  const uniqueIds = [...new Set(args.ids)]
  if (uniqueIds.length === 0) {
    return { ok: false, reason: 'No node ids provided' }
  }
  for (const id of uniqueIds) {
    if (!ctx.model.nodes.has(id)) {
      return { ok: false, reason: `Node "${id}" not found` }
    }
  }

  if (args.title !== undefined && /[\r\n]/.test(args.title)) {
    return { ok: false, reason: 'Subgraph title must be single-line' }
  }

  const memberSet = new Set(uniqueIds)
  const scopes = computeSubgraphScopes(ctx.statements)

  // Determine placement scope from edgeChains mentioning members (we never move edges in createSubgraph)
  const edgeScopeStarts = new Set<number | undefined>()
  const declScopeStarts = new Set<number | undefined>()
  const movedNodeDecls = new Map<
    number,
    { mode: 'whole' | 'partial'; survivingText?: string; movedBodies: string[] }
  >()
  const nodesWithStandaloneDecl = new Set<string>()

  for (let i = 0; i < ctx.statements.length; i++) {
    const stmt = ctx.statements[i]
    const scope = scopes[i] ?? []
    const innerStart = scope.length > 0 ? scope[scope.length - 1] : undefined

    if (stmt.kind === 'edgeChain') {
      const touchesMember = stmt.groups.some((g) => g.some((t) => memberSet.has(t.id)))
      if (touchesMember) {
        edgeScopeStarts.add(innerStart)
      }
      continue
    }

    if (stmt.kind === 'nodeDecl') {
      const memberTokens = stmt.nodes.filter((t) => memberSet.has(t.id))
      if (memberTokens.length === 0) continue

      for (const t of memberTokens) {
        nodesWithStandaloneDecl.add(t.id)
      }
      declScopeStarts.add(innerStart)

      if (memberTokens.length === stmt.nodes.length) {
        movedNodeDecls.set(i, {
          mode: 'whole',
          movedBodies: [ctx.text.slice(stmt.bodyStart, stmt.bodyEnd)]
        })
      } else {
        const surviving = stmt.nodes.filter((t) => !memberSet.has(t.id))
        movedNodeDecls.set(i, {
          mode: 'partial',
          survivingText: surviving.map((t) => sliceToken(ctx.text, t)).join(' & '),
          movedBodies: [memberTokens.map((t) => sliceToken(ctx.text, t)).join(' & ')]
        })
      }
    }
  }

  if (edgeScopeStarts.size > 1) {
    return {
      ok: false,
      reason: 'Cannot wrap nodes whose edges live in different subgraph scopes without moving edges'
    }
  }

  let targetScopeStart: number | undefined
  if (edgeScopeStarts.size === 1) {
    targetScopeStart = [...edgeScopeStarts][0]
  } else if (declScopeStarts.size === 1) {
    targetScopeStart = [...declScopeStarts][0]
  } else {
    targetScopeStart = undefined
  }

  const sgId = nextSubgraphId(ctx)
  const hasTitle = args.title !== undefined && args.title.trim().length > 0
  const sgHeader = hasTitle
    ? `subgraph ${sgId}[${formatSubgraphTitle(args.title!)}]`
    : `subgraph ${sgId}`
  const eol = detectLineEnding(ctx.text)
  const stepIndent = detectSubgraphStepIndent(ctx)

  // Determine anchor statement index inside targetScopeStart
  let anchorIdx = -1
  let anchorIsDeletedWholeDecl = false

  for (let i = 0; i < ctx.statements.length; i++) {
    const scope = scopes[i] ?? []
    const innerStart = scope.length > 0 ? scope[scope.length - 1] : undefined
    if (innerStart !== targetScopeStart) continue

    if (movedNodeDecls.has(i)) {
      anchorIdx = i
      anchorIsDeletedWholeDecl = movedNodeDecls.get(i)!.mode === 'whole'
      break
    }
  }

  if (anchorIdx === -1) {
    for (let i = 0; i < ctx.statements.length; i++) {
      const scope = scopes[i] ?? []
      const innerStart = scope.length > 0 ? scope[scope.length - 1] : undefined
      if (innerStart !== targetScopeStart) continue

      const stmt = ctx.statements[i]
      if (stmt.kind === 'edgeChain') {
        if (stmt.groups.some((g) => g.some((t) => memberSet.has(t.id)))) {
          anchorIdx = i
          break
        }
      }
    }
  }

  const targetSg =
    targetScopeStart !== undefined
      ? ctx.model.subgraphs.find((s) => s.startStmtIndex === targetScopeStart)
      : undefined

  let baseIndent: string
  if (anchorIdx !== -1) {
    baseIndent = detectIndent(ctx, anchorIdx)
  } else if (targetSg) {
    baseIndent = getSubgraphMemberIndent(ctx, targetSg, stepIndent)
  } else {
    baseIndent = detectIndent(ctx, findTrailingClassDefStart(ctx.statements) - 1)
  }
  const innerIndent = baseIndent + stepIndent

  // Build member lines in deterministic order: moved nodeDecls in statement order, then bare ids
  const memberLines: string[] = []
  for (const [stmtIdx, info] of movedNodeDecls) {
    const oldIndent = getStatementIndent(ctx, stmtIdx)
    for (const body of info.movedBodies) {
      memberLines.push(...reindentBodyLines(body, oldIndent, innerIndent, eol))
    }
  }
  for (const id of uniqueIds) {
    if (!nodesWithStandaloneDecl.has(id)) {
      memberLines.push(id)
    }
  }

  const blockLines = [sgHeader, ...memberLines.map((line) => `${stepIndent}${line}`), 'end']

  const patches: Patch[] = []

  // Emit anchor insertion (combined with deletion if anchor is a standalone whole decl on its own line)
  let handledAnchor = false
  if (anchorIdx !== -1) {
    const anchorStmt = ctx.statements[anchorIdx]
    const anchorOnOwnLine = startsOnNewLine(ctx, anchorIdx)
    const anchorEndsWithEol = /\r?\n$/.test(anchorStmt.text)

    if (
      anchorIsDeletedWholeDecl &&
      anchorOnOwnLine &&
      (anchorEndsWithEol || anchorStmt.end === ctx.text.length)
    ) {
      const joinedBlock = blockLines.map((l) => `${baseIndent}${l}`).join(eol)
      const trailing = anchorEndsWithEol ? eol : ''
      patches.push({
        from: anchorStmt.start,
        to: anchorStmt.end,
        insert: `${joinedBlock}${trailing}`
      })
      handledAnchor = true
    } else {
      patches.push(buildMultiLineInsertBeforePatch(ctx, anchorIdx, blockLines, baseIndent))
    }
  } else if (targetSg) {
    if (targetSg.endStmtIndex !== undefined) {
      patches.push(
        buildMultiLineInsertBeforePatch(ctx, targetSg.endStmtIndex, blockLines, baseIndent)
      )
    } else {
      let lastInSg = targetSg.startStmtIndex
      for (let i = targetSg.startStmtIndex + 1; i < ctx.statements.length; i++) {
        if (ctx.statements[i].kind !== 'blank') lastInSg = i
      }
      patches.push(buildMultiLineInsertAfterPatch(ctx, lastInSg, blockLines, baseIndent))
    }
  } else {
    const classDefStart = findTrailingClassDefStart(ctx.statements)
    if (classDefStart !== -1) {
      let prevIdx = classDefStart - 1
      while (prevIdx >= 0 && ctx.statements[prevIdx].kind === 'blank') prevIdx--
      if (prevIdx >= 0) {
        patches.push(buildMultiLineInsertAfterPatch(ctx, prevIdx, blockLines, baseIndent))
      } else {
        patches.push(buildMultiLineInsertBeforePatch(ctx, classDefStart, blockLines, baseIndent))
      }
    } else {
      let lastIdx = ctx.statements.length - 1
      while (lastIdx > 0 && ctx.statements[lastIdx].kind === 'blank') lastIdx--
      patches.push(buildMultiLineInsertAfterPatch(ctx, lastIdx, blockLines, baseIndent))
    }
  }

  for (const [stmtIdx, info] of movedNodeDecls) {
    if (stmtIdx === anchorIdx && handledAnchor) continue
    if (info.mode === 'whole') {
      patches.push(buildDeleteStatementPatch(ctx, stmtIdx))
    } else if (info.survivingText !== undefined) {
      const stmt = ctx.statements[stmtIdx]
      patches.push({
        from: stmt.bodyStart,
        to: stmt.bodyEnd,
        insert: info.survivingText
      })
    }
  }

  return {
    ok: true,
    patches: mergeInsertionPatches(patches),
    expectation: {},
    selection: { nodes: uniqueIds }
  }
}

/**
 * Rename an existing subgraph's display title while preserving its `id`.
 */
export function renameSubgraph(ctx: OpContext, args: { id: string; title: string }): OpResult {
  const sg = ctx.model.subgraphs.find((s) => s.id === args.id)
  if (!sg) {
    return { ok: false, reason: `Subgraph "${args.id}" not found` }
  }
  if (args.title.trim().length === 0) {
    return { ok: false, reason: 'Subgraph title must not be empty' }
  }
  if (/[\r\n]/.test(args.title)) {
    return { ok: false, reason: 'Subgraph title must be single-line' }
  }

  const stmt = ctx.statements[sg.startStmtIndex] as SubgraphStartStatement | undefined
  if (!stmt || stmt.kind !== 'subgraphStart') {
    return { ok: false, reason: `Invalid subgraph start statement for "${args.id}"` }
  }

  if (sg.title === args.title) {
    return { ok: true, patches: [], expectation: {} }
  }

  const formattedTitle = formatSubgraphTitle(args.title)

  if (stmt.id !== undefined) {
    const hasBracketTitle =
      stmt.idRange !== undefined &&
      stmt.titleRange !== undefined &&
      stmt.idRange.start !== stmt.titleRange.start

    if (hasBracketTitle && stmt.titleRange) {
      const prevCh = ctx.text[stmt.titleRange.start - 1]
      const nextCh = ctx.text[stmt.titleRange.end]
      if (prevCh === '"' && nextCh === '"') {
        return {
          ok: true,
          patches: [
            {
              from: stmt.titleRange.start,
              to: stmt.titleRange.end,
              insert: escapeLabelText(args.title)
            }
          ],
          expectation: {}
        }
      }
      if (prevCh === '[' && nextCh === ']') {
        return {
          ok: true,
          patches: [
            {
              from: stmt.titleRange.start,
              to: stmt.titleRange.end,
              insert: formattedTitle
            }
          ],
          expectation: {}
        }
      }
      const openBracketPos = ctx.text.indexOf('[', stmt.idRange!.end)
      if (openBracketPos !== -1 && openBracketPos < stmt.bodyEnd) {
        return {
          ok: true,
          patches: [
            {
              from: openBracketPos,
              to: stmt.bodyEnd,
              insert: `[${formattedTitle}]`
            }
          ],
          expectation: {}
        }
      }
    }

    const insertPos = stmt.idRange?.end ?? stmt.bodyEnd
    return {
      ok: true,
      patches: [
        {
          from: insertPos,
          to: stmt.bodyEnd,
          insert: `[${formattedTitle}]`
        }
      ],
      expectation: {}
    }
  }

  // Anonymous subgraph (e.g., `subgraph Old Title` with auto id `subGraph0`):
  // keep `subGraph0` stable if the new title has no whitespace or contains bracket/quote delimiters.
  const kwEnd = stmt.bodyStart + 'subgraph'.length
  const needsExplicitBracket = !/\s/.test(args.title) || /[[\]";]/.test(args.title)
  const replacement = needsExplicitBracket ? ` ${sg.id}[${formattedTitle}]` : ` ${args.title}`

  return {
    ok: true,
    patches: [
      {
        from: kwEnd,
        to: stmt.bodyEnd,
        insert: replacement
      }
    ],
    expectation: {}
  }
}

/**
 * Move nodes into `subgraphId`, or out to top-level when `subgraphId === null`.
 */
export function moveToSubgraph(
  ctx: OpContext,
  args: { ids: string[]; subgraphId: string | null }
): OpResult {
  const uniqueIds = [...new Set(args.ids)]
  if (uniqueIds.length === 0) {
    return { ok: false, reason: 'No node ids provided' }
  }
  for (const id of uniqueIds) {
    if (!ctx.model.nodes.has(id)) {
      return { ok: false, reason: `Node "${id}" not found` }
    }
  }

  let targetSg: SubgraphModel | undefined
  if (args.subgraphId !== null) {
    targetSg = ctx.model.subgraphs.find((s) => s.id === args.subgraphId)
    if (!targetSg) {
      return { ok: false, reason: `Subgraph "${args.subgraphId}" not found` }
    }
    if (uniqueIds.includes(args.subgraphId)) {
      return { ok: false, reason: `Cannot move subgraph "${args.subgraphId}" into itself` }
    }
  }

  const targetScopeStart = targetSg?.startStmtIndex
  const memberSet = new Set(uniqueIds)
  const scopes = computeSubgraphScopes(ctx.statements)
  const sgByStart = new Map<number, SubgraphModel>(
    ctx.model.subgraphs.map((s) => [s.startStmtIndex, s])
  )

  const patches: Patch[] = []
  const movedLinesForTarget: Array<{ oldIndent: string; body: string }> = []
  const nodesHandledByMovedDecl = new Set<string>()
  const nodesAlreadyInTarget = new Set<string>()
  const nodesWithConflictOutsideTarget = new Set<string>()

  // Track which non-moved nodes might lose their membership in a subgraph if an edgeChain exits it
  const exitedEdgeChains = new Map<
    number,
    { exitSg: SubgraphModel; direction: 'before' | 'after' }
  >()
  const rescuedBareIdsBySgStart = new Map<number, Set<string>>()

  // First determine which nodes already exist in targetSg via statements staying in targetSg
  const survivingMemberIdsBySgStart = new Map<number, Set<string>>()
  for (let i = 0; i < ctx.statements.length; i++) {
    const scope = scopes[i] ?? []
    const innerStart = scope.length > 0 ? scope[scope.length - 1] : undefined
    if (innerStart === undefined) continue
    const stmt = ctx.statements[i]
    let set = survivingMemberIdsBySgStart.get(innerStart)
    if (!set) {
      set = new Set<string>()
      survivingMemberIdsBySgStart.set(innerStart, set)
    }
    if (stmt.kind === 'nodeDecl') {
      for (const t of stmt.nodes) {
        if (!memberSet.has(t.id)) set.add(t.id)
      }
    }
  }

  // Evaluate edgeChains inside subgraphs that are NOT targetScopeStart
  for (let i = 0; i < ctx.statements.length; i++) {
    const stmt = ctx.statements[i]
    if (stmt.kind !== 'edgeChain') continue

    const scope = scopes[i] ?? []
    const innerStart = scope.length > 0 ? scope[scope.length - 1] : undefined
    const touchedMoved = stmt.groups.flatMap((g) => g.filter((t) => memberSet.has(t.id)))
    if (touchedMoved.length === 0) continue

    if (innerStart === targetScopeStart) {
      for (const t of touchedMoved) nodesAlreadyInTarget.add(t.id)
      continue
    }

    if (innerStart === undefined) {
      // Top-level edgeChain does not trap nodes in another subgraph
      continue
    }

    // edgeChain is inside `innerStart` != `targetScopeStart`: must exit up to `targetScopeStart` (or top-level)
    const targetDepth = targetScopeStart !== undefined ? scope.indexOf(targetScopeStart) + 1 : 0
    if (targetScopeStart !== undefined && targetDepth === 0) {
      // Moving from one subgraph into an unrelated sibling subgraph: exit to top-level
    }
    const exitBoundaryStart = targetDepth > 0 ? scope[targetDepth] : scope[0]
    const exitSg = sgByStart.get(exitBoundaryStart)
    if (!exitSg) {
      return { ok: false, reason: 'Cannot resolve enclosing subgraph boundary' }
    }

    // Check if edgeChain can exit before exitSg.startStmtIndex or after exitSg.endStmtIndex without reordering edges
    let hasEdgeBefore = false
    for (let k = exitSg.startStmtIndex + 1; k < i; k++) {
      if (ctx.statements[k].kind === 'edgeChain') {
        hasEdgeBefore = true
        break
      }
    }
    let hasEdgeAfter = false
    if (exitSg.endStmtIndex !== undefined) {
      for (let k = i + 1; k < exitSg.endStmtIndex; k++) {
        if (ctx.statements[k].kind === 'edgeChain') {
          hasEdgeAfter = true
          break
        }
      }
    } else {
      hasEdgeAfter = true
    }

    if (hasEdgeBefore && hasEdgeAfter) {
      return {
        ok: false,
        reason: `Cannot move edge-bound node out of subgraph "${exitSg.id}" without reordering edges`
      }
    }

    const dir: 'before' | 'after' = !hasEdgeBefore ? 'before' : 'after'
    exitedEdgeChains.set(i, { exitSg, direction: dir })
    for (const t of touchedMoved) {
      nodesWithConflictOutsideTarget.add(t.id)
    }

    // Rescue non-moved nodes in this edgeChain so they stay in `innerStart`
    let rescueSet = rescuedBareIdsBySgStart.get(innerStart)
    if (!rescueSet) {
      rescueSet = new Set<string>()
      rescuedBareIdsBySgStart.set(innerStart, rescueSet)
    }
    const survivingInInner = survivingMemberIdsBySgStart.get(innerStart)
    for (const group of stmt.groups) {
      for (const t of group) {
        if (!memberSet.has(t.id) && !survivingInInner?.has(t.id)) {
          rescueSet.add(t.id)
        }
      }
    }
  }

  // Re-scan surviving edgeChains inside subgraphs to avoid adding unnecessary bare rescue lines
  for (let i = 0; i < ctx.statements.length; i++) {
    const stmt = ctx.statements[i]
    if (stmt.kind !== 'edgeChain' || exitedEdgeChains.has(i)) continue
    const scope = scopes[i] ?? []
    const innerStart = scope.length > 0 ? scope[scope.length - 1] : undefined
    if (innerStart === undefined) continue
    const rescueSet = rescuedBareIdsBySgStart.get(innerStart)
    if (!rescueSet) continue
    for (const group of stmt.groups) {
      for (const t of group) {
        rescueSet.delete(t.id)
      }
    }
  }

  // Process nodeDecl statements
  for (let i = 0; i < ctx.statements.length; i++) {
    const stmt = ctx.statements[i]
    if (stmt.kind !== 'nodeDecl') continue

    const memberTokens = stmt.nodes.filter((t) => memberSet.has(t.id))
    if (memberTokens.length === 0) continue

    const scope = scopes[i] ?? []
    const innerStart = scope.length > 0 ? scope[scope.length - 1] : undefined

    if (innerStart === targetScopeStart) {
      for (const t of memberTokens) nodesAlreadyInTarget.add(t.id)
      continue
    }

    for (const t of memberTokens) {
      nodesHandledByMovedDecl.add(t.id)
    }

    const oldIndent = getStatementIndent(ctx, i)
    const bodyText =
      memberTokens.length === stmt.nodes.length
        ? ctx.text.slice(stmt.bodyStart, stmt.bodyEnd)
        : memberTokens.map((t) => sliceToken(ctx.text, t)).join(' & ')

    if (memberTokens.length === stmt.nodes.length) {
      patches.push(buildDeleteStatementPatch(ctx, i))
    } else {
      const surviving = stmt.nodes.filter((t) => !memberSet.has(t.id))
      patches.push({
        from: stmt.bodyStart,
        to: stmt.bodyEnd,
        insert: surviving.map((t) => sliceToken(ctx.text, t)).join(' & ')
      })
    }

    if (targetSg) {
      movedLinesForTarget.push({ oldIndent, body: bodyText })
    } else {
      // Moving out to top-level: place right after the outermost enclosing subgraph's `end`
      const outerStart = scope[0]
      const outerSg = sgByStart.get(outerStart)
      if (!outerSg || outerSg.endStmtIndex === undefined) {
        return { ok: false, reason: 'Cannot move node out of unclosed subgraph' }
      }
      const topIndent = getStatementIndent(ctx, outerSg.startStmtIndex)
      const eol = detectLineEnding(ctx.text)
      const lines = reindentBodyLines(bodyText, oldIndent, topIndent, eol)
      patches.push(buildMultiLineInsertAfterPatch(ctx, outerSg.endStmtIndex, lines, topIndent))
    }
  }

  // Apply exited edgeChains
  const eol = detectLineEnding(ctx.text)
  for (const [edgeStmtIdx, { exitSg, direction }] of exitedEdgeChains) {
    const stmt = ctx.statements[edgeStmtIdx]
    const oldIndent = getStatementIndent(ctx, edgeStmtIdx)
    const exitIndent = getStatementIndent(ctx, exitSg.startStmtIndex)
    const lines = reindentBodyLines(
      ctx.text.slice(stmt.bodyStart, stmt.bodyEnd),
      oldIndent,
      exitIndent,
      eol
    )
    patches.push(buildDeleteStatementPatch(ctx, edgeStmtIdx))
    if (direction === 'before') {
      patches.push(buildMultiLineInsertBeforePatch(ctx, exitSg.startStmtIndex, lines, exitIndent))
    } else {
      patches.push(buildMultiLineInsertAfterPatch(ctx, exitSg.endStmtIndex!, lines, exitIndent))
    }
  }

  // Emit rescue bare ids in subgraphs whose edgeChains exited
  const stepIndent = detectSubgraphStepIndent(ctx)
  for (const [sgStartIdx, idsToRescue] of rescuedBareIdsBySgStart) {
    if (idsToRescue.size === 0) continue
    const sg = sgByStart.get(sgStartIdx)
    if (!sg) continue
    const sgMemberIndent = getSubgraphMemberIndent(ctx, sg, stepIndent)
    const lines = [...idsToRescue]
    if (sg.endStmtIndex !== undefined) {
      patches.push(buildMultiLineInsertBeforePatch(ctx, sg.endStmtIndex, lines, sgMemberIndent))
    } else {
      patches.push(buildMultiLineInsertAfterPatch(ctx, sg.startStmtIndex, lines, sgMemberIndent))
    }
  }

  // Insert moved decls + bare ids into targetSg
  if (targetSg) {
    const targetMemberIndent = getSubgraphMemberIndent(ctx, targetSg, stepIndent)
    const linesToInsert: string[] = []
    for (const item of movedLinesForTarget) {
      linesToInsert.push(...reindentBodyLines(item.body, item.oldIndent, targetMemberIndent, eol))
    }
    for (const id of uniqueIds) {
      const needsBare =
        !nodesHandledByMovedDecl.has(id) &&
        (!nodesAlreadyInTarget.has(id) || nodesWithConflictOutsideTarget.has(id))
      if (needsBare) {
        linesToInsert.push(id)
      }
    }

    if (linesToInsert.length > 0) {
      if (targetSg.endStmtIndex !== undefined) {
        patches.push(
          buildMultiLineInsertBeforePatch(
            ctx,
            targetSg.endStmtIndex,
            linesToInsert,
            targetMemberIndent
          )
        )
      } else {
        let lastInTarget = targetSg.startStmtIndex
        for (let i = targetSg.startStmtIndex + 1; i < ctx.statements.length; i++) {
          if (ctx.statements[i].kind !== 'blank') lastInTarget = i
        }
        patches.push(
          buildMultiLineInsertAfterPatch(ctx, lastInTarget, linesToInsert, targetMemberIndent)
        )
      }
    }
  }

  return {
    ok: true,
    patches: mergeInsertionPatches(patches),
    expectation: {},
    selection: { nodes: uniqueIds }
  }
}

/**
 * Set or clear a subgraph's internal `direction` statement.
 */
export function setSubgraphDirection(
  ctx: OpContext,
  args: { id: string; direction: FlowDirection | null }
): OpResult {
  const sg = ctx.model.subgraphs.find((s) => s.id === args.id)
  if (!sg) {
    return { ok: false, reason: `Subgraph "${args.id}" not found` }
  }

  if (args.direction !== null && !Object.hasOwn(VALID_DIRECTIONS, args.direction)) {
    return { ok: false, reason: `Invalid direction "${String(args.direction)}"` }
  }

  const scopes = computeSubgraphScopes(ctx.statements)
  const endLimit = sg.endStmtIndex ?? ctx.statements.length
  const directDirIndices: number[] = []

  for (let i = sg.startStmtIndex + 1; i < endLimit; i++) {
    const stmt = ctx.statements[i]
    if (stmt.kind !== 'direction') continue
    const scope = scopes[i] ?? []
    if (scope[scope.length - 1] === sg.startStmtIndex) {
      directDirIndices.push(i)
    }
  }

  if (args.direction === null) {
    if (directDirIndices.length === 0) {
      return { ok: true, patches: [], expectation: {} }
    }
    return {
      ok: true,
      patches: sortPatches(directDirIndices.map((idx) => buildDeleteStatementPatch(ctx, idx))),
      expectation: {}
    }
  }

  if (directDirIndices.length > 0) {
    const targetIdx = directDirIndices[directDirIndices.length - 1]
    const stmt = ctx.statements[targetIdx]
    if (stmt.kind === 'direction') {
      if (stmt.directionToken === args.direction) {
        return { ok: true, patches: [], expectation: {} }
      }
      return {
        ok: true,
        patches: [
          {
            from: stmt.directionRange.start,
            to: stmt.directionRange.end,
            insert: args.direction
          }
        ],
        expectation: {}
      }
    }
  }

  const stepIndent = detectSubgraphStepIndent(ctx)
  const memberIndent = getSubgraphMemberIndent(ctx, sg, stepIndent)
  return {
    ok: true,
    patches: [
      buildInsertAfterPatch(ctx, sg.startStmtIndex, `direction ${args.direction}`, memberIndent)
    ],
    expectation: {}
  }
}

/**
 * Ungroup a subgraph by removing its `subgraph ...` and `end` lines (plus any direct `direction`
 * statements that would otherwise leak to the enclosing scope) and dedenting its members.
 */
export function ungroupSubgraph(ctx: OpContext, args: { id: string }): OpResult {
  const sg = ctx.model.subgraphs.find((s) => s.id === args.id)
  if (!sg) {
    return { ok: false, reason: `Subgraph "${args.id}" not found` }
  }

  const scopes = computeSubgraphScopes(ctx.statements)
  const outerIndent = getStatementIndent(ctx, sg.startStmtIndex)
  const endLimit = sg.endStmtIndex ?? ctx.statements.length

  let extraIndent = detectSubgraphStepIndent(ctx)
  for (let i = sg.startStmtIndex + 1; i < endLimit; i++) {
    const s = ctx.statements[i]
    if (s.kind === 'blank' || !startsOnNewLine(ctx, i)) continue
    const indent = getStatementIndent(ctx, i)
    if (indent.startsWith(outerIndent) && indent.length > outerIndent.length) {
      extraIndent = indent.slice(outerIndent.length)
      break
    }
  }

  const patches: Patch[] = [buildDeleteStatementPatch(ctx, sg.startStmtIndex)]
  if (sg.endStmtIndex !== undefined) {
    patches.push(buildDeleteStatementPatch(ctx, sg.endStmtIndex))
  }

  for (let i = sg.startStmtIndex + 1; i < endLimit; i++) {
    const stmt = ctx.statements[i]
    const scope = scopes[i] ?? []
    if (stmt.kind === 'direction' && scope[scope.length - 1] === sg.startStmtIndex) {
      patches.push(buildDeleteStatementPatch(ctx, i))
      continue
    }

    if (stmt.kind === 'blank') continue

    if (startsOnNewLine(ctx, i)) {
      const leadIndent = ctx.text.slice(stmt.start, stmt.bodyStart)
      if (leadIndent.startsWith(outerIndent + extraIndent)) {
        patches.push({
          from: stmt.start + outerIndent.length,
          to: stmt.start + outerIndent.length + extraIndent.length,
          insert: ''
        })
      } else if (leadIndent.startsWith(extraIndent)) {
        patches.push({
          from: stmt.start,
          to: stmt.start + extraIndent.length,
          insert: ''
        })
      }
    }

    // Dedent continuation lines of multi-line statements (e.g., @{ ... })
    let pos = stmt.bodyStart
    while (pos < stmt.bodyEnd) {
      const nlIdx = ctx.text.indexOf('\n', pos)
      if (nlIdx === -1 || nlIdx >= stmt.bodyEnd) break
      const lineStart = nlIdx + 1
      const lineIndent = getLineIndent(ctx.text, lineStart)
      if (lineIndent.startsWith(outerIndent + extraIndent)) {
        patches.push({
          from: lineStart + outerIndent.length,
          to: lineStart + outerIndent.length + extraIndent.length,
          insert: ''
        })
      } else if (lineIndent.startsWith(extraIndent)) {
        patches.push({
          from: lineStart,
          to: lineStart + extraIndent.length,
          insert: ''
        })
      }
      pos = lineStart
    }
  }

  const memberNodes = sg.memberIds.filter((m) => ctx.model.nodes.has(m))
  return {
    ok: true,
    patches: sortPatches(patches),
    expectation: {},
    ...(memberNodes.length > 0 ? { selection: { nodes: memberNodes } } : {})
  }
}
