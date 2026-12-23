import type {
  LayoutContext,
  LayoutEngine,
  LayoutGraph,
  LayoutModel,
  Point
} from '@mermaid-js/core/layout'
import type { LayoutLoader } from 'mermaid'

/**
 * Minimum straight end-stub (px) before an orthogonal elbow in Architecture ELK layouts.
 * Architecture's default arrowhead extends ~11.3px back from the port (`80 / 6 - 2`), so 24px
 * leaves ~12.7px of clean stem between the arrowhead base and the 90° bend.
 */
export const ARCH_ELK_MIN_STUB = 24
const EPS = 0.5
const CORRIDOR_MARGIN = 12
const MIN_CLEAR_MARGIN = 6
const JUNCTION_HALF = 8
const PARALLEL_EDGE_GAP = 10

function isArchitectureGraph(graph: LayoutGraph): boolean {
  return graph.edges.length > 0 && graph.edges.some((e) => Boolean(e.sides))
}

/**
 * Architecture's prepare step always sets `direction: 'TB'`, which causes ELK layered to stack
 * horizontal `R --> L` services vertically with a cramped 10px side stub. Infer the dominant flow
 * axis from the declared edge sides so ELK lays out along the user's actual port orientation.
 */
export function inferArchitectureDirection(graph: LayoutGraph): LayoutGraph['direction'] {
  let lr = 0
  let rl = 0
  let tb = 0
  let bt = 0
  for (const edge of graph.edges) {
    const s = edge.sides?.source
    const t = edge.sides?.target
    if (s === 'right' || t === 'left') lr++
    if (s === 'left' || t === 'right') rl++
    if (s === 'bottom' || t === 'top') tb++
    if (s === 'top' || t === 'bottom') bt++
  }
  const horiz = Math.max(lr, rl)
  const vert = Math.max(tb, bt)
  if (horiz > vert) return lr >= rl ? 'LR' : 'RL'
  if (bt > tb) return 'BT'
  return graph.direction
}

function isHorizontal(a: Point, b: Point): boolean {
  return Math.abs(a.y - b.y) <= EPS && Math.abs(a.x - b.x) > EPS
}

function isVertical(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) > EPS
}

function segmentClearOfNodes(
  model: LayoutModel,
  junctionIds: ReadonlySet<string>,
  edgeId: string,
  axis: 'x' | 'y',
  coord: number,
  spanMin: number,
  spanMax: number,
  margin: number
): boolean {
  for (const [id, box] of model.nodes.entries()) {
    const hw = junctionIds.has(id) ? JUNCTION_HALF : box.width / 2
    const hh = junctionIds.has(id) ? JUNCTION_HALF : box.height / 2
    const l = box.x - hw - margin
    const r = box.x + hw + margin
    const t = box.y - hh - margin
    const b = box.y + hh + margin
    if (axis === 'x') {
      if (coord > l && coord < r && spanMax > t && spanMin < b) return false
    } else {
      if (coord > t && coord < b && spanMax > l && spanMin < r) return false
    }
  }
  for (const [otherId, edge] of model.edges.entries()) {
    if (otherId === edgeId) continue
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1]
      const b = edge.points[i]
      if (axis === 'x' && isVertical(a, b)) {
        const oMin = Math.min(a.y, b.y)
        const oMax = Math.max(a.y, b.y)
        if (Math.abs(a.x - coord) < PARALLEL_EDGE_GAP && spanMax > oMin && spanMin < oMax)
          return false
      } else if (axis === 'y' && isHorizontal(a, b)) {
        const oMin = Math.min(a.x, b.x)
        const oMax = Math.max(a.x, b.x)
        if (Math.abs(a.y - coord) < PARALLEL_EDGE_GAP && spanMax > oMin && spanMin < oMax)
          return false
      }
    }
  }
  return true
}

function canExpandCut(
  model: LayoutModel,
  junctionIds: ReadonlySet<string>,
  axis: 'x' | 'y',
  cut: number
): boolean {
  for (const [id, box] of model.nodes.entries()) {
    if (junctionIds.has(id)) continue
    if (axis === 'x') {
      const l = box.x - box.width / 2
      const r = box.x + box.width / 2
      if (l < cut - EPS && r > cut + EPS) return false
    } else {
      const t = box.y - box.height / 2
      const b = box.y + box.height / 2
      if (t < cut - EPS && b > cut + EPS) return false
    }
  }
  return true
}

/**
 * Opens a `delta` gap along a topological cut line (`axis` = `x` or `y`) at `cut`.
 * When `inclusive` is false, items strictly past `cut` shift; when true, items at or past `cut` shift.
 */
function expandCut(
  model: LayoutModel,
  axis: 'x' | 'y',
  cut: number,
  delta: number,
  inclusive: boolean
): void {
  const past = (v: number): boolean => (inclusive ? v >= cut - EPS : v > cut + EPS)

  for (const box of model.nodes.values()) {
    const start = axis === 'x' ? box.x - box.width / 2 : box.y - box.height / 2
    if (past(start)) box[axis] += delta
  }

  for (const group of model.groups.values()) {
    const start = axis === 'x' ? group.x - group.width / 2 : group.y - group.height / 2
    const end = axis === 'x' ? group.x + group.width / 2 : group.y + group.height / 2
    if (past(start)) {
      group[axis] += delta
      if (group.title) group.title[axis] += delta
    } else if (end > cut + EPS) {
      if (axis === 'x') group.width += delta
      else group.height += delta
      group[axis] += delta / 2
      if (group.title && past(group.title[axis])) group.title[axis] += delta
    }
  }

  for (const edge of model.edges.values()) {
    for (const p of edge.points) {
      if (past(p[axis])) p[axis] += delta
    }
    if (edge.label && past(edge.label[axis])) edge.label[axis] += delta
  }

  if (axis === 'x') model.width += delta
  else model.height += delta
}

