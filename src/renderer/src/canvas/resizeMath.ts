import { snapToGrid } from './manualLayout'

/** Which handle of the node's bounding box is dragged: corners `tl tr bl br`, edges `t r b l`. */
export type ResizeHandle = 'tl' | 't' | 'tr' | 'r' | 'br' | 'b' | 'bl' | 'l'

/** Centre-based box in root-SVG space (the space of Manual positions). */
export interface ResizeBox {
  x: number
  y: number
  w: number
  h: number
}

export interface ResizeOptions {
  minW: number
  minH: number
  /** Snap the moving edge(s) to this grid (0 / undefined = free). */
  grid?: number
  /** Keep the start aspect ratio (Shift; always on for circles). */
  keepAspect?: boolean
  /** Resize from the centre instead of the opposite side/corner (Alt). */
  fromCenter?: boolean
}

const hasLeft = (h: ResizeHandle): boolean => h === 'tl' || h === 'bl' || h === 'l'
const hasRight = (h: ResizeHandle): boolean => h === 'tr' || h === 'br' || h === 'r'
const hasTop = (h: ResizeHandle): boolean => h === 'tl' || h === 'tr' || h === 't'
const hasBottom = (h: ResizeHandle): boolean => h === 'bl' || h === 'br' || h === 'b'

/**
 * Resizes `start` by dragging `handle` by `(dx, dy)` (root-SVG units). The opposite side/corner
 * stays anchored (the centre with `fromCenter`); only the touched dimension(s) change for an edge
 * handle. Moving edges snap to the grid, and the result never gets smaller than the minimum.
 */
export function resizeBox(
  start: ResizeBox,
  handle: ResizeHandle,
  delta: { dx: number; dy: number },
  opts: ResizeOptions
): ResizeBox {
  const grid = opts.grid ?? 0
  const snap = (v: number): number => (grid > 0 ? snapToGrid(v, grid) : v)
  const L = start.x - start.w / 2
  const R = start.x + start.w / 2
  const T = start.y - start.h / 2
  const B = start.y + start.h / 2

  const affectsX = hasLeft(handle) || hasRight(handle)
  const affectsY = hasTop(handle) || hasBottom(handle)

  // Dragged size per axis (full size, before the anchor decides the position).
  let w = start.w
  let h = start.h
  if (affectsX) {
    const edge = hasLeft(handle) ? snap(L + delta.dx) : snap(R + delta.dx)
    const half = hasLeft(handle) ? start.x - edge : edge - start.x
    w = opts.fromCenter ? 2 * half : hasLeft(handle) ? R - edge : edge - L
  }
  if (affectsY) {
    const edge = hasTop(handle) ? snap(T + delta.dy) : snap(B + delta.dy)
    const half = hasTop(handle) ? start.y - edge : edge - start.y
    h = opts.fromCenter ? 2 * half : hasTop(handle) ? B - edge : edge - T
  }

  let minW = opts.minW
  let minH = opts.minH
  if (opts.keepAspect && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h
    let scale: number
    if (affectsX && affectsY) scale = Math.max(w / start.w, h / start.h)
    else if (affectsX) scale = w / start.w
    else scale = h / start.h
    // The aspect ratio fixes both minimums together.
    scale = Math.max(scale, minW / start.w, minH / start.h)
    w = start.w * scale
    h = w / ratio
    minW = 0
    minH = 0
  }
  w = Math.max(w, minW)
  h = Math.max(h, minH)

  // Place the box: anchored on the opposite side/corner, or around the centre.
  let x = start.x
  let y = start.y
  if (!opts.fromCenter) {
    if (affectsX) x = hasLeft(handle) ? R - w / 2 : L + w / 2
    if (affectsY) y = hasTop(handle) ? B - h / 2 : T + h / 2
    // An aspect-locked edge drag changes the other axis about its centre line (x/y unchanged).
  }
  return { x, y, w, h }
}
