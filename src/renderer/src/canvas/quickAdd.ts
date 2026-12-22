import { MANUAL_GRID_SIZE, snapToGrid } from './manualLayout'

export type QuickAddSide = 'top' | 'right' | 'bottom' | 'left'

export interface QuickAddBox {
  x: number
  y: number
  width: number
  height: number
  cx: number
  cy: number
}

export interface QuickAddSvgRect {
  x: number
  y: number
  hw: number
  hh: number
}

export interface QuickAddGhostGeometry {
  side: QuickAddSide
  box: QuickAddBox
  arrowStart: { x: number; y: number }
  arrowEnd: { x: number; y: number }
  shaftPath: string
  headPath: string
}

export const QUICK_ADD_SIDES: readonly QuickAddSide[] = ['top', 'right', 'bottom', 'left']
export const QUICK_ADD_HANDLE_OFFSET = 18
export const QUICK_ADD_NEW_NODE_GAP = 80
export const QUICK_ADD_COLLISION_MARGIN = 16
export const QUICK_ADD_NEW_NODE_HALF = { hw: 68, hh: 27 } as const
export const QUICK_ADD_DRAG_THRESHOLD = 5

const OUTSIDE_PROXIMITY_RADIUS = 56
const INSIDE_PROXIMITY_RADIUS = 64
const EDGE_BAND_MAX = 28
const EDGE_BAND_RATIO = 0.3
const COLLISION_PERP_SHIFTS = [0, 1, -1, 2, -2, 3, -3, 4, -4] as const
const COLLISION_FORWARD_STEPS = 40
const ARROW_END_INSET = 2
const AXIS_ALIGN_TOLERANCE = 6
const CHEVRON_WING_LENGTH = 9
const CHEVRON_HALF_ANGLE_RAD = (36 * Math.PI) / 180

const SIDE_DIRECTION: Record<QuickAddSide, { x: number; y: number }> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 }
}

const OPPOSITE_SIDE: Record<QuickAddSide, QuickAddSide> = {
  top: 'bottom',
  right: 'left',
  bottom: 'top',
  left: 'right'
}

function fmt(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return String(rounded === 0 ? 0 : rounded)
}

/** Exact midpoint on the requested edge of `box`. */
export function quickAddEdgeMidpoint(
  box: QuickAddBox,
  side: QuickAddSide
): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: box.cx, y: box.y }
    case 'right':
      return { x: box.x + box.width, y: box.cy }
    case 'bottom':
      return { x: box.cx, y: box.y + box.height }
    case 'left':
      return { x: box.x, y: box.cy }
  }
}

/** Coordinates of the quick-add handle offset outward from the midpoint of `side`. */
export function quickAddHandleCoords(
  box: QuickAddBox,
  side: QuickAddSide,
  offset = QUICK_ADD_HANDLE_OFFSET
): { x: number; y: number } {
  const mid = quickAddEdgeMidpoint(box, side)
  const dir = SIDE_DIRECTION[side]
  return {
    x: mid.x + dir.x * offset,
    y: mid.y + dir.y * offset
  }
}

/**
 * Determines which of the 4 quick-add handles (if any) is activated by a pointer at `point`.
 * The central interior of `box` acts as a dead-zone so all 4 handles stay as idle dots while
 * hovering the node body; outside or within an edge band, the nearest qualifying handle wins.
 */
export function detectNearbyQuickAddSide(
  point: { x: number; y: number },
  box: QuickAddBox,
  offset = QUICK_ADD_HANDLE_OFFSET
): QuickAddSide | null {
  const right = box.x + box.width
  const bottom = box.y + box.height
  const inside = point.x >= box.x && point.x <= right && point.y >= box.y && point.y <= bottom

  const bandX = Math.min(EDGE_BAND_MAX, box.width * EDGE_BAND_RATIO)
  const bandY = Math.min(EDGE_BAND_MAX, box.height * EDGE_BAND_RATIO)

  const distLeft = point.x - box.x
  const distRight = right - point.x
  const distTop = point.y - box.y
  const distBottom = bottom - point.y

  if (inside && distLeft > bandX && distRight > bandX && distTop > bandY && distBottom > bandY) {
    return null
  }

  let bestSide: QuickAddSide | null = null
  let bestDist = Infinity

  for (const side of QUICK_ADD_SIDES) {
    const handle = quickAddHandleCoords(box, side, offset)
    const dist = Math.hypot(point.x - handle.x, point.y - handle.y)

    if (inside) {
      if (dist > INSIDE_PROXIMITY_RADIUS) continue
      const inBand =
        (side === 'top' && distTop <= bandY) ||
        (side === 'bottom' && distBottom <= bandY) ||
        (side === 'left' && distLeft <= bandX) ||
        (side === 'right' && distRight <= bandX)
      if (!inBand) continue
    } else if (dist > OUTSIDE_PROXIMITY_RADIUS) {
      continue
    }

    if (dist < bestDist) {
      bestDist = dist
      bestSide = side
    }
  }

  return bestSide
}

/**
 * Finds the first grid-snapped SVG center for a new node spawned from `source` along `side`
 * that does not overlap any rectangle in `obstacles` (including `QUICK_ADD_COLLISION_MARGIN`).
 */
