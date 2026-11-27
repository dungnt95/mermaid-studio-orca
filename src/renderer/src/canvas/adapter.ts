export interface FlowVertexLike {
  id: string
  domId: string
  text?: string
}

export interface FlowEdgeLike {
  id?: string
  start: string
  end: string
  text?: string
  isUserDefinedId?: boolean
}

export interface FlowSubGraphLike {
  id: string
  title: string
  nodes: string[]
  metadata?: Record<string, unknown>
}

export interface LayoutNodeLike {
  id: string
  domId?: string
  isGroup?: boolean
  shape?: string
}

export interface LayoutEdgeLike {
  id: string
  start?: string
  end?: string
  isUserDefinedId?: boolean
}

export interface FlowDbLike {
  getVertices(): Map<string, FlowVertexLike> | Record<string, FlowVertexLike>
  getEdges(): FlowEdgeLike[]
  getSubGraphs(): FlowSubGraphLike[]
  getData?: () => {
    nodes: LayoutNodeLike[]
    edges: LayoutEdgeLike[]
  }
}

export interface UnlocatedItem {
  id: string
  index?: number
  reason: string
}

export interface LocateResult {
  diagramId: string
  nodes: Map<string, Element>
  edges: Map<string, Element>
  edgesByIndex: Map<number, Element>
  edgeLabels: Map<string, Element>
  edgeLabelsByIndex: Map<number, Element>
  clusters: Map<string, Element>
  unlocated: {
    nodes: UnlocatedItem[]
    edges: UnlocatedItem[]
    clusters: UnlocatedItem[]
  }
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
  cx: number
  cy: number
}

export interface PanzoomTransform {
  x: number
  y: number
  scale: number
}

function prefixDomId(diagramId: string, rawId: string): string {
  return diagramId ? `${diagramId}-${rawId}` : rawId
}

function iterVertices(
  raw: Map<string, FlowVertexLike> | Record<string, FlowVertexLike>
): Iterable<FlowVertexLike> {
  if (raw instanceof Map) {
    return raw.values()
  }
  return Object.values(raw)
}

/**
 * Maps Mermaid flowchart source node IDs, edge IDs/indices, edge labels, and subgraph IDs
 * back to their rendered SVG DOM elements within a single render pass.
 *
 * Uses Map-based attribute indexing (excluding `<defs>`) so arbitrary IDs containing
 * `-`, `_`, `.`, `:`, `/` and non-`.node` shape classes (`icon-shape`, `image-shape`,
 * `rough-node`) resolve reliably without CSS selector escaping issues.
 */
