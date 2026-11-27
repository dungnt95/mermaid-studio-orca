import { StateEffect, StateField, Transaction, type Extension } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view'
import type { FlowModel, NodeDeclarationRef, Statement, TextRange } from '../../../core/flow'

export interface CanvasSelection {
  nodes: string[]
  edges: number[]
  /** Selected subgraph (cluster) ids; omitted when empty. */
  clusters?: string[]
}

export interface SourceRange {
  from: number
  to: number
  kind: 'node' | 'edge' | 'cluster'
  nodeId?: string
  edgeIndex?: number
  clusterId?: string
}

export const EMPTY_SELECTION: CanvasSelection = {
  nodes: [],
  edges: []
}

export function normalizeSelection(sel: CanvasSelection): CanvasSelection {
  const nodes: string[] = []
  const seenNodes = new Set<string>()
  for (const id of sel.nodes) {
    if (!seenNodes.has(id)) {
      seenNodes.add(id)
      nodes.push(id)
    }
  }

  const edges: number[] = []
  const seenEdges = new Set<number>()
  for (const idx of sel.edges) {
    if (Number.isInteger(idx) && idx >= 0 && !seenEdges.has(idx)) {
      seenEdges.add(idx)
      edges.push(idx)
    }
  }

  const clusters: string[] = []
  const seenClusters = new Set<string>()
  for (const id of sel.clusters ?? []) {
    if (!seenClusters.has(id)) {
      seenClusters.add(id)
      clusters.push(id)
    }
  }

  return clusters.length > 0 ? { nodes, edges, clusters } : { nodes, edges }
}

export function selectionsEqual(a: CanvasSelection, b: CanvasSelection): boolean {
  const ac = a.clusters ?? []
  const bc = b.clusters ?? []
  if (
    a.nodes.length !== b.nodes.length ||
    a.edges.length !== b.edges.length ||
    ac.length !== bc.length
  ) {
    return false
  }
  for (let i = 0; i < ac.length; i++) {
    if (ac[i] !== bc[i]) return false
  }
  for (let i = 0; i < a.nodes.length; i++) {
    if (a.nodes[i] !== b.nodes[i]) return false
  }
  for (let i = 0; i < a.edges.length; i++) {
    if (a.edges[i] !== b.edges[i]) return false
  }
  return true
}

function pickPrimaryDeclaration(
  declarations: readonly NodeDeclarationRef[]
): NodeDeclarationRef | null {
  if (declarations.length === 0) return null
  for (let i = declarations.length - 1; i >= 0; i--) {
    const d = declarations[i]
    if (d.labelRange || d.shapeToken || d.classRange || d.metadataRange) {
      return d
    }
  }
  return declarations[0]
}

/**
 * Maps a canvas selection (`nodes` and `edges`) to source character ranges in the
 * diagram text for highlighting in CodeMirror.
 */
export function selectionToRanges(
  model: FlowModel,
  sel: CanvasSelection,
  options?: { statements?: readonly Statement[] }
): SourceRange[] {
  const ranges: SourceRange[] = []
  const norm = normalizeSelection(sel)

  for (const nodeId of norm.nodes) {
    const node = model.nodes.get(nodeId)
    if (!node) continue

    const primary = pickPrimaryDeclaration(node.declarations)
    if (primary) {
      let from = primary.token.range.start
      let to = primary.token.range.end
      const stmt = options?.statements?.[primary.stmtIndex]
      if (stmt && stmt.kind === 'nodeDecl' && stmt.nodes.length === 1) {
        from = stmt.bodyStart
        to = stmt.bodyEnd
      }
      if (to > from) {
        ranges.push({ from, to, kind: 'node', nodeId })
        continue
      }
    }

    const styleRef = model.styles.find((s) => s.targetId === nodeId)
    if (styleRef) {
      ranges.push({
        from: styleRef.targetIdRange.start,
        to: styleRef.stylesRange.end,
        kind: 'node',
        nodeId
      })
      continue
    }

    for (const ca of model.classAssignments) {
      const idx = ca.nodeIds.indexOf(nodeId)
      if (idx >= 0 && ca.nodeIdRanges[idx]) {
        const r = ca.nodeIdRanges[idx]
        ranges.push({ from: r.start, to: r.end, kind: 'node', nodeId })
        break
      }
    }
  }

  for (const edgeIndex of norm.edges) {
    const edge = model.edges[edgeIndex]
    if (!edge) continue

    const from = edge.labelRange
      ? Math.min(edge.connector.range.start, edge.labelRange.start)
      : edge.connector.range.start
    const to = edge.labelRange
      ? Math.max(edge.connector.range.end, edge.labelRange.end)
      : edge.connector.range.end
    if (to > from) {
      ranges.push({ from, to, kind: 'edge', edgeIndex })
    }
  }

  for (const clusterId of norm.clusters ?? []) {
    const sg = model.subgraphs.find((s) => s.id === clusterId)
    if (!sg) continue
    const stmts = options?.statements
    const startStmt = stmts?.[sg.startStmtIndex]
    let from: number
    let to: number
    if (stmts && startStmt) {
      const endStmt = sg.endStmtIndex !== undefined ? stmts[sg.endStmtIndex] : stmts.at(-1)
      from = startStmt.bodyStart
      to = (endStmt ?? startStmt).bodyEnd
    } else {
      const spans = [sg.idRange, sg.titleRange].filter((r): r is TextRange => Boolean(r))
      if (spans.length === 0) continue
      from = Math.min(...spans.map((r) => r.start))
      to = Math.max(...spans.map((r) => r.end))
    }
    if (to > from) {
      ranges.push({ from, to, kind: 'cluster', clusterId })
    }
  }

  return ranges.sort((a, b) => a.from - b.from || a.to - b.to)
}

