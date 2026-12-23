import type {
  LayoutContext,
  LayoutGraph,
  LayoutModel,
  LayoutModelEdge,
  LayoutModelGroup,
  LayoutModelNode,
  Point,
  RoutePoint,
  Side
} from '@mermaid-js/core/layout'
import type { LayoutLoader, RenderResult } from 'mermaid'

export const STUDIO_FIXED_LAYOUT = 'studio-fixed' as const

export interface NodePosition {
  x: number
  y: number
  w?: number
  h?: number
}
export type PositionMap = Record<string, NodePosition>
export interface LayoutPositionsInput {
  positions: PositionMap
  seedPositions?: PositionMap
}

type Box = LayoutModelNode
interface Computed {
  model: LayoutModel
  offset: Point
}
interface LayoutScope {
  input: LayoutPositionsInput
  offset?: Point
}
let active: LayoutScope | undefined

/** The caller serializes Mermaid renders; the context is cleared even when rendering fails. */
export async function withLayoutPositions(
  input: LayoutPositionsInput,
  render: () => Promise<RenderResult>
): Promise<RenderResult> {
  if (active) throw new Error('Manual layout renders must be serialized')
  const scope: LayoutScope = { input }
  active = scope
  try {
    const result = await render()
    if (!scope.offset) return result
    const { x, y } = scope.offset
    return {
      ...result,
      svg: result.svg.replace(
        '<svg ',
        `<svg data-studio-offset-x="${x}" data-studio-offset-y="${y}" `
      )
    }
  } finally {
    active = undefined
  }
}

