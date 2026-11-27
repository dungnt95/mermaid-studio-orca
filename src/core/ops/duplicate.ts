import type { Statement } from '../flow'
import {
  buildInsertAfterPatch,
  computeSubgraphScopes,
  detectLineEnding,
  formatNodeLabel,
  getStatementIndent,
  nextNodeId
} from './shared'
import type { NodeShape, OpContext, OpResult } from './types'

interface BracketSpec {
  open: string
  close: string
  canonical: string
}

const SHAPE_BRACKETS: Record<NodeShape, BracketSpec> = {
  rect: { open: '[', close: ']', canonical: 'rect' },
  round: { open: '(', close: ')', canonical: 'rounded' },
  stadium: { open: '([', close: '])', canonical: 'stadium' },
  subroutine: { open: '[[', close: ']]', canonical: 'subroutine' },
  cylinder: { open: '[(', close: ')]', canonical: 'cylinder' },
  circle: { open: '((', close: '))', canonical: 'circle' },
  'double-circle': { open: '(((', close: ')))', canonical: 'doublecircle' },
  diamond: { open: '{', close: '}', canonical: 'diamond' },
  hexagon: { open: '{{', close: '}}', canonical: 'hexagon' },
  parallelogram: { open: '[/', close: '/]', canonical: 'lean_right' },
  'parallelogram-alt': { open: '[\\', close: '\\]', canonical: 'lean_left' },
  trapezoid: { open: '[/', close: '\\]', canonical: 'trapezoid' },
  'trapezoid-alt': { open: '[\\', close: '/]', canonical: 'inv_trapezoid' },
  asymmetric: { open: '>', close: ']', canonical: 'odd' }
}

const DB_SHAPE_TO_NODE_SHAPE: Record<string, NodeShape> = {
  square: 'rect',
  rect: 'rect',
  round: 'round',
  rounded: 'round',
  stadium: 'stadium',
  pill: 'stadium',
  subroutine: 'subroutine',
  subprocess: 'subroutine',
  cylinder: 'cylinder',
  cyl: 'cylinder',
  circle: 'circle',
  circ: 'circle',
  doublecircle: 'double-circle',
  'dbl-circ': 'double-circle',
  diamond: 'diamond',
  decision: 'diamond',
  question: 'diamond',
  hexagon: 'hexagon',
  hex: 'hexagon',
  lean_right: 'parallelogram',
  'lean-r': 'parallelogram',
  lean_left: 'parallelogram-alt',
  'lean-l': 'parallelogram-alt',
  trapezoid: 'trapezoid',
  'trap-b': 'trapezoid',
  inv_trapezoid: 'trapezoid-alt',
  'trap-t': 'trapezoid-alt',
  odd: 'asymmetric',
  flag: 'asymmetric'
}

function formatYamlValue(val: string): string {
  if (val.length === 0) return '""'
  if (/^[A-Za-z0-9_.-]+$/.test(val) && val !== 'true' && val !== 'false' && val !== 'null') {
    return val
  }
  const escaped = val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '<br/>')
  return `"${escaped}"`
}

function formatMetadataBlock(entries: Record<string, string>): string {
  const parts: string[] = []
  for (const [k, v] of Object.entries(entries)) {
    const formatted =
      v === 'true' || v === 'false' || /^-?\d+(\.\d+)?$/.test(v) ? v : formatYamlValue(v)
    parts.push(`${k}: ${formatted}`)
  }
  return `@{ ${parts.join(', ')} }`
}

function statementMentionsNode(stmt: Statement, id: string): boolean {
  switch (stmt.kind) {
    case 'nodeDecl':
      return stmt.nodes.some((n) => n.id === id)
    case 'edgeChain':
      return stmt.groups.some((g) => g.some((n) => n.id === id))
    case 'class':
      return stmt.nodeIds.includes(id)
    case 'style':
      return stmt.targetId === id
    case 'click':
      return stmt.nodeIds.includes(id)
    default:
      return false
  }
}

/**
 * Duplicate an existing node: allocates a new `N#` id, copies its effective shape, label,
 * `:::class`, `@{}` metadata, and `style <id> ...` statements (without edges),
 * and inserts right after the source's last related statement in the same subgraph scope.
 */