export function computeQuickAddSvgTarget(
  source: QuickAddSvgRect,
  side: QuickAddSide,
  obstacles: readonly QuickAddSvgRect[],
  newHalf: { hw: number; hh: number } = QUICK_ADD_NEW_NODE_HALF
): { x: number; y: number } {
  const dir = SIDE_DIRECTION[side]
  const perp = { x: Math.abs(dir.y), y: Math.abs(dir.x) }
  const start = {
    x: source.x + dir.x * (source.hw + newHalf.hw + QUICK_ADD_NEW_NODE_GAP),
    y: source.y + dir.y * (source.hh + newHalf.hh + QUICK_ADD_NEW_NODE_GAP)
  }

  const step = 2 * MANUAL_GRID_SIZE
  const perpStep = 4 * step

  const hasCollision = (cx: number, cy: number): boolean =>
    obstacles.some(
      (o) =>
        Math.abs(cx - o.x) < o.hw + newHalf.hw + QUICK_ADD_COLLISION_MARGIN &&
        Math.abs(cy - o.y) < o.hh + newHalf.hh + QUICK_ADD_COLLISION_MARGIN
    )

  for (let k = 0; k < COLLISION_FORWARD_STEPS; k++) {
    for (const shift of COLLISION_PERP_SHIFTS) {
      const cx = snapToGrid(
        start.x + dir.x * k * step + perp.x * shift * perpStep,
        MANUAL_GRID_SIZE
      )
      const cy = snapToGrid(
        start.y + dir.y * k * step + perp.y * shift * perpStep,
        MANUAL_GRID_SIZE
      )
      if (!hasCollision(cx, cy)) {
        return { x: cx, y: cy }
      }
    }
  }

  return {
    x: snapToGrid(start.x, MANUAL_GRID_SIZE),
    y: snapToGrid(start.y, MANUAL_GRID_SIZE)
  }
}

/**
 * Builds the connector shaft and open-V chevron SVG paths between `sourceBox` and `ghostBox`.
 * Uses a straight shaft when axis-aligned and a clean 3-segment orthogonal elbow when shifted.
 */
export function buildQuickAddGhostGeometry(
  sourceBox: QuickAddBox,
  side: QuickAddSide,
  ghostBox: QuickAddBox
): QuickAddGhostGeometry {
  const dir = SIDE_DIRECTION[side]
  const arrowStart = quickAddEdgeMidpoint(sourceBox, side)
  const rawEnd = quickAddEdgeMidpoint(ghostBox, OPPOSITE_SIDE[side])
  const arrowEnd = {
    x: rawEnd.x - dir.x * ARROW_END_INSET,
    y: rawEnd.y - dir.y * ARROW_END_INSET
  }

  const isHorizontal = side === 'left' || side === 'right'
  const perpDelta = isHorizontal
    ? Math.abs(arrowEnd.y - arrowStart.y)
    : Math.abs(arrowEnd.x - arrowStart.x)

  let shaftPath: string
  if (perpDelta < AXIS_ALIGN_TOLERANCE) {
    shaftPath = `M ${fmt(arrowStart.x)} ${fmt(arrowStart.y)} L ${fmt(arrowEnd.x)} ${fmt(arrowEnd.y)}`
  } else if (isHorizontal) {
    const midX = (arrowStart.x + arrowEnd.x) / 2
    shaftPath =
      `M ${fmt(arrowStart.x)} ${fmt(arrowStart.y)} ` +
      `L ${fmt(midX)} ${fmt(arrowStart.y)} ` +
      `L ${fmt(midX)} ${fmt(arrowEnd.y)} ` +
      `L ${fmt(arrowEnd.x)} ${fmt(arrowEnd.y)}`
  } else {
    const midY = (arrowStart.y + arrowEnd.y) / 2
    shaftPath =
      `M ${fmt(arrowStart.x)} ${fmt(arrowStart.y)} ` +
      `L ${fmt(arrowStart.x)} ${fmt(midY)} ` +
      `L ${fmt(arrowEnd.x)} ${fmt(midY)} ` +
      `L ${fmt(arrowEnd.x)} ${fmt(arrowEnd.y)}`
  }

  const angle = Math.atan2(dir.y, dir.x)
  const lx = arrowEnd.x - CHEVRON_WING_LENGTH * Math.cos(angle - CHEVRON_HALF_ANGLE_RAD)
  const ly = arrowEnd.y - CHEVRON_WING_LENGTH * Math.sin(angle - CHEVRON_HALF_ANGLE_RAD)
  const rx = arrowEnd.x - CHEVRON_WING_LENGTH * Math.cos(angle + CHEVRON_HALF_ANGLE_RAD)
  const ry = arrowEnd.y - CHEVRON_WING_LENGTH * Math.sin(angle + CHEVRON_HALF_ANGLE_RAD)
  const headPath = `M ${fmt(lx)} ${fmt(ly)} L ${fmt(arrowEnd.x)} ${fmt(arrowEnd.y)} L ${fmt(rx)} ${fmt(ry)}`

  return {
    side,
    box: ghostBox,
    arrowStart,
    arrowEnd,
    shaftPath,
    headPath
  }
}

/**
 * Fallback ghost-node box calculation in overlay pixels when SVG CTM projection is unavailable.
 */
export function fallbackGhostBox(
  sourceBox: QuickAddBox,
  side: QuickAddSide,
  scale: number
): QuickAddBox {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1
  const width = QUICK_ADD_NEW_NODE_HALF.hw * 2 * s
  const height = QUICK_ADD_NEW_NODE_HALF.hh * 2 * s
  const gap = QUICK_ADD_NEW_NODE_GAP * s

  let x: number
  let y: number
  switch (side) {
    case 'right':
      x = sourceBox.x + sourceBox.width + gap
      y = sourceBox.cy - height / 2
      break
    case 'left':
      x = sourceBox.x - gap - width
      y = sourceBox.cy - height / 2
      break
    case 'bottom':
      x = sourceBox.cx - width / 2
      y = sourceBox.y + sourceBox.height + gap
      break
    case 'top':
      x = sourceBox.cx - width / 2
      y = sourceBox.y - gap - height
      break
  }

  return {
    x,
    y,
    width,
    height,
    cx: x + width / 2,
    cy: y + height / 2
  }
}
