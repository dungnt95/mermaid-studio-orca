import type {
  InternalHelpers,
  LayoutData,
  LayoutLoaderDefinition,
  Mermaid,
  SVG,
  SVGGroup
} from 'mermaid'

export const STUDIO_FIXED_LAYOUT = 'studio-fixed' as const
export const DEFAULT_DIAGRAM_KEY = '__default__' as const

export interface NodePosition {
  x: number
  y: number
  /** Custom size from the resize handles (both set together; absent = natural size). */
  w?: number
  h?: number
}

export type PositionMap = Record<string, NodePosition>

export interface LayoutPositionsInput {
  /** Explicit node positions (e.g. from sidecar or drag state) keyed by Mermaid source node id. */
  positions: PositionMap
  /** Optional dagre-seeded positions used to place unpositioned nodes relative to dagre layout. */
  seedPositions?: PositionMap
  /** Curve style for single (non-parallel) edges. Defaults to `'linear'` (straight clipped lines). */
  edgeCurve?: 'linear' | 'basis'
}

export interface RenderTelemetry {
  layoutName: 'studio-fixed'
  diagramId?: string
  diagramType?: string
  nodeCount: number
  clusterCount: number
  edgeCount: number
  usedOverrideIds: string[]
  usedSeedIds: string[]
  usedFallbackIds: string[]
  helpersUsed: string[]
  warnings: string[]
  durationMs: number
}

export interface DiagramDbLike {
  getVertices?: () =>
    Map<string, { domId?: string }> | Record<string, { domId?: string }> | undefined
  lookUpDomId?: (id: string) => string
}

type LayoutNode = LayoutData['nodes'][number]
type LayoutEdge = LayoutData['edges'][number] & {
  startLabelLeft?: string
  endLabelRight?: string
  toCluster?: string
  fromCluster?: string
}
type NonClusterLayoutNode = Extract<LayoutNode, { isGroup: false }>
type ClusterLayoutNode = Extract<LayoutNode, { isGroup: true }>
type NodeElement = SVGGroup

interface StoredRenderConfig {
  positions: PositionMap
  seedPositions: PositionMap
  edgeCurve: 'linear' | 'basis'
}

const registeredMermaids = new WeakSet<object>()
/**
 * Module-level per-render position store keyed by `diagramKey` (which MUST match the
 * `id` argument passed to `mermaid.render(diagramKey, text)`, surfaced as `data4Layout.diagramId`).
 */
const layoutConfigByDiagramKey = new Map<string, StoredRenderConfig>()
let lastTelemetry: RenderTelemetry | null = null

function clonePositionMap(positions: PositionMap | undefined): PositionMap {
  const out: PositionMap = {}
  if (!positions) return out
  for (const [id, pos] of Object.entries(positions)) {
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      out[id] =
        pos.w && pos.h && pos.w > 0 && pos.h > 0
          ? { x: pos.x, y: pos.y, w: pos.w, h: pos.h }
          : { x: pos.x, y: pos.y }
    }
  }
  return out
}

function isLayoutPositionsInput(
  value: PositionMap | LayoutPositionsInput
): value is LayoutPositionsInput {
  if (typeof value !== 'object' || value === null || !('positions' in value)) {
    return false
  }
  const pos = value.positions
  return typeof pos === 'object' && pos !== null && !('x' in pos)
}

/**
 * Stores node positions (and optional dagre seed positions) for a specific render key.
 * Pass the same `diagramKey` as the `id` argument to `mermaid.render(diagramKey, code)`.
 */
export function setLayoutPositions(
  diagramKey: string,
  positions: PositionMap | LayoutPositionsInput
): void {
  const existing = layoutConfigByDiagramKey.get(diagramKey)
  if (isLayoutPositionsInput(positions)) {
    layoutConfigByDiagramKey.set(diagramKey, {
      positions: clonePositionMap(positions.positions),
      seedPositions:
        positions.seedPositions !== undefined
          ? clonePositionMap(positions.seedPositions)
          : (existing?.seedPositions ?? {}),
      edgeCurve: positions.edgeCurve ?? existing?.edgeCurve ?? 'linear'
    })
    return
  }

  layoutConfigByDiagramKey.set(diagramKey, {
    positions: clonePositionMap(positions),
    seedPositions: existing?.seedPositions ?? {},
    edgeCurve: existing?.edgeCurve ?? 'linear'
  })
}

export function setSeedPositions(diagramKey: string, seedPositions: PositionMap): void {
  const existing = layoutConfigByDiagramKey.get(diagramKey)
  layoutConfigByDiagramKey.set(diagramKey, {
    positions: existing?.positions ?? {},
    seedPositions: clonePositionMap(seedPositions),
    edgeCurve: existing?.edgeCurve ?? 'linear'
  })
}

export function getLayoutPositions(diagramKey: string): LayoutPositionsInput | undefined {
  const entry = layoutConfigByDiagramKey.get(diagramKey)
  if (!entry) return undefined
  return {
    positions: clonePositionMap(entry.positions),
    seedPositions: clonePositionMap(entry.seedPositions),
    edgeCurve: entry.edgeCurve
  }
}

