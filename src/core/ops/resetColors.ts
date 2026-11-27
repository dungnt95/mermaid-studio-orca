import type { Patch } from '../patch'
import { buildDeleteStatementPatch } from './shared'
import { parseStyleDeclarations, removeStyleKeys, toNormalizedDeclList } from './style'
import type { OpContext, OpResult } from './types'

/** Declarations that carry a colour; everything else (stroke-width, font-*, …) is kept. */
const COLOUR_KEYS = ['fill', 'stroke', 'color'] as const

function hasColour(styles: string): boolean {
  return parseStyleDeclarations(styles).entries.some((e) =>
    (COLOUR_KEYS as readonly string[]).includes(e.key)
  )
}

/**
 * Nodes whose colour comes from their own `style` statement or from a `classDef`
 * applied to them. Subgraphs are not counted.
 */
export function countCustomColourNodes(ctx: OpContext): number {
  const colourClasses = new Set<string>()
  for (const [name, def] of ctx.model.classDefs) {
    if (hasColour(def.styles)) colourClasses.add(name)
  }
  const subgraphIds = new Set(ctx.model.subgraphs.map((sg) => sg.id))
  const styled = new Set<string>()
  for (const st of ctx.model.styles) {
    if (ctx.model.nodes.has(st.targetId) && !subgraphIds.has(st.targetId) && hasColour(st.styles))
      styled.add(st.targetId)
  }
  let count = 0
  for (const node of ctx.model.nodes.values()) {
    if (subgraphIds.has(node.id)) continue
    if (styled.has(node.id) || node.classes.some((c) => colourClasses.has(c))) count++
  }
  return count
}

/**
 * Remove `fill`, `stroke` and `color` declarations from every node `style` statement and every
 * `classDef`, keeping other declarations. Statements left empty are deleted; a `classDef` that
 * is deleted also loses its `:::name` / `class … name` usages (surviving classDefs keep theirs).
 * `style` statements targeting subgraphs are only deleted when they are colour-only. `linkStyle`
 * statements are left alone.
 */
export function resetColors(ctx: OpContext): OpResult {
  const patches: Patch[] = []
  const styleChanges: Record<string, string[]> = {}

  // 1. `style` statements
  const subgraphIds = new Set(ctx.model.subgraphs.map((sg) => sg.id))
  const nodeDecls = new Map<string, string[]>()
  for (const st of ctx.model.styles) {
    const isNode = ctx.model.nodes.has(st.targetId) && !subgraphIds.has(st.targetId)
    const remaining = removeStyleKeys(st.styles, COLOUR_KEYS)
    if (!isNode) {
      // Subgraph: only colour-only statements are removed.
      if (remaining.length === 0 && remaining !== st.styles) {
        patches.push(buildDeleteStatementPatch(ctx, st.stmtIndex))
        styleChanges[st.targetId] ??= []
      }
      continue
    }
    const list = nodeDecls.get(st.targetId) ?? []
    nodeDecls.set(st.targetId, list)
    if (remaining === st.styles) {
      list.push(...toNormalizedDeclList(st.styles))
      continue
    }
    if (remaining.length === 0) {
      patches.push(buildDeleteStatementPatch(ctx, st.stmtIndex))
    } else {
      patches.push({ from: st.stylesRange.start, to: st.stylesRange.end, insert: remaining })
      list.push(...toNormalizedDeclList(remaining))
    }
    styleChanges[st.targetId] = list
  }

  // 2. `classDef` statements
  const definedAfter = new Set<string>()
  const candidates = new Set<string>()
  ctx.statements.forEach((stmt, i) => {
    if (stmt.kind !== 'classDef') return
    const remaining = removeStyleKeys(stmt.styles, COLOUR_KEYS)
    if (remaining === stmt.styles) {
      for (const n of stmt.names) definedAfter.add(n)
      return
    }
    if (remaining.length === 0) {
      patches.push(buildDeleteStatementPatch(ctx, i))
      for (const n of stmt.names) candidates.add(n)
    } else {
      patches.push({ from: stmt.stylesRange.start, to: stmt.stylesRange.end, insert: remaining })
      for (const n of stmt.names) definedAfter.add(n)
    }
  })
  const gone = new Set([...candidates].filter((n) => n && !definedAfter.has(n)))

  // 3. Usages of fully-removed classDefs
  const classChanges: Record<string, { exact: string[] }> = {}
  if (gone.size > 0) {
    for (const node of ctx.model.nodes.values()) {
      for (const decl of node.declarations) {
        if (decl.token.className && gone.has(decl.token.className) && decl.classRange) {
          patches.push({ from: decl.classRange.start, to: decl.classRange.end, insert: '' })
        }
      }
    }
    for (const ca of ctx.model.classAssignments) {
      const list = ca.className
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
      if (!list.some((c) => gone.has(c))) continue
      const keep = list.filter((c) => !gone.has(c))
      if (keep.length === 0) patches.push(buildDeleteStatementPatch(ctx, ca.stmtIndex))
      else {
        patches.push({
          from: ca.classNameRange.start,
          to: ca.classNameRange.end,
          insert: keep.join(',')
        })
      }
    }
    for (const node of ctx.model.nodes.values()) {
      if (node.classes.some((c) => gone.has(c))) {
        classChanges[node.id] = { exact: node.classes.filter((c) => !gone.has(c)) }
      }
    }
  }

  patches.sort((a, b) => a.from - b.from || a.to - b.to)
  return {
    ok: true,
    patches,
    expectation: {
      ...(Object.keys(styleChanges).length > 0 ? { styleChanges } : {}),
      ...(Object.keys(classChanges).length > 0 ? { classChanges } : {})
    }
  }
}