function rangeMatches(range: TextRange, posOrRange: number | TextRange): boolean {
  if (typeof posOrRange === 'number') {
    return posOrRange >= range.start && posOrRange <= range.end
  }
  return posOrRange.start <= range.end && range.start <= posOrRange.end
}

/**
 * Maps a CodeMirror cursor offset (or selection range) to the corresponding
 * canvas node(s) / edge(s) in `model`.
 */
export function rangeToSelection(
  model: FlowModel,
  posOrRange: number | TextRange,
  statements?: readonly Statement[]
): CanvasSelection {
  const nodes: string[] = []
  const edges: number[] = []

  for (const node of model.nodes.values()) {
    for (const decl of node.declarations) {
      if (rangeMatches(decl.token.range, posOrRange)) {
        nodes.push(node.id)
        break
      }
    }
  }

  if (nodes.length > 0) {
    return normalizeSelection({ nodes, edges })
  }

  for (const edge of model.edges) {
    const edgeSpan: TextRange = {
      start: edge.labelRange
        ? Math.min(edge.connector.range.start, edge.labelRange.start)
        : edge.connector.range.start,
      end: edge.labelRange
        ? Math.max(edge.connector.range.end, edge.labelRange.end)
        : edge.connector.range.end
    }
    if (rangeMatches(edgeSpan, posOrRange)) {
      edges.push(edge.index)
    }
  }

  if (edges.length > 0) {
    return normalizeSelection({ nodes, edges })
  }

  for (const ca of model.classAssignments) {
    for (let i = 0; i < ca.nodeIdRanges.length; i++) {
      if (rangeMatches(ca.nodeIdRanges[i], posOrRange) && ca.nodeIds[i]) {
        nodes.push(ca.nodeIds[i])
      }
    }
  }

  for (const st of model.styles) {
    if (rangeMatches(st.targetIdRange, posOrRange) || rangeMatches(st.stylesRange, posOrRange)) {
      nodes.push(st.targetId)
    }
  }

  for (const ls of model.linkStyles) {
    if (
      !ls.isDefault &&
      (rangeMatches(ls.targetRange, posOrRange) ||
        (ls.stylesRange && rangeMatches(ls.stylesRange, posOrRange)))
    ) {
      for (const idx of ls.indices) {
        if (model.edges[idx]) {
          edges.push(idx)
        }
      }
    }
  }

  if (statements) {
    if (nodes.length === 0 && edges.length === 0) {
      const clusters: string[] = []
      for (const sg of model.subgraphs) {
        const blockStmts = [statements[sg.startStmtIndex]]
        if (sg.endStmtIndex !== undefined) blockStmts.push(statements[sg.endStmtIndex])
        const hit = blockStmts.some((stmt) => {
          if (!stmt) return false
          return typeof posOrRange === 'number'
            ? posOrRange >= stmt.start && posOrRange < stmt.end
            : posOrRange.start < stmt.end && stmt.start < posOrRange.end
        })
        if (hit) clusters.push(sg.id)
      }
      if (clusters.length > 0) {
        return normalizeSelection({ nodes, edges, clusters })
      }
    }
    for (const stmt of statements) {
      const matchesStmt =
        typeof posOrRange === 'number'
          ? posOrRange >= stmt.start && posOrRange < stmt.end
          : posOrRange.start < stmt.end && stmt.start < posOrRange.end
      if (!matchesStmt) continue
      if (stmt.kind === 'nodeDecl' && stmt.nodes.length === 1) {
        nodes.push(stmt.nodes[0].id)
        break
      }
    }
  }

  return normalizeSelection({ nodes, edges })
}

export const setCanvasHighlightedRanges =
  StateEffect.define<readonly { from: number; to: number }[]>()

const canvasHighlightDecoration = Decoration.mark({ class: 'cm-canvas-highlight' })

export const canvasHighlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none
  },
  update(decorations, tr) {
    let next = decorations.map(tr.changes)
    for (const effect of tr.effects) {
      if (effect.is(setCanvasHighlightedRanges)) {
        const docLen = tr.state.doc.length
        const marks = effect.value
          .map((r) => ({
            from: Math.max(0, Math.min(docLen, r.from)),
            to: Math.max(0, Math.min(docLen, r.to))
          }))
          .filter((r) => r.to > r.from)
          .sort((a, b) => a.from - b.from || a.to - b.to)
          .map((r) => canvasHighlightDecoration.range(r.from, r.to))
        next = Decoration.set(marks, true)
      }
    }
    return next
  },
  provide: (field) => EditorView.decorations.from(field)
})

const canvasHighlightTheme = EditorView.baseTheme({
  '.cm-canvas-highlight': {
    backgroundColor: 'var(--bg-selected)',
    borderRadius: '3px',
    boxShadow: 'inset 0 0 0 1px rgba(0, 122, 255, 0.35)'
  }
})

/** CodeMirror 6 extension that renders highlights for canvas-selected ranges. */
export function canvasHighlightExtension(): Extension {
  return [canvasHighlightField, canvasHighlightTheme]
}

/** Updates CodeMirror's canvas highlight decorations without polluting undo history. */
export function dispatchCanvasHighlight(
  view: EditorView,
  ranges: readonly { from: number; to: number }[]
): void {
  view.dispatch({
    effects: setCanvasHighlightedRanges.of(ranges),
    annotations: Transaction.addToHistory.of(false)
  })
}