export function clearLayoutPositions(diagramKey?: string): void {
  if (diagramKey !== undefined) {
    layoutConfigByDiagramKey.delete(diagramKey)
    return
  }
  layoutConfigByDiagramKey.clear()
}

export function getLastRenderTelemetry(): RenderTelemetry | null {
  return lastTelemetry
}

function resolveNodeDir(
  node: LayoutNode,
  nodeById: Map<string, LayoutNode>,
  diagramDir?: string
): string | undefined {
  let current: LayoutNode | undefined = node
  const seen = new Set<string>()
  while (current) {
    if (current.dir) return current.dir
    if (!current.parentId || seen.has(current.parentId)) break
    seen.add(current.parentId)
    current = nodeById.get(current.parentId)
  }
  return diagramDir
}

function hasAnyEdgeLabel(edge: LayoutEdge): boolean {
  return Boolean(
    edge.label ||
    edge.startLabelLeft ||
    edge.startLabelRight ||
    edge.endLabelLeft ||
    edge.endLabelRight
  )
}

function getSubGraphTitleTotalMargin(helpers: InternalHelpers): number {
  const cfg = helpers.getConfig()
  const top = cfg?.flowchart?.subGraphTitleMargin?.top ?? 0
  const bottom = cfg?.flowchart?.subGraphTitleMargin?.bottom ?? 0
  return top + bottom
}

function finitePoint(pt: unknown, fallback: NodePosition): NodePosition {
  if (pt && typeof pt === 'object' && 'x' in pt && 'y' in pt) {
    const x = pt.x
    const y = pt.y
    if (
      typeof x === 'number' &&
      Number.isFinite(x) &&
      typeof y === 'number' &&
      Number.isFinite(y)
    ) {
      return { x, y }
    }
  }
  return fallback
}

function overlapsExisting(
  candidate: NodePosition,
  width: number,
  height: number,
  placed: Array<{ x: number; y: number; width: number; height: number }>,
  gap = 12
): boolean {
  for (const box of placed) {
    const overlapX = Math.abs(candidate.x - box.x) < (width + box.width) / 2 + gap
    const overlapY = Math.abs(candidate.y - box.y) < (height + box.height) / 2 + gap
    if (overlapX && overlapY) return true
  }
  return false
}

function nudgeOutOfOverlap(
  candidate: NodePosition,
  width: number,
  height: number,
  placed: Array<{ x: number; y: number; width: number; height: number }>
): NodePosition {
  if (!overlapsExisting(candidate, width, height, placed)) return candidate
  const stepY = Math.max(height + 36, 90)
  const stepX = Math.max(width + 48, 140)
  for (let ring = 1; ring <= 12; ring++) {
    const trials: NodePosition[] = [
      { x: candidate.x, y: candidate.y + ring * stepY },
      { x: candidate.x + ring * stepX, y: candidate.y },
      { x: candidate.x, y: candidate.y - ring * stepY },
      { x: candidate.x - ring * stepX, y: candidate.y }
    ]
    for (const pt of trials) {
      if (!overlapsExisting(pt, width, height, placed)) return pt
    }
  }
  return candidate
}

export interface NodeResolutionInput {
  id: string
  width?: number
  height?: number
}

export interface EdgeResolutionInput {
  start?: string
  end?: string
  source?: string
  target?: string
  isLayoutOnly?: boolean
}

export interface ResolvedNodePositions {
  positions: PositionMap
  usedOverrideIds: string[]
  usedSeedIds: string[]
  usedFallbackIds: string[]
}

/**
 * Resolves final coordinates for all regular nodes:
 * 1. Explicit `overridePositions` are kept verbatim.
 * 2. Unpositioned nodes with a dagre seed are placed **relative to seeded dagre positions**:
 *    via BFS delta propagation (`placed[neighbor] - seed[neighbor]`) from connected anchored
 *    neighbors, or global centroid delta for disconnected nodes (preserving relative dagre geometry).
 * 3. Unpositioned nodes without a dagre seed are placed near an already-placed neighbor or on a
 *    deterministic non-overlapping grid.
 */