export function duplicateNode(ctx: OpContext, args: { id: string }): OpResult {
  const node = ctx.model.nodes.get(args.id)
  if (!node) {
    return { ok: false, reason: `Node "${args.id}" not found` }
  }

  const newId = nextNodeId(ctx)

  // Merge all @{...} metadata entries in declaration order
  const mergedMeta: Record<string, string> = {}
  let hasAnyMeta = false
  for (const decl of node.declarations) {
    if (decl.token.metadata) {
      hasAnyMeta = true
      for (const [k, v] of Object.entries(decl.token.metadata.entries)) {
        mergedMeta[k] = v
      }
    }
  }

  const bracketShapeKey = DB_SHAPE_TO_NODE_SHAPE[node.shape]
  const bracketSpec = bracketShapeKey ? SHAPE_BRACKETS[bracketShapeKey] : undefined
  const isV11MetaShape = node.shape !== 'default' && bracketSpec === undefined

  let nodeDeclStr: string
  let expectedShape: string | undefined

  if (isV11MetaShape || (hasAnyMeta && mergedMeta.shape !== undefined)) {
    const metaOut: Record<string, string> = { ...mergedMeta }
    if (node.shape !== 'default' && metaOut.shape === undefined) {
      metaOut.shape = node.shape
    }
    metaOut.label = node.label
    nodeDeclStr = `${newId}${formatMetadataBlock(metaOut)}`
    expectedShape = metaOut.shape ?? node.shape
  } else {
    const spec = bracketSpec ?? SHAPE_BRACKETS.rect
    const formattedLabel = formatNodeLabel(node.label)
    nodeDeclStr = `${newId}${spec.open}${formattedLabel}${spec.close}`
    expectedShape = spec.canonical
    if (hasAnyMeta) {
      const extraMeta: Record<string, string> = {}
      for (const [k, v] of Object.entries(mergedMeta)) {
        if (k !== 'shape' && k !== 'label') {
          extraMeta[k] = v
        }
      }
      if (Object.keys(extraMeta).length > 0) {
        nodeDeclStr += formatMetadataBlock(extraMeta)
      }
    }
  }

  // Collect explicit classes (ignoring implicit 'clickable' from click statements unless explicitly assigned)
  const hasExplicitClickable =
    node.declarations.some((d) => d.token.className === 'clickable') ||
    ctx.model.classAssignments.some(
      (ca) => ca.className === 'clickable' && ca.nodeIds.includes(args.id)
    )

  const uniqueClasses: string[] = []
  const seenClasses = new Set<string>()
  for (const cls of node.classes) {
    if (cls === 'clickable' && !hasExplicitClickable) continue
    if (!seenClasses.has(cls)) {
      seenClasses.add(cls)
      uniqueClasses.push(cls)
    }
  }

  // mermaid 12.3.0 rejects `:::cls` after an `@{...}` block, so metadata-bearing
  // declarations get their classes via standalone `class` statements.
  const hasMetadataBlock = nodeDeclStr.includes('@{')
  const inlineClassCount = hasMetadataBlock ? 0 : Math.min(1, uniqueClasses.length)
  if (inlineClassCount > 0) {
    nodeDeclStr += `:::${uniqueClasses[0]}`
  }

  const extraLines: string[] = []
  for (let i = inlineClassCount; i < uniqueClasses.length; i++) {
    extraLines.push(`class ${newId} ${uniqueClasses[i]}`)
  }

  const matchingStyles = ctx.model.styles.filter((s) => s.targetId === args.id)
  for (const st of matchingStyles) {
    extraLines.push(`style ${newId} ${st.styles}`)
  }

  // Find last related statement in the same subgraph scope as the source node
  const scopes = computeSubgraphScopes(ctx.statements)
  const anchorStmtIndex =
    node.declarations.length > 0
      ? node.declarations[0].stmtIndex
      : matchingStyles.length > 0
        ? matchingStyles[0].stmtIndex
        : ctx.statements.length - 1
  const targetScope = scopes[anchorStmtIndex] ?? []
  let lastRelatedIdx = -1
  for (let i = 0; i < ctx.statements.length; i++) {
    if (
      scopes[i].length === targetScope.length &&
      scopes[i].every((v, idx) => v === targetScope[idx]) &&
      statementMentionsNode(ctx.statements[i], args.id)
    ) {
      lastRelatedIdx = i
    }
  }
  if (lastRelatedIdx === -1) {
    lastRelatedIdx = anchorStmtIndex
  }

  const eol = detectLineEnding(ctx.text)
  const indent = getStatementIndent(ctx, lastRelatedIdx)
  const body = [nodeDeclStr, ...extraLines].join(`${eol}${indent}`)
  const patch = buildInsertAfterPatch(ctx, lastRelatedIdx, body, indent)

  return {
    ok: true,
    patches: [patch],
    expectation: {
      addedNodes: [newId],
      labelChanges: { [newId]: node.label },
      ...(expectedShape && expectedShape !== 'default'
        ? { shapeChanges: { [newId]: expectedShape } }
        : {}),
      ...(uniqueClasses.length > 0 ? { classChanges: { [newId]: uniqueClasses } } : {}),
      ...(matchingStyles.length > 0
        ? {
            styleChanges: {
              [newId]: matchingStyles.flatMap((s) =>
                s.styles
                  .split(',')
                  .map((d) => d.trim())
                  .filter(Boolean)
              )
            }
          }
        : {})
    },
    selection: { nodes: [newId] }
  }
}