/**
 * Ensures every orthogonal terminal leg entering a node in an Architecture ELK layout is at least
 * `minStub` px long so the arrowhead does not sit flush against the 90° bend.
 */
export function ensureArchitectureStubClearance(
  model: LayoutModel,
  junctionIds: ReadonlySet<string> = new Set(),
  minStub = ARCH_ELK_MIN_STUB
): LayoutModel {
  const edgeIds = [...model.edges.keys()]
  for (const id of edgeIds) {
    const edge = model.edges.get(id)
    if (!edge || edge.points.length < 4) continue
    const pts = edge.points
    const n = pts.length
    const prev = pts[n - 3]
    const bend = pts[n - 2]
    const end = pts[n - 1]

    if (isHorizontal(bend, end) && isVertical(prev, bend)) {
      const len = Math.abs(end.x - bend.x)
      if (len >= minStub - EPS) continue
      const deficit = minStub - len
      const enteringFromLeft = bend.x < end.x
      const candidateX = enteringFromLeft ? bend.x - deficit : bend.x + deficit
      const spanMin = Math.min(prev.y, bend.y)
      const spanMax = Math.max(prev.y, bend.y)

      // Prefer shifting the vertical bend into free corridor space without moving any nodes.
      const prevAnchor = pts[n - 4]
      const keepsSourceClear =
        !prevAnchor ||
        !isHorizontal(prevAnchor, prev) ||
        (Math.sign(candidateX - prevAnchor.x) === Math.sign(prev.x - prevAnchor.x) &&
          Math.abs(candidateX - prevAnchor.x) >= CORRIDOR_MARGIN)
      if (
        keepsSourceClear &&
        (segmentClearOfNodes(
          model,
          junctionIds,
          id,
          'x',
          candidateX,
          spanMin,
          spanMax,
          CORRIDOR_MARGIN
        ) ||
          segmentClearOfNodes(
            model,
            junctionIds,
            id,
            'x',
            candidateX,
            spanMin,
            spanMax,
            MIN_CLEAR_MARGIN
          ))
      ) {
        prev.x = candidateX
        bend.x = candidateX
        continue
      }
      // Otherwise open the corridor cleanly along the vertical bend's cut line.
      if (canExpandCut(model, junctionIds, 'x', bend.x)) {
        expandCut(model, 'x', bend.x, deficit, !enteringFromLeft)
      }
    } else if (isVertical(bend, end) && isHorizontal(prev, bend)) {
      const len = Math.abs(end.y - bend.y)
      if (len >= minStub - EPS) continue
      const deficit = minStub - len
      const enteringFromTop = bend.y < end.y
      const candidateY = enteringFromTop ? bend.y - deficit : bend.y + deficit
      const spanMin = Math.min(prev.x, bend.x)
      const spanMax = Math.max(prev.x, bend.x)

      const prevAnchor = pts[n - 4]
      const keepsSourceClear =
        !prevAnchor ||
        !isVertical(prevAnchor, prev) ||
        (Math.sign(candidateY - prevAnchor.y) === Math.sign(prev.y - prevAnchor.y) &&
          Math.abs(candidateY - prevAnchor.y) >= CORRIDOR_MARGIN)
      if (
        keepsSourceClear &&
        (segmentClearOfNodes(
          model,
          junctionIds,
          id,
          'y',
          candidateY,
          spanMin,
          spanMax,
          CORRIDOR_MARGIN
        ) ||
          segmentClearOfNodes(
            model,
            junctionIds,
            id,
            'y',
            candidateY,
            spanMin,
            spanMax,
            MIN_CLEAR_MARGIN
          ))
      ) {
        prev.y = candidateY
        bend.y = candidateY
        continue
      }
      if (canExpandCut(model, junctionIds, 'y', bend.y)) {
        expandCut(model, 'y', bend.y, deficit, !enteringFromTop)
      }
    }
  }
  return model
}

/** Wraps Mermaid's ELK layered loaders to fix Architecture direction and cramped 10px end stubs. */
export function wrapArchitectureElkLayouts(loaders: readonly LayoutLoader[]): LayoutLoader[] {
  return loaders.map((loader) => {
    if (loader.name !== 'elk' && loader.name !== 'elk.layered') return loader
    return {
      ...loader,
      loader: async () => {
        const loaded = await loader.loader()
        const base: LayoutEngine =
          typeof loaded === 'function'
            ? loaded
            : 'layout' in loaded
              ? loaded.layout
              : loaded.default
        const wrapped: LayoutEngine = (graph: LayoutGraph, ctx?: LayoutContext): LayoutModel => {
          if (!isArchitectureGraph(graph)) return base(graph, ctx)
          const direction = inferArchitectureDirection(graph)
          const nextGraph = direction === graph.direction ? graph : { ...graph, direction }
          const junctionIds = new Set(
            nextGraph.nodes.filter((n) => n.shape === 'junction').map((n) => n.id)
          )
          return ensureArchitectureStubClearance(base(nextGraph, ctx), junctionIds)
        }
        return wrapped
      }
    }
  })
}