export function resolveNodePositions(
  nodes: readonly NodeResolutionInput[],
  edges: readonly EdgeResolutionInput[],
  overridePositions: PositionMap,
  seedPositions: PositionMap
): ResolvedNodePositions {
  const result: PositionMap = {}
  const usedOverrideIds: string[] = []
  const usedSeedIds: string[] = []
  const usedFallbackIds: string[] = []

  const nodeSizeById = new Map<string, { width: number; height: number }>()
  const adj = new Map<string, Set<string>>()
  for (const n of nodes) {
    nodeSizeById.set(n.id, { width: n.width ?? 100, height: n.height ?? 44 })
    adj.set(n.id, new Set())
  }
  for (const e of edges) {
    if (e.isLayoutOnly) continue
    const a = e.start ?? e.source
    const b = e.end ?? e.target
    if (a && b && a !== b && adj.has(a) && adj.has(b)) {
      adj.get(a)!.add(b)
      adj.get(b)!.add(a)
    }
  }

  const placedBoxes: Array<{ x: number; y: number; width: number; height: number }> = []
  // Track effective delta (placed - seed) per node that has a known seed coordinate
  const deltaById = new Map<string, NodePosition>()
  const queue: string[] = []

  for (const n of nodes) {
    const ov = overridePositions[n.id]
    if (ov && Number.isFinite(ov.x) && Number.isFinite(ov.y)) {
      result[n.id] = { x: ov.x, y: ov.y }
      usedOverrideIds.push(n.id)
      const size = nodeSizeById.get(n.id)!
      placedBoxes.push({ x: ov.x, y: ov.y, width: size.width, height: size.height })
      const seed = seedPositions[n.id]
      if (seed && Number.isFinite(seed.x) && Number.isFinite(seed.y)) {
        deltaById.set(n.id, { x: ov.x - seed.x, y: ov.y - seed.y })
        queue.push(n.id)
      }
    }
  }

  // Compute global centroid delta across anchored nodes for disconnected new nodes
  let globalDx = 0
  let globalDy = 0
  if (deltaById.size > 0) {
    for (const d of deltaById.values()) {
      globalDx += d.x
      globalDy += d.y
    }
    globalDx /= deltaById.size
    globalDy /= deltaById.size
  }

  // BFS from anchored nodes so connected subgraphs shift coherently with their anchors
  let head = 0
  while (head < queue.length) {
    const cur = queue[head++]
    const neighbors = adj.get(cur)
    if (!neighbors) continue
    for (const nb of neighbors) {
      if (result[nb]) continue
      const nbSeed = seedPositions[nb]
      if (!nbSeed || !Number.isFinite(nbSeed.x) || !Number.isFinite(nbSeed.y)) continue

      // Average delta of all already-resolved neighbors that have a delta
      let sumDx = 0
      let sumDy = 0
      let count = 0
      for (const peer of adj.get(nb) ?? []) {
        const pd = deltaById.get(peer)
        if (pd) {
          sumDx += pd.x
          sumDy += pd.y
          count++
        }
      }
      const dx = count > 0 ? sumDx / count : 0
      const dy = count > 0 ? sumDy / count : 0
      const size = nodeSizeById.get(nb)!
      const rawCandidate = { x: nbSeed.x + dx, y: nbSeed.y + dy }
      const placed = nudgeOutOfOverlap(rawCandidate, size.width, size.height, placedBoxes)
      result[nb] = placed
      usedSeedIds.push(nb)
      placedBoxes.push({ x: placed.x, y: placed.y, width: size.width, height: size.height })
      deltaById.set(nb, { x: placed.x - nbSeed.x, y: placed.y - nbSeed.y })
      queue.push(nb)
    }
  }

  // Remaining seeded nodes not connected to any anchored node
  for (const n of nodes) {
    if (result[n.id]) continue
    const seed = seedPositions[n.id]
    if (seed && Number.isFinite(seed.x) && Number.isFinite(seed.y)) {
      const size = nodeSizeById.get(n.id)!
      const rawCandidate = { x: seed.x + globalDx, y: seed.y + globalDy }
      const placed = nudgeOutOfOverlap(rawCandidate, size.width, size.height, placedBoxes)
      result[n.id] = placed
      usedSeedIds.push(n.id)
      placedBoxes.push({ x: placed.x, y: placed.y, width: size.width, height: size.height })
    }
  }

  // Deterministic fallback for nodes with neither override nor dagre seed
  let maxKnownX = 0
  for (const box of placedBoxes) {
    if (box.x > maxKnownX) maxKnownX = box.x
  }
  let fallbackIndex = 0
  for (const n of nodes) {
    if (result[n.id]) continue
    const size = nodeSizeById.get(n.id)!
    // Try placing adjacent to an already-placed connected neighbor first
    let neighborAnchor: NodePosition | null = null
    for (const nb of adj.get(n.id) ?? []) {
      if (result[nb]) {
        neighborAnchor = result[nb]
        break
      }
    }
    let candidate: NodePosition
    if (neighborAnchor) {
      candidate = nudgeOutOfOverlap(
        { x: neighborAnchor.x + size.width + 80, y: neighborAnchor.y },
        size.width,
        size.height,
        placedBoxes
      )
    } else {
      const col = fallbackIndex % 4
      const row = Math.floor(fallbackIndex / 4)
      candidate = nudgeOutOfOverlap(
        {
          x: (maxKnownX > 0 ? maxKnownX + 180 : 120) + col * 180,
          y: 80 + row * 120
        },
        size.width,
        size.height,
        placedBoxes
      )
      fallbackIndex++
    }
    result[n.id] = candidate
    usedFallbackIds.push(n.id)
    placedBoxes.push({ x: candidate.x, y: candidate.y, width: size.width, height: size.height })
  }

  return { positions: result, usedOverrideIds, usedSeedIds, usedFallbackIds }
}