function valid(p: NodePosition | undefined): p is NodePosition {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y)
}
function intersects(a: Box, b: Box, gap = 0): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 + gap &&
    Math.abs(a.y - b.y) < (a.height + b.height) / 2 + gap
  )
}
function sideFor(box: Box, point: RoutePoint): Side {
  if (point.axis === 'h') return point.x >= box.x ? 'right' : 'left'
  return point.y >= box.y ? 'bottom' : 'top'
}
function clip(box: Box, toward: Point): RoutePoint {
  const dx = toward.x - box.x
  const dy = toward.y - box.y
  if (!dx && !dy) return { x: box.x + box.width / 2, y: box.y, axis: 'h' }
  // Step and smooth paths must meet the side we actually hit, even on a wide, short node.
  const xRatio = Math.abs(dx) / (box.width / 2 || 1)
  const yRatio = Math.abs(dy) / (box.height / 2 || 1)
  const scale = 1 / Math.max(xRatio, yRatio)
  return { x: box.x + dx * scale, y: box.y + dy * scale, axis: xRatio >= yRatio ? 'h' : 'v' }
}
function titleFor(group: LayoutGraph['groups'][number], box: Box): Point {
  const at = group.titlePosition ?? 'top-center'
  const width = group.title?.width ?? 0
  return {
    x: at.endsWith('left')
      ? box.x - box.width / 2 + group.padding.left + width / 2
      : at.endsWith('right')
        ? box.x + box.width / 2 - group.padding.right - width / 2
        : box.x,
    y: at.startsWith('bottom')
      ? box.y + box.height / 2 - group.padding.bottom / 2
      : box.y - box.height / 2 + group.padding.top / 2
  }
}
function compute(graph: LayoutGraph, input: LayoutPositionsInput): Computed {
  const nodes = new Map<string, LayoutModelNode>()
  const groups = new Map<string, LayoutModelGroup>()
  const edges = new Map<string, LayoutModelEdge>()
  const seed = input.seedPositions ?? {}
  const anchors = graph.nodes.filter((n) => valid(input.positions[n.id]) && valid(seed[n.id]))
  const delta = anchors.length
    ? anchors.reduce(
        (p, n) => ({
          x: p.x + input.positions[n.id].x - seed[n.id].x,
          y: p.y + input.positions[n.id].y - seed[n.id].y
        }),
        { x: 0, y: 0 }
      )
    : { x: 0, y: 0 }
  delta.x /= anchors.length || 1
  delta.y /= anchors.length || 1
  const adjacent = new Map(graph.nodes.map((node) => [node.id, [] as string[]]))
  for (const edge of graph.edges) {
    adjacent.get(edge.source)?.push(edge.target)
    adjacent.get(edge.target)?.push(edge.source)
  }
  const deltas = new Map(
    anchors.map((node) => [
      node.id,
      {
        x: input.positions[node.id].x - seed[node.id].x,
        y: input.positions[node.id].y - seed[node.id].y
      }
    ])
  )
  const queue = anchors.map((node) => node.id)
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    for (const neighbor of adjacent.get(id) ?? []) {
      if (deltas.has(neighbor) || valid(input.positions[neighbor]) || !valid(seed[neighbor]))
        continue
      deltas.set(neighbor, deltas.get(id)!)
      queue.push(neighbor)
    }
  }
  // Place explicit nodes first so auto placement never moves an author's coordinates.
  const ordered = [...graph.nodes].sort(
    (a, b) =>
      Number(valid(input.positions[b.id]) || !!b.pin) -
      Number(valid(input.positions[a.id]) || !!a.pin)
  )
  for (const n of ordered) {
    const fixed = input.positions[n.id] ?? n.pin
    const p = valid(fixed)
      ? fixed
      : valid(seed[n.id])
        ? {
            x: seed[n.id].x + (deltas.get(n.id) ?? delta).x,
            y: seed[n.id].y + (deltas.get(n.id) ?? delta).y
          }
        : undefined
    const custom = input.positions[n.id]
    const width = custom?.w && Number.isFinite(custom.w) && custom.w > 0 ? custom.w : n.width
    const height = custom?.h && Number.isFinite(custom.h) && custom.h > 0 ? custom.h : n.height
    const box = { x: p?.x ?? 80, y: p?.y ?? 80, width, height }
    if (!valid(fixed)) {
      const placed = [...nodes.values()]
      while (placed.some((other) => intersects(box, other, 16)))
        box.x += width + graph.spacing.node + 16
    }
    nodes.set(n.id, box)
  }
  const groupById = new Map(graph.groups.map((g) => [g.id, g]))
  const visiting = new Set<string>()
  function placeGroup(id: string): LayoutModelGroup {
    const existing = groups.get(id)
    if (existing) return existing
    const group = groupById.get(id)!
    visiting.add(id)
    const children: Box[] = graph.nodes.filter((n) => n.parent === id).map((n) => nodes.get(n.id)!)
    for (const child of graph.groups)
      if (child.parent === id && !visiting.has(child.id)) children.push(placeGroup(child.id))
    const pad = group.padding
    const left = children.length
      ? Math.min(...children.map((b) => b.x - b.width / 2)) - pad.left
      : 0
    const right = children.length
      ? Math.max(...children.map((b) => b.x + b.width / 2)) + pad.right
      : Math.max(group.title?.width ?? 0, 40) + pad.left + pad.right
    const top = children.length ? Math.min(...children.map((b) => b.y - b.height / 2)) - pad.top : 0
    const bottom = children.length
      ? Math.max(...children.map((b) => b.y + b.height / 2)) + pad.bottom
      : Math.max(group.title?.height ?? 0, 20) + pad.top + pad.bottom
    const width = Math.max(right - left, (group.title?.width ?? 0) + pad.left + pad.right)
    const box = { x: (left + right) / 2, y: (top + bottom) / 2, width, height: bottom - top }
    const result = { ...box, title: titleFor(group, box) }
    groups.set(id, result)
    visiting.delete(id)
    return result
  }
  for (const group of graph.groups) placeGroup(group.id)
  const lookup = (id: string): Box | undefined => nodes.get(id) ?? groups.get(id)
  const edgeGroups = new Map<string, number>()
  for (const e of graph.edges) {
    const key = [e.source, e.target].sort().join('\0')
    edgeGroups.set(key, (edgeGroups.get(key) ?? 0) + 1)
  }
  const used = new Map<string, number>()
  const occupied: Box[] = [...nodes.values()]
  for (const e of graph.edges) {
    const source = lookup(e.source),
      target = lookup(e.target)
    if (!source || !target) continue
    const key = [e.source, e.target].sort().join('\0')
    const index = used.get(key) ?? 0
    used.set(key, index + 1)
    const parallel =
      (index - ((edgeGroups.get(key) ?? 1) - 1) / 2) * Math.max(graph.spacing.edge, 18)
    const dx = target.x - source.x,
      dy = target.y - source.y
    const length = Math.hypot(dx, dy) || 1
    const middle = {
      x: (source.x + target.x) / 2 - (dy / length) * parallel,
      y: (source.y + target.y) / 2 + (dx / length) * parallel
    }
    const loop = e.source === e.target
    const via = loop
      ? {
          x: source.x + source.width / 2 + 35 + index * 18,
          y: source.y - source.height / 2 - 35 - index * 18
        }
      : middle
    const start: RoutePoint = loop
      ? { x: source.x + source.width / 2, y: source.y, axis: 'h' }
      : clip(source, via)
    const end: RoutePoint = loop
      ? { x: source.x, y: source.y - source.height / 2, axis: 'v' }
      : clip(target, via)
    const points = [start]
    if (loop || parallel) {
      points.push({ ...via, axis: start.axis })
    } else if (start.axis !== end.axis) {
      // Each leg has one axis. Split on the straight line to preserve Linear geometry.
      points.push({ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, axis: start.axis })
    }
    points.push(end)
    // A layout-level curve would override Mermaid's per-edge and diagram curve settings.
    const result: LayoutModelEdge = {
      points,
      ports: { source: sideFor(source, start), target: sideFor(target, end) }
    }
    function label(
      size: { width: number; height: number } | undefined,
      p: Point
    ): Point | undefined {
      if (!size) return undefined
      const box = { ...p, ...size }
      while (occupied.some((other) => intersects(box, other, 4))) box.y -= size.height + 8
      occupied.push(box)
      return { x: box.x, y: box.y }
    }
    result.label = label(e.label, via)
    result.startLabel = label(e.startLabel, {
      x: (start.x * 3 + via.x) / 4,
      y: (start.y * 3 + via.y) / 4
    })
    result.endLabel = label(e.endLabel, { x: (end.x * 3 + via.x) / 4, y: (end.y * 3 + via.y) / 4 })
    edges.set(e.id, result)
  }
  // Include every drawn box, route and label before translating to the non-negative v13 page.
  let minX = 0,
    minY = 0,
    maxX = 0,
    maxY = 0
  const include = (x: number, y: number): void => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  for (const b of [...nodes.values(), ...groups.values(), ...occupied]) {
    include(b.x - b.width / 2, b.y - b.height / 2)
    include(b.x + b.width / 2, b.y + b.height / 2)
  }
  for (const e of edges.values()) for (const p of e.points) include(p.x, p.y)
  const padding = graph.diagramPadding ?? 8
  const offset = { x: padding - minX, y: padding - minY }
  for (const b of nodes.values()) {
    b.x += offset.x
    b.y += offset.y
  }
  for (const b of groups.values()) {
    b.x += offset.x
    b.y += offset.y
    b.title.x += offset.x
    b.title.y += offset.y
  }
  for (const e of edges.values())
    for (const p of [...e.points, e.label, e.startLabel, e.endLabel])
      if (p) {
        p.x += offset.x
        p.y += offset.y
      }
  return {
    model: {
      width: maxX - minX + padding * 2,
      height: maxY - minY + padding * 2,
      nodes,
      edges,
      groups,
      direction: graph.direction
    },
    offset
  }
}

