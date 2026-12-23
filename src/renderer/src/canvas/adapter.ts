import type { ExtractedFlowDb } from '../../../core/flow'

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

/**
 * Maps source entities to the v13 SVG, using data-id instead of CSS-escaped selectors.
 * Edge groups contain both the actual stroke and arrowhead paths; use the stroke only.
 */
export function locate(
  svgRoot: SVGSVGElement,
  db: ExtractedFlowDb,
  diagramId?: string
): LocateResult {
  const resolvedDiagramId = diagramId ?? svgRoot.getAttribute('id') ?? ''
  const nodeElements = new Map<string, Element>()
  const clusterElements = new Map<string, Element>()
  const edgeElements = new Map<string, Element>()
  const labelElements = new Map<string, Element>()

  for (const el of svgRoot.querySelectorAll('[data-id]')) {
    if (el.closest('defs')) continue
    const id = el.getAttribute('data-id')
    if (!id) continue
    if (el.matches('.nodes > [data-id]')) nodeElements.set(id, el)
    else if (el.matches('.cluster[data-id]')) clusterElements.set(id, el)
    else if (el.matches('.edgeLabels .edgeLabel[data-id]')) labelElements.set(id, el)
    else if (el.matches('.edgePaths .edge[data-id]')) {
      const path = el.querySelector('path:not(.marker)')
      if (path) edgeElements.set(id, path)
    }
  }

  const nodes = new Map<string, Element>()
  const edges = new Map<string, Element>()
  const edgesByIndex = new Map<number, Element>()
  const edgeLabels = new Map<string, Element>()
  const edgeLabelsByIndex = new Map<number, Element>()
  const clusters = new Map<string, Element>()
  const unlocated: LocateResult['unlocated'] = { nodes: [], edges: [], clusters: [] }

  for (const sg of db.subgraphs) {
    const el = clusterElements.get(sg.id) ?? nodeElements.get(sg.id)
    if (el) clusters.set(sg.id, el)
    else unlocated.clusters.push({ id: sg.id, reason: 'missing_cluster_element' })
  }
  const subgraphIds = new Set(db.subgraphs.map((sg) => sg.id))
  for (const id of db.vertexIds) {
    if (subgraphIds.has(id)) continue
    const el = nodeElements.get(id)
    if (el) nodes.set(id, el)
    else unlocated.nodes.push({ id, reason: 'missing_node_element' })
  }
  for (const edge of db.edges) {
    const id = edge.id ?? `L_${edge.start}_${edge.end}_${edge.index}`
    const path = edgeElements.get(id)
    if (path) {
      edges.set(id, path)
      edgesByIndex.set(edge.index, path)
    } else {
      unlocated.edges.push({ id, index: edge.index, reason: 'missing_edge_element' })
    }
    const label = labelElements.get(id)
    if (label) {
      edgeLabels.set(id, label)
      edgeLabelsByIndex.set(edge.index, label)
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