function getTranslateAccumulated(el: Element, stopAt: Element): NodePosition {
  let x = 0
  let y = 0
  let cur: Element | null = el
  while (cur && cur !== stopAt) {
    const tr = cur.getAttribute('transform') ?? ''
    const m = tr.match(/translate\(\s*([-\d.eE]+)\s*[,\s]\s*([-\d.eE]+)\s*\)/)
    if (m) {
      const tx = parseFloat(m[1])
      const ty = parseFloat(m[2])
      if (Number.isFinite(tx) && Number.isFinite(ty)) {
        x += tx
        y += ty
      }
    }
    cur = cur.parentElement
  }
  return { x, y }
}

/**
 * Extracts root-SVG-space node center positions `{ [nodeId]: { x, y } }` from a rendered dagre SVG.
 * Guards Pitfall 4: uses `rootCTM.inverse().multiply(nodeCTM)` via `getCTM()` so nodes inside
 * nested `clusterNode` `<g transform="...">` elements resolve accurately to root SVG space.
 */
export function seedPositionsFromSvg(svg: SVGSVGElement | Element, db: DiagramDbLike): PositionMap {
  const svgEl =
    svg.tagName.toLowerCase() === 'svg'
      ? (svg as SVGSVGElement)
      : (svg.querySelector('svg') as SVGSVGElement | null)
  if (!svgEl) return {}

  const rawVertices = db.getVertices?.()
  if (!rawVertices) return {}

  const entries: Array<[string, { domId?: string }]> =
    rawVertices instanceof Map ? Array.from(rawVertices.entries()) : Object.entries(rawVertices)

  const rootG = (svgEl.querySelector('g') ?? svgEl) as SVGGraphicsElement
  const rootCTM = typeof rootG.getCTM === 'function' ? rootG.getCTM() : null
  const svgId = svgEl.getAttribute('id') ?? ''

  const nodeByDomId = new Map<string, SVGGraphicsElement>()
  const nodeByDataId = new Map<string, SVGGraphicsElement>()
  svgEl.querySelectorAll('g.node, g.rough-node').forEach((el) => {
    const g = el as SVGGraphicsElement
    const domIdAttr = g.getAttribute('id')
    if (domIdAttr) nodeByDomId.set(domIdAttr, g)
    const dataIdAttr = g.getAttribute('data-id')
    if (dataIdAttr) nodeByDataId.set(dataIdAttr, g)
  })

  const positions: PositionMap = {}
  for (const [id, vertex] of entries) {
    const baseDomId = vertex?.domId ?? id
    const lookedUp = typeof db.lookUpDomId === 'function' ? db.lookUpDomId(id) : undefined
    const nodeEl =
      (svgId ? nodeByDomId.get(`${svgId}-${baseDomId}`) : undefined) ??
      (lookedUp ? nodeByDomId.get(lookedUp) : undefined) ??
      nodeByDomId.get(baseDomId) ??
      nodeByDataId.get(id)

    if (!nodeEl) continue

    const nodeCTM = typeof nodeEl.getCTM === 'function' ? nodeEl.getCTM() : null
    if (rootCTM && nodeCTM) {
      const rel = rootCTM.inverse().multiply(nodeCTM)
      if (Number.isFinite(rel.e) && Number.isFinite(rel.f)) {
        positions[id] = { x: rel.e, y: rel.f }
        continue
      }
    }

    positions[id] = getTranslateAccumulated(nodeEl, rootG)
  }

  return positions
}

/**
 * Brings a shape up to a requested size. Shapes that honour `node.width/height` already match;
 * for the rest (diamond, circle, ...) everything except the label is scaled about the centre and
 * edge clipping maps through the same scale. A request below the label-fit size is clamped up.
 */
function applyCustomSize(
  node: NonClusterLayoutNode,
  nodeEl: NodeElement,
  wantW: number,
  wantH: number
): void {
  const el = nodeEl.node() as unknown as SVGGraphicsElement | null
  if (!el) return
  let actualW = node.width ?? wantW
  let actualH = node.height ?? wantH
  if (typeof el.getBBox === 'function') {
    try {
      const bb = el.getBBox()
      if (bb.width > 0 && bb.height > 0) {
        actualW = bb.width
        actualH = bb.height
      }
    } catch {
      // keep the shape-reported size
    }
  }
  const sx = wantW > actualW + 0.5 ? wantW / actualW : 1
  const sy = wantH > actualH + 0.5 ? wantH / actualH : 1
  if (sx === 1 && sy === 1) {
    node.width = Math.max(actualW, wantW)
    node.height = Math.max(actualH, wantH)
    return
  }
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  shape.setAttribute('class', 'studio-resized-shape')
  shape.setAttribute('transform', `scale(${sx} ${sy})`)
  for (const child of Array.from(el.children)) {
    if (child.classList.contains('label')) continue
    shape.appendChild(child)
  }
  shape
    .querySelectorAll('path,rect,polygon,ellipse,circle,line,polyline')
    .forEach((n) => n.setAttribute('vector-effect', 'non-scaling-stroke'))
  el.insertBefore(shape, el.firstChild)
  const naturalW = actualW
  const naturalH = actualH
  const baseIntersect = node.intersect
  if (typeof baseIntersect === 'function') {
    node.intersect = function (point: { x: number; y: number }) {
      const cx = node.x ?? 0
      const cy = node.y ?? 0
      const w = node.width
      const h = node.height
      node.width = naturalW
      node.height = naturalH
      try {
        const r = baseIntersect.call(node, {
          x: cx + (point.x - cx) / sx,
          y: cy + (point.y - cy) / sy
        })
        return { x: cx + (r.x - cx) * sx, y: cy + (r.y - cy) * sy }
      } finally {
        node.width = w
        node.height = h
      }
    }
  }
  node.width = naturalW * sx
  node.height = naturalH * sy
}

