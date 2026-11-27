import type { PositionMap } from '../layout'
import { MANUAL_GRID_SIZE, snapToGrid } from './manualLayout'
import type { CanvasSelection } from './selection'

export interface RectLike {
  x: number
  y: number
  width: number
  height: number
}

export interface SubgraphLike {
  id: string
  memberIds: readonly string[]
}

/** Axis-aligned rect spanning two arbitrary corner points. */
export function normalizeRect(x0: number, y0: number, x1: number, y1: number): RectLike {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0)
  }
}

/** True when the two rects overlap (touching edges do not count). */
export function rectsIntersect(a: RectLike, b: RectLike): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** True when `inner` lies completely inside `outer`. */
export function rectContains(outer: RectLike, inner: RectLike): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

/**
 * Marquee hit-testing: a node is hit when its box intersects the marquee; a subgraph only when
 * its whole box is inside (an intersecting cluster would otherwise swallow every marquee started
 * over one of its members).
 */
export function hitTestMarquee(
  marquee: RectLike,
  nodeBoxes: Iterable<readonly [string, RectLike]>,
  clusterBoxes: Iterable<readonly [string, RectLike]>
): { nodes: string[]; clusters: string[] } {
  const nodes: string[] = []
  const clusters: string[] = []
  for (const [id, box] of nodeBoxes) if (rectsIntersect(marquee, box)) nodes.push(id)
  for (const [id, box] of clusterBoxes) {
    if (box.width > 0 && box.height > 0 && rectContains(marquee, box)) clusters.push(id)
  }
  return { nodes, clusters }
}

/** Every node id (and nested subgraph id) inside `clusterId`, recursively. */
export function subgraphDescendants(
  subgraphs: readonly SubgraphLike[],
  clusterId: string
): { nodes: string[]; clusters: string[] } {
  const byId = new Map(subgraphs.map((sg) => [sg.id, sg]))
  const nodes = new Set<string>()
  const clusters = new Set<string>()
  const visit = (id: string): void => {
    if (clusters.has(id)) return
    clusters.add(id)
    for (const member of byId.get(id)?.memberIds ?? []) {
      if (byId.has(member)) visit(member)
      else nodes.add(member)
    }
  }
  visit(clusterId)
  return { nodes: [...nodes], clusters: [...clusters] }
}

/** Nodes (selected + inside selected subgraphs) and subgraphs that move together. */
export function resolveMoveSet(
  selection: CanvasSelection,
  subgraphs: readonly SubgraphLike[]
): { nodes: string[]; clusters: string[] } {
  const nodes = new Set<string>(selection.nodes)
  const clusters = new Set<string>()
  for (const id of selection.clusters ?? []) {
    const inner = subgraphDescendants(subgraphs, id)
    for (const n of inner.nodes) nodes.add(n)
    for (const c of inner.clusters) clusters.add(c)
  }
  return { nodes: [...nodes], clusters: [...clusters] }
}

/**
 * Snaps a group drag by the anchor node's offset so the relative layout of the group is preserved.
 * `raw` is the unsnapped pointer delta in SVG space.
 */
export function snapGroupDelta(
  anchorStart: { x: number; y: number },
  raw: { dx: number; dy: number },
  snap = true,
  grid = MANUAL_GRID_SIZE
): { dx: number; dy: number } {
  if (!snap) return { dx: raw.dx, dy: raw.dy }
  return {
    dx: snapToGrid(anchorStart.x + raw.dx, grid) - anchorStart.x,
    dy: snapToGrid(anchorStart.y + raw.dy, grid) - anchorStart.y
  }
}

/** Returns a copy of `positions` with every id in `ids` that has a position translated. */
export function applyGroupDelta(
  positions: PositionMap,
  ids: Iterable<string>,
  dx: number,
  dy: number
): PositionMap {
  const next: PositionMap = { ...positions }
  for (const id of ids) {
    const p = positions[id]
    if (p) next[id] = { ...p, x: p.x + dx, y: p.y + dy }
  }
  return next
}

/** Arrow-key nudge distance: one grid cell, Shift = 4 cells. */
export function nudgeStep(shift: boolean, grid = MANUAL_GRID_SIZE): number {
  return shift ? grid * 4 : grid
}