/** Synchronous and side-effect-free; pass positions in ctx.options.studioFixed. */
export function studioFixedLayout(graph: LayoutGraph, ctx?: LayoutContext): LayoutModel {
  return compute(
    graph,
    (ctx?.options?.studioFixed as LayoutPositionsInput | undefined) ?? { positions: {} }
  ).model
}
export const studioFixedLoader: LayoutLoader = {
  name: STUDIO_FIXED_LAYOUT,
  supports: ['pin'],
  loader: async () => (graph, ctx) => {
    const result = compute(
      graph,
      active?.input ??
        (ctx?.options?.studioFixed as LayoutPositionsInput | undefined) ?? { positions: {} }
    )
    if (active) active.offset = result.offset
    return result.model
  }
}

/** Read source ids and root-relative centres directly from the v13 SVG. */
export function seedPositionsFromSvg(svg: SVGSVGElement | Element): PositionMap {
  const root = svg.tagName.toLowerCase() === 'svg' ? svg : svg.querySelector('svg')
  if (!root) return {}
  const offsetX = Number(root.getAttribute('data-studio-offset-x') ?? 0)
  const offsetY = Number(root.getAttribute('data-studio-offset-y') ?? 0)
  const rootGraphics = root as SVGGraphicsElement
  const rootCTM = typeof rootGraphics.getCTM === 'function' ? rootGraphics.getCTM() : null
  const positions: PositionMap = {}
  root.querySelectorAll('g.node[data-id], g.rough-node[data-id]').forEach((el) => {
    const id = el.getAttribute('data-id')!
    const graphics = el as SVGGraphicsElement
    const matrix = typeof graphics.getCTM === 'function' ? graphics.getCTM() : null
    if (matrix && rootCTM) {
      const relative = rootCTM.inverse().multiply(matrix)
      positions[id] = { x: relative.e - offsetX, y: relative.f - offsetY }
      return
    }
    let x = 0,
      y = 0
    for (
      let current: Element | null = el;
      current && current !== root;
      current = current.parentElement
    ) {
      const match = (current.getAttribute('transform') ?? '').match(
        /translate\(\s*([-+\d.eE]+)(?:[\s,]+([-+\d.eE]+))?\s*\)/
      )
      if (match) {
        x += Number(match[1])
        y += Number(match[2] ?? 0)
      }
    }
    positions[id] = { x: x - offsetX, y: y - offsetY }
  })
  return positions
}