export async function renderStudioFixed(
  data4Layout: LayoutData,
  svg: SVG,
  helpers: InternalHelpers
): Promise<void> {
  const t0 = performance.now()
  const helpersUsed = new Set<string>()
  const warnings: string[] = []

  const diagramId = data4Layout.diagramId || DEFAULT_DIAGRAM_KEY
  const renderConfig =
    layoutConfigByDiagramKey.get(diagramId) ?? layoutConfigByDiagramKey.get(DEFAULT_DIAGRAM_KEY)
  const overridePositions = renderConfig?.positions ?? {}
  const seedPositions = renderConfig?.seedPositions ?? {}
  const singleEdgeCurve = renderConfig?.edgeCurve ?? 'linear'

  const element = svg.select('g') as unknown as Parameters<InternalHelpers['insertMarkers']>[0]
  const diagramDir = typeof data4Layout.direction === 'string' ? data4Layout.direction : undefined
  const diagramType = typeof data4Layout.type === 'string' ? data4Layout.type : undefined

  helpers.insertMarkers(element, data4Layout.markers, diagramType, diagramId)
  helpersUsed.add('insertMarkers')

  helpers.getConfig()
  helpersUsed.add('getConfig')
  const subGraphTitleTotalMargin = getSubGraphTitleTotalMargin(helpers)

  const rootGroup = element.insert('g').attr('class', 'root')
  const clustersGroup = rootGroup.insert('g').attr('class', 'clusters')
  const edgePathsGroup = rootGroup.insert('g').attr('class', 'edgePaths')
  const nodesGroup = rootGroup.insert('g').attr('class', 'nodes')
  const edgeLabelsGroup = rootGroup.insert('g').attr('class', 'edgeLabels')

  const nodeById = new Map<string, LayoutNode>()
  for (const node of data4Layout.nodes) {
    if (node?.id) nodeById.set(node.id, node)
  }

  const regularNodes = data4Layout.nodes.filter(
    (n): n is NonClusterLayoutNode => n.isGroup !== true
  )
  const clusterNodes = data4Layout.nodes.filter((n): n is ClusterLayoutNode => n.isGroup === true)

  // Step 1: Insert regular nodes to measure labels & install shape `intersect` handlers
  const nodeElems = new Map<string, NodeElement>()
  await Promise.all(
    regularNodes.map(async (node) => {
      // A custom size is requested before insertNode: Mermaid wraps the label to that width and
      // most shapes grow to it (never below what the label needs).
      const custom = overridePositions[node.id]
      const wantW = custom?.w && custom?.h ? custom.w : 0
      const wantH = custom?.w && custom?.h ? custom.h : 0
      if (wantW && wantH) {
        node.width = wantW
        node.height = wantH
      }
      const insert = async (): Promise<NodeElement> =>
        (await helpers.insertNode(
          nodesGroup as unknown as Parameters<InternalHelpers['insertNode']>[0],
          node,
          {
            config: data4Layout.config,
            dir: resolveNodeDir(node, nodeById, diagramDir)
          }
        )) as unknown as NodeElement
      let nodeEl = await insert()
      helpersUsed.add('insertNode')
      if (wantW && wantH) {
        // The label wraps at `node.width` and the shape adds its padding on top, so a narrow request
        // overshoots: retry once with the overshoot taken off the wrap width.
        const over = (node.width ?? wantW) - wantW
        if (over > 1) {
          const old = nodeEl.node() as unknown as Element | null
          const next = old?.nextSibling ?? null
          old?.remove()
          node.width = Math.max(24, wantW - over)
          node.height = wantH
          nodeEl = await insert()
          const fresh = nodeEl.node() as unknown as Element | null
          // Keep the original stacking order (insertNode appends).
          if (fresh && next && next.parentNode) next.parentNode.insertBefore(fresh, next)
        }
        applyCustomSize(node, nodeEl, wantW, wantH)
      }
      nodeElems.set(node.id, nodeEl)

      if (!node.width || !node.height) {
        const rawEl = nodeEl.node()
        if (rawEl && 'getBBox' in rawEl && typeof rawEl.getBBox === 'function') {
          const bbox = rawEl.getBBox()
          node.width = bbox.width
          node.height = bbox.height
        }
      }
    })
  )

  // Step 2: Resolve regular node positions (explicit -> relative to dagre seed -> deterministic fallback)
  const renderableEdges = (data4Layout.edges as LayoutEdge[]).filter((e) => !e.isLayoutOnly)
  const resolution = resolveNodePositions(
    regularNodes,
    renderableEdges,
    overridePositions,
    seedPositions
  )

  for (const fallbackId of resolution.usedFallbackIds) {
    const p = resolution.positions[fallbackId]
    warnings.push(
      `No position or dagre seed for node "${fallbackId}"; used fallback (${p.x}, ${p.y}).`
    )
  }

  for (const node of regularNodes) {
    const pos = resolution.positions[node.id] ?? { x: 120, y: 80 }
    node.x = pos.x
    node.y = pos.y
    const nodeEl = nodeElems.get(node.id)
    if (nodeEl) {
      nodeEl.attr('transform', `translate(${pos.x}, ${pos.y})`)
    }
  }

  // Step 3: Compute nested cluster bounds bottom-up from members, then insert top-down by depth
  const childrenByParent = new Map<string, LayoutNode[]>()
  for (const node of data4Layout.nodes) {
    if (node.parentId) {
      const arr = childrenByParent.get(node.parentId) ?? []
      arr.push(node)
      childrenByParent.set(node.parentId, arr)
    }
  }

  const computedClusters = new Set<string>()
  const visitingClusters = new Set<string>()

  async function computeClusterBounds(cluster: ClusterLayoutNode): Promise<void> {
    if (computedClusters.has(cluster.id) || visitingClusters.has(cluster.id)) return
    visitingClusters.add(cluster.id)

    const children = childrenByParent.get(cluster.id) ?? []
    for (const child of children) {
      if (child.isGroup) {
        await computeClusterBounds(child)
      }
    }

    let titleWidth = 0
    let titleHeight = 0
    if (cluster.label) {
      const measured = await helpers.labelHelper(
        clustersGroup as unknown as Parameters<InternalHelpers['labelHelper']>[0],
        {
          ...cluster,
          width: undefined,
          labelStyle: cluster.labelStyle ?? ''
        }
      )
      helpersUsed.add('labelHelper')
      titleWidth = measured.bbox.width
      titleHeight = measured.bbox.height
      measured.shapeSvg.remove()
    }

    const sidePadding = Math.max(cluster.padding ?? 8, 16)
    const bottomPadding = sidePadding
    const titleGap = titleHeight > 0 ? titleHeight + 14 : 0
    const topPadding = sidePadding + titleGap

    if (children.length === 0) {
      const pos = overridePositions[cluster.id] ?? seedPositions[cluster.id] ?? { x: 100, y: 100 }
      cluster.x = pos.x
      cluster.y = pos.y
      cluster.width = Math.max(120, titleWidth + sidePadding * 2)
      cluster.height = Math.max(80, titleHeight + sidePadding * 2)
    } else {
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity

      for (const child of children) {
        const cx = child.x ?? 0
        const cy = child.y ?? 0
        const hw = (child.width ?? 0) / 2
        const hh = (child.height ?? 0) / 2
        if (cx - hw < minX) minX = cx - hw
        if (cx + hw > maxX) maxX = cx + hw
        if (cy - hh < minY) minY = cy - hh
        if (cy + hh > maxY) maxY = cy + hh
      }

      const contentMinX = minX - sidePadding
      const contentMaxX = maxX + sidePadding
      const contentMinY = minY - topPadding
      const contentMaxY = maxY + bottomPadding

      const rawWidth = contentMaxX - contentMinX
      cluster.x = (contentMinX + contentMaxX) / 2
      cluster.y = (contentMinY + contentMaxY) / 2
      cluster.width = Math.max(rawWidth, titleWidth + sidePadding * 2)
      cluster.height = contentMaxY - contentMinY
    }

    visitingClusters.delete(cluster.id)
    computedClusters.add(cluster.id)
  }

  for (const cluster of clusterNodes) {
    await computeClusterBounds(cluster)
  }

  function clusterDepth(c: ClusterLayoutNode): number {
    let d = 0
    let cur: LayoutNode | undefined = c
    const seen = new Set<string>()
    while (cur?.parentId && !seen.has(cur.parentId)) {
      seen.add(cur.parentId)
      d++
      cur = nodeById.get(cur.parentId)
    }
    return d
  }

  const orderedClusters = [...clusterNodes].sort((a, b) => clusterDepth(a) - clusterDepth(b))
  const clusterDb = new Map<string, { node: ClusterLayoutNode }>()
  for (const cluster of orderedClusters) {
    await helpers.insertCluster(clustersGroup, cluster)
    helpersUsed.add('insertCluster')
    clusterDb.set(cluster.id, { node: cluster })
  }

  // Step 4: Route clipped straight/bezier edges, parallel offsets, self-loops, and midpoint labels
  const pairGroups = new Map<string, LayoutEdge[]>()
  const selfGroups = new Map<string, LayoutEdge[]>()
  for (const edge of renderableEdges) {
    const a = edge.start ?? edge.source ?? ''
    const b = edge.end ?? edge.target ?? ''
    if (a && a === b) {
      const list = selfGroups.get(a) ?? []
      list.push(edge)
      selfGroups.set(a, list)
      continue
    }
    const key = a < b ? `${a}::${b}` : `${b}::${a}`
    const list = pairGroups.get(key) ?? []
    list.push(edge)
    pairGroups.set(key, list)
  }

  await Promise.all(
    renderableEdges.map(async (edge) => {
      const startId = edge.start ?? edge.source ?? ''
      const endId = edge.end ?? edge.target ?? ''
      const startNode = nodeById.get(startId)
      const endNode = nodeById.get(endId)
      if (!startNode || !endNode) {
        warnings.push(`Edge "${edge.id}" missing endpoint (${startId} -> ${endId}).`)
        return
      }

      const edgeCopy: LayoutEdge = { ...edge }
      // Prevent insertEdge from double-cutting against edge.points when endpoints are already clipped
      edgeCopy.fromCluster = undefined
      edgeCopy.toCluster = undefined

      if (hasAnyEdgeLabel(edgeCopy)) {
        await helpers.insertEdgeLabel(edgeLabelsGroup, edgeCopy)
        helpersUsed.add('insertEdgeLabel')
      }

      const sx = startNode.x ?? 0
      const sy = startNode.y ?? 0
      const ex = endNode.x ?? 0
      const ey = endNode.y ?? 0

      if (startNode === endNode) {
        const selfSiblings = selfGroups.get(startId) ?? [edge]
        const selfIdx = Math.max(0, selfSiblings.indexOf(edge))
        const hw = (startNode.width ?? 40) / 2
        const hh = (startNode.height ?? 40) / 2
        const span = Math.max(24, Math.min(48, hw * 0.6))
        const depth = 36 + selfIdx * 28
        const ctrl1 = { x: sx - span / 2, y: sy - hh - depth }
        const ctrl2 = { x: sx + span / 2, y: sy - hh - depth }
        const fallbackStart = { x: sx - span / 2, y: sy - hh }
        const fallbackEnd = { x: sx + span / 2, y: sy - hh }
        const p0 =
          typeof startNode.intersect === 'function'
            ? finitePoint(startNode.intersect(ctrl1), fallbackStart)
            : fallbackStart
        const p1 =
          typeof endNode.intersect === 'function'
            ? finitePoint(endNode.intersect(ctrl2), fallbackEnd)
            : fallbackEnd
        edgeCopy.points = [p0, ctrl1, ctrl2, p1]
        edgeCopy.curve = 'basis'
        // Pitfall 3 guard: populate edge.x/edge.y compensating for subGraphTitleTotalMargin / 2
        edgeCopy.x = sx
        edgeCopy.y = sy - hh - depth - subGraphTitleTotalMargin / 2
      } else {
        const key = startId < endId ? `${startId}::${endId}` : `${endId}::${startId}`
        const siblings = pairGroups.get(key) ?? [edge]

        if (siblings.length > 1) {
          const idx = siblings.indexOf(edge)
          const baseP0 =
            typeof startNode.intersect === 'function'
              ? finitePoint(startNode.intersect({ x: ex, y: ey }), { x: sx, y: sy })
              : { x: sx, y: sy }
          const baseP1 =
            typeof endNode.intersect === 'function'
              ? finitePoint(endNode.intersect({ x: sx, y: sy }), { x: ex, y: ey })
              : { x: ex, y: ey }
          const baseDx = baseP1.x - baseP0.x
          const baseDy = baseP1.y - baseP0.y
          const baseSegOk =
            Math.hypot(baseDx, baseDy) >= 2 && baseDx * (ex - sx) + baseDy * (ey - sy) > 0
          const anchorX = baseSegOk ? (baseP0.x + baseP1.x) / 2 : (sx + ex) / 2
          const anchorY = baseSegOk ? (baseP0.y + baseP1.y) / 2 : (sy + ey) / 2

          const step = siblings.some(hasAnyEdgeLabel) ? 48 : 28
          const offset = (idx - (siblings.length - 1) / 2) * step
          const dx = ex - sx
          const dy = ey - sy
          const len = Math.hypot(dx, dy) || 1
          const sign = startId < endId ? 1 : -1
          const nx = (-dy / len) * sign
          const ny = (dx / len) * sign
          const midPt = {
            x: anchorX + nx * offset,
            y: anchorY + ny * offset
          }
          const rawP0 =
            typeof startNode.intersect === 'function'
              ? finitePoint(startNode.intersect(midPt), { x: sx, y: sy })
              : { x: sx, y: sy }
          const rawP1 =
            typeof endNode.intersect === 'function'
              ? finitePoint(endNode.intersect(midPt), { x: ex, y: ey })
              : { x: ex, y: ey }
          // Pitfall 2 guard: prevent zero-length/inverted segments from producing NaN paths
          const segOk =
            Math.hypot(rawP1.x - rawP0.x, rawP1.y - rawP0.y) >= 2 &&
            (rawP1.x - rawP0.x) * (ex - sx) + (rawP1.y - rawP0.y) * (ey - sy) > 0
          const p0 = segOk ? rawP0 : baseSegOk ? baseP0 : { x: sx, y: sy }
          const p1 = segOk
            ? rawP1
            : baseSegOk
              ? baseP1
              : Math.hypot(ex - sx, ey - sy) >= 2
                ? { x: ex, y: ey }
                : { x: sx + 2, y: sy }
          edgeCopy.points = [p0, midPt, p1]
          edgeCopy.curve = 'basis'
          // Pitfall 3 guard: compensate for positionEdgeLabel's + subGraphTitleTotalMargin / 2
          edgeCopy.x = 0.25 * ((p0.x + p1.x) / 2) + 0.75 * midPt.x
          edgeCopy.y = 0.25 * ((p0.y + p1.y) / 2) + 0.75 * midPt.y - subGraphTitleTotalMargin / 2
        } else {
          const rawP0 =
            typeof startNode.intersect === 'function'
              ? finitePoint(startNode.intersect({ x: ex, y: ey }), { x: sx, y: sy })
              : { x: sx, y: sy }
          const rawP1 =
            typeof endNode.intersect === 'function'
              ? finitePoint(endNode.intersect({ x: sx, y: sy }), { x: ex, y: ey })
              : { x: ex, y: ey }
          const centerDist = Math.hypot(ex - sx, ey - sy)
          const segDx = rawP1.x - rawP0.x
          const segDy = rawP1.y - rawP0.y
          const segLen = Math.hypot(segDx, segDy)
          const sameDir = segDx * (ex - sx) + segDy * (ey - sy) > 0
          // Pitfall 2 guard: touching/overlapping nodes produce >= 2px non-degenerate segment
          const p0 = segLen >= 2 && sameDir ? rawP0 : { x: sx, y: sy }
          const p1 =
            segLen >= 2 && sameDir
              ? rawP1
              : centerDist >= 2
                ? { x: ex, y: ey }
                : { x: sx + 2, y: sy }

          if (singleEdgeCurve === 'basis') {
            const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }
            edgeCopy.points = [p0, mid, p1]
            edgeCopy.curve = 'basis'
          } else {
            edgeCopy.points = [p0, p1]
            edgeCopy.curve = 'linear'
          }
          // Pitfall 3 guard
          edgeCopy.x = (p0.x + p1.x) / 2
          edgeCopy.y = (p0.y + p1.y) / 2 - subGraphTitleTotalMargin / 2
        }
      }

      // Pitfall 1 guard: always pass skipIntersect = true (2-point arrays crash Mermaid's slicer)
      const paths = helpers.insertEdge(
        edgePathsGroup,
        edgeCopy,
        clusterDb,
        diagramType,
        startNode,
        endNode,
        diagramId,
        true
      )
      helpersUsed.add('insertEdge')

      if (hasAnyEdgeLabel(edgeCopy)) {
        helpers.positionEdgeLabel(edgeCopy, paths)
        helpersUsed.add('positionEdgeLabel')
      }
    })
  )

  helpers.log.debug('studio-fixed layout completed', {
    nodes: regularNodes.length,
    clusters: clusterNodes.length,
    edges: renderableEdges.length
  })
  helpersUsed.add('log')

  lastTelemetry = {
    layoutName: STUDIO_FIXED_LAYOUT,
    diagramId: data4Layout.diagramId,
    diagramType,
    nodeCount: regularNodes.length,
    clusterCount: clusterNodes.length,
    edgeCount: renderableEdges.length,
    usedOverrideIds: resolution.usedOverrideIds,
    usedSeedIds: resolution.usedSeedIds,
    usedFallbackIds: resolution.usedFallbackIds,
    helpersUsed: Array.from(helpersUsed).sort(),
    warnings,
    durationMs: performance.now() - t0
  }
}

export const studioFixedLoader: LayoutLoaderDefinition = {
  name: STUDIO_FIXED_LAYOUT,
  loader: async () => ({
    render: renderStudioFixed
  })
}

/**
 * Registers the `studio-fixed` layout loader once per Mermaid instance.
 * Safe to call repeatedly across mounts or re-renders.
 */
export function registerStudioFixed(mermaid: Mermaid): void {
  if (registeredMermaids.has(mermaid)) return
  mermaid.registerLayoutLoaders([studioFixedLoader])
  registeredMermaids.add(mermaid)
}