export function locate(svgRoot: SVGSVGElement, db: FlowDbLike, diagramId?: string): LocateResult {
  const resolvedDiagramId = diagramId ?? svgRoot.getAttribute('id') ?? ''

  const elById = new Map<string, Element>()
  for (const el of svgRoot.querySelectorAll('[id]')) {
    if (el.closest('defs')) continue
    const id = el.getAttribute('id')
    if (id && !elById.has(id)) {
      elById.set(id, el)
    }
  }

  const edgePathByDataId = new Map<string, Element>()
  for (const el of svgRoot.querySelectorAll(
    'path[data-edge="true"], .edgePaths path[data-id], path.flowchart-link[data-id]'
  )) {
    const dataId = el.getAttribute('data-id')
    if (dataId && !edgePathByDataId.has(dataId)) {
      edgePathByDataId.set(dataId, el)
    }
  }

  const edgeLabelByDataId = new Map<string, Element>()
  for (const labelGroup of svgRoot.querySelectorAll('.edgeLabels .edgeLabel')) {
    const inner = labelGroup.querySelector('.label[data-id], [data-id]')
    const dataId = inner?.getAttribute('data-id') ?? labelGroup.getAttribute('data-id')
    if (dataId && !edgeLabelByDataId.has(dataId)) {
      edgeLabelByDataId.set(dataId, labelGroup)
    }
  }

  const nodes = new Map<string, Element>()
  const edges = new Map<string, Element>()
  const edgesByIndex = new Map<number, Element>()
  const edgeLabels = new Map<string, Element>()
  const edgeLabelsByIndex = new Map<number, Element>()
  const clusters = new Map<string, Element>()
  const unlocated: LocateResult['unlocated'] = {
    nodes: [],
    edges: [],
    clusters: []
  }

  const subGraphs = db.getSubGraphs()
  const subGraphIds = new Set(subGraphs.map((sg) => sg.id))
  const data = typeof db.getData === 'function' ? db.getData() : null
  const layoutGroupIds = new Set<string>()

  if (data) {
    for (const n of data.nodes) {
      if (n.isGroup || n.shape === 'collapsedGroup') {
        layoutGroupIds.add(n.id)
      }
    }
  }

  // 1. Locate clusters (subgraphs)
  for (const sg of subGraphs) {
    const expectedId = prefixDomId(resolvedDiagramId, sg.id)
    const el = elById.get(expectedId)
    if (el) {
      clusters.set(sg.id, el)
    } else {
      const reason =
        data && !layoutGroupIds.has(sg.id)
          ? 'hidden_by_collapsed_ancestor'
          : 'missing_cluster_element'
      unlocated.clusters.push({ id: sg.id, reason })
    }
  }

  // 2. Locate nodes
  if (data) {
    for (const n of data.nodes) {
      if (n.isGroup || n.shape === 'collapsedGroup') {
        continue
      }
      const expectedDomId = prefixDomId(resolvedDiagramId, n.domId || n.id)
      const el = elById.get(expectedDomId)
      if (el) {
        nodes.set(n.id, el)
      } else {
        unlocated.nodes.push({ id: n.id, reason: `missing_node_element:${expectedDomId}` })
      }
    }

    for (const vertex of iterVertices(db.getVertices())) {
      if (nodes.has(vertex.id) || subGraphIds.has(vertex.id)) {
        continue
      }
      unlocated.nodes.push({ id: vertex.id, reason: 'hidden_by_collapsed_subgraph' })
    }
  } else {
    for (const vertex of iterVertices(db.getVertices())) {
      if (subGraphIds.has(vertex.id)) {
        continue
      }
      const expectedDomId = prefixDomId(resolvedDiagramId, vertex.domId)
      const el = elById.get(expectedDomId)
      if (el) {
        nodes.set(vertex.id, el)
      } else {
        unlocated.nodes.push({ id: vertex.id, reason: `missing_node_element:${expectedDomId}` })
      }
    }
  }

  // 3. Locate edges (by id and 0-based source index) and edge labels
  const rawEdges = db.getEdges()
  const layoutEdgeIds = data ? new Set(data.edges.map((e) => e.id)) : null

  for (let i = 0; i < rawEdges.length; i++) {
    const raw = rawEdges[i]
    const edgeId = raw.id ?? `L_${raw.start}_${raw.end}_${i}`
    const pathEl =
      edgePathByDataId.get(edgeId) ?? elById.get(prefixDomId(resolvedDiagramId, edgeId))
    if (pathEl) {
      edges.set(edgeId, pathEl)
      edgesByIndex.set(i, pathEl)
    } else {
      const reason =
        layoutEdgeIds && !layoutEdgeIds.has(edgeId)
          ? 'dropped_by_collapsed_subgraph'
          : `missing_edge_element:${edgeId}`
      unlocated.edges.push({ id: edgeId, index: i, reason })
    }

    const labelEl = edgeLabelByDataId.get(edgeId)
    if (labelEl) {
      edgeLabels.set(edgeId, labelEl)
      edgeLabelsByIndex.set(i, labelEl)
    }
  }

  return {
    diagramId: resolvedDiagramId,
    nodes,
    edges,
    edgesByIndex,
    edgeLabels,
    edgeLabelsByIndex,
    clusters,
    unlocated
  }
}

/**
 * Computes `el`'s bounding box in `container` (preview-viewport) coordinates.
 *
 * When `container` is the fixed `.preview-viewport` element and `el` lives inside
 * `.preview-stage` (transformed by `@panzoom/panzoom`), `getBoundingClientRect()`
 * already includes the panzoom CSS transform, so the returned coordinates are
 * directly usable for overlay positioning and viewport anchoring.
 */
export function bbox(el: Element, container: Element): Box {
  const elRect = el.getBoundingClientRect()
  const containerRect = container.getBoundingClientRect()
  const scrollLeft = container.scrollLeft ?? 0
  const scrollTop = container.scrollTop ?? 0
  const x = elRect.left - containerRect.left + scrollLeft
  const y = elRect.top - containerRect.top + scrollTop
  const width = elRect.width
  const height = elRect.height
  return {
    x,
    y,
    width,
    height,
    cx: x + width / 2,
    cy: y + height / 2
  }
}

/**
 * Projects an untransformed stage-local box into preview-viewport coordinates
 * under `@panzoom/panzoom`'s `scale(scale) translate(x, y)` CSS transform
 * with `transform-origin: center center`.
 */
export function projectBoxWithPanzoom(
  localBox: Box,
  viewportSize: { width: number; height: number },
  transform: PanzoomTransform
): Box {
  const originX = viewportSize.width / 2
  const originY = viewportSize.height / 2
  const x = originX + transform.scale * (localBox.x - originX + transform.x)
  const y = originY + transform.scale * (localBox.y - originY + transform.y)
  const width = localBox.width * transform.scale
  const height = localBox.height * transform.scale
  return {
    x,
    y,
    width,
    height,
    cx: x + width / 2,
    cy: y + height / 2
  }
}

/**
 * Inverse of `projectBoxWithPanzoom`: converts a preview-viewport box back into
 * untransformed stage-local coordinates under `scale(scale) translate(x, y)`.
 */
export function unprojectBoxFromPanzoom(
  viewportBox: Box,
  viewportSize: { width: number; height: number },
  transform: PanzoomTransform
): Box {
  const safeScale = transform.scale > 0 && Number.isFinite(transform.scale) ? transform.scale : 1
  const originX = viewportSize.width / 2
  const originY = viewportSize.height / 2
  const x = (viewportBox.x - originX) / safeScale + originX - transform.x
  const y = (viewportBox.y - originY) / safeScale + originY - transform.y
  const width = viewportBox.width / safeScale
  const height = viewportBox.height / safeScale
  return {
    x,
    y,
    width,
    height,
    cx: x + width / 2,
    cy: y + height / 2
  }
}

/**
 * Computes the `@panzoom/panzoom` pan delta `(dx, dy)` needed after a re-render
 * to keep an anchored node's bbox center at its previous screen position.
 *
 * Because panzoom applies `scale(s) translate(tx, ty)`, a pan delta `(dx, dy)`
 * shifts screen coordinates by `(s * dx, s * dy)`, so the screen-space delta
 * is divided by `scale`.
 */
export function computeAnchorPanDelta(
  beforeCenter: { cx: number; cy: number },
  afterCenter: { cx: number; cy: number },
  scale: number
): { dx: number; dy: number } {
  const safeScale = scale > 0 && Number.isFinite(scale) ? scale : 1
  return {
    dx: (beforeCenter.cx - afterCenter.cx) / safeScale,
    dy: (beforeCenter.cy - afterCenter.cy) / safeScale
  }
}

function projectSvgPointToContainer(
  pt: { x: number; y: number },
  ctm: DOMMatrix,
  containerRect: DOMRect,
  scrollLeft: number,
  scrollTop: number
): { x: number; y: number } {
  const screenX = pt.x * ctm.a + pt.y * ctm.c + ctm.e
  const screenY = pt.x * ctm.b + pt.y * ctm.d + ctm.f
  return {
    x: screenX - containerRect.left + scrollLeft,
    y: screenY - containerRect.top + scrollTop
  }
}

/**
 * Finds the visual midpoint of an SVG edge `<path>` in `container` coordinates,
 * falling back to `bbox(pathEl, container)` center in headless environments without
 * `SVGGeometryElement.getTotalLength` / `getScreenCTM`.
 */
export function edgeMidpoint(pathEl: Element, container: Element): { x: number; y: number } {
  const geom = pathEl as Partial<SVGGeometryElement>
  if (
    typeof geom.getTotalLength === 'function' &&
    typeof geom.getPointAtLength === 'function' &&
    typeof geom.getScreenCTM === 'function'
  ) {
    try {
      const len = geom.getTotalLength()
      const ctm = geom.getScreenCTM()
      if (len > 0 && ctm) {
        const pt = geom.getPointAtLength(len / 2)
        const containerRect = container.getBoundingClientRect()
        const scrollLeft = container.scrollLeft ?? 0
        const scrollTop = container.scrollTop ?? 0
        return projectSvgPointToContainer(pt, ctm, containerRect, scrollLeft, scrollTop)
      }
    } catch {
      // Fallback below
    }
  }
  const box = bbox(pathEl, container)
  return { x: box.cx, y: box.cy }
}

/**
 * Samples points along an SVG edge `<path>` in `container` coordinates so the
 * overlay can render accurate hit targets and highlight strokes along curved paths.
 */
export function sampleEdgePathPoints(
  pathEl: Element,
  container: Element,
  steps = 16
): Array<{ x: number; y: number }> {
  const geom = pathEl as Partial<SVGGeometryElement>
  if (
    typeof geom.getTotalLength !== 'function' ||
    typeof geom.getPointAtLength !== 'function' ||
    typeof geom.getScreenCTM !== 'function'
  ) {
    return []
  }

  try {
    const len = geom.getTotalLength()
    const ctm = geom.getScreenCTM()
    if (!(len > 0) || !ctm) return []

    const containerRect = container.getBoundingClientRect()
    const scrollLeft = container.scrollLeft ?? 0
    const scrollTop = container.scrollTop ?? 0
    const count = Math.max(2, steps)
    const points: Array<{ x: number; y: number }> = []
    for (let i = 0; i <= count; i++) {
      const pt = geom.getPointAtLength((len * i) / count)
      points.push(projectSvgPointToContainer(pt, ctm, containerRect, scrollLeft, scrollTop))
    }
    return points
  } catch {
    return []
  }
}
