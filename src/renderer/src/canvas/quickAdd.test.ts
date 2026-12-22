import { describe, expect, it } from 'vitest'
import { MANUAL_GRID_SIZE } from './manualLayout'
import {
  QUICK_ADD_COLLISION_MARGIN,
  QUICK_ADD_DRAG_THRESHOLD,
  QUICK_ADD_HANDLE_OFFSET,
  QUICK_ADD_NEW_NODE_GAP,
  QUICK_ADD_NEW_NODE_HALF,
  QUICK_ADD_SIDES,
  buildQuickAddGhostGeometry,
  computeQuickAddSvgTarget,
  detectNearbyQuickAddSide,
  fallbackGhostBox,
  quickAddEdgeMidpoint,
  quickAddHandleCoords,
  type QuickAddBox,
  type QuickAddSvgRect
} from './quickAdd'

function makeBox(x: number, y: number, width: number, height: number): QuickAddBox {
  return { x, y, width, height, cx: x + width / 2, cy: y + height / 2 }
}

function parsePathCoords(path: string): Array<{ cmd: string; x: number; y: number }> {
  const tokens = path.trim().split(/\s+/)
  const out: Array<{ cmd: string; x: number; y: number }> = []
  for (let i = 0; i < tokens.length; i += 3) {
    out.push({ cmd: tokens[i], x: Number(tokens[i + 1]), y: Number(tokens[i + 2]) })
  }
  return out
}

describe('quickAdd constants', () => {
  it('exports the expected layout and interaction constants', () => {
    expect(QUICK_ADD_SIDES).toEqual(['top', 'right', 'bottom', 'left'])
    expect(QUICK_ADD_HANDLE_OFFSET).toBe(18)
    expect(QUICK_ADD_NEW_NODE_GAP).toBe(80)
    expect(QUICK_ADD_COLLISION_MARGIN).toBe(16)
    expect(QUICK_ADD_NEW_NODE_HALF).toEqual({ hw: 68, hh: 27 })
    expect(QUICK_ADD_DRAG_THRESHOLD).toBe(5)
  })
})

describe('quickAddEdgeMidpoint & quickAddHandleCoords', () => {
  const box = makeBox(100, 200, 120, 60) // cx=160, cy=230

  it('returns exact midpoints for all 4 sides', () => {
    expect(quickAddEdgeMidpoint(box, 'top')).toEqual({ x: 160, y: 200 })
    expect(quickAddEdgeMidpoint(box, 'right')).toEqual({ x: 220, y: 230 })
    expect(quickAddEdgeMidpoint(box, 'bottom')).toEqual({ x: 160, y: 260 })
    expect(quickAddEdgeMidpoint(box, 'left')).toEqual({ x: 100, y: 230 })
  })

  it('offsets handles outward along each side with default and custom offset', () => {
    expect(quickAddHandleCoords(box, 'top')).toEqual({ x: 160, y: 182 })
    expect(quickAddHandleCoords(box, 'right')).toEqual({ x: 238, y: 230 })
    expect(quickAddHandleCoords(box, 'bottom')).toEqual({ x: 160, y: 278 })
    expect(quickAddHandleCoords(box, 'left')).toEqual({ x: 82, y: 230 })
    expect(quickAddHandleCoords(box, 'right', 24)).toEqual({ x: 244, y: 230 })
  })
})

describe('detectNearbyQuickAddSide', () => {
  const largeBox = makeBox(100, 100, 200, 120) // bandX=28, bandY=28; cx=200, cy=160
  const smallBox = makeBox(100, 100, 40, 24) // bandX=12, bandY=7.2; cx=120, cy=112

  it('returns null inside the central dead-zone of a large node', () => {
    expect(detectNearbyQuickAddSide({ x: 200, y: 160 }, largeBox)).toBeNull()
    // Just inside the dead-zone boundary (29px from top and left)
    expect(detectNearbyQuickAddSide({ x: 129, y: 129 }, largeBox)).toBeNull()
    expect(detectNearbyQuickAddSide({ x: 271, y: 191 }, largeBox)).toBeNull()
  })

  it('returns null inside the proportional dead-zone of a small node', () => {
    expect(detectNearbyQuickAddSide({ x: 120, y: 112 }, smallBox)).toBeNull()
    // 13px from left (> 12), 8px from top (> 7.2)
    expect(detectNearbyQuickAddSide({ x: 113, y: 108 }, smallBox)).toBeNull()
  })

  it('detects each side when inside the edge band and within 64px of the handle', () => {
    expect(detectNearbyQuickAddSide({ x: 200, y: 110 }, largeBox)).toBe('top')
    expect(detectNearbyQuickAddSide({ x: 290, y: 160 }, largeBox)).toBe('right')
    expect(detectNearbyQuickAddSide({ x: 200, y: 210 }, largeBox)).toBe('bottom')
    expect(detectNearbyQuickAddSide({ x: 110, y: 160 }, largeBox)).toBe('left')
  })

  it('does not activate an inside edge band if farther than 64px from that handle', () => {
    const wideBox = makeBox(0, 0, 400, 100) // top handle at (200, -18), left handle at (-18, 50)
    // Near top edge (y=5 <= 28) at x=50: dist to top handle = hypot(150, 23) ≈ 151.8 > 64;
    // dist to left edge = 50 > 28 so not in left band either.
    expect(detectNearbyQuickAddSide({ x: 50, y: 5 }, wideBox)).toBeNull()
  })

  it('activates outside the box within 56px of a handle and ignores beyond 56px', () => {
    // Right handle is at (318, 160)
    expect(detectNearbyQuickAddSide({ x: 318, y: 160 }, largeBox)).toBe('right')
    expect(detectNearbyQuickAddSide({ x: 374, y: 160 }, largeBox)).toBe('right') // dist = 56
    expect(detectNearbyQuickAddSide({ x: 375, y: 160 }, largeBox)).toBeNull() // dist = 57
  })

  it('breaks ties by picking the closest qualifying handle', () => {
    // Inside smallBox near top-left corner: (102, 102)
    // top handle = (120, 82), dist = hypot(18, 20) ≈ 26.91
    // left handle = (82, 112), dist = hypot(20, 10) ≈ 22.36 -> left is closer
    expect(detectNearbyQuickAddSide({ x: 102, y: 102 }, smallBox)).toBe('left')

    // Outside near top-right corner of a tall box: top handle closer than right handle
    const tallBox = makeBox(100, 100, 40, 120) // top=(120, 82), right=(158, 160)
    expect(detectNearbyQuickAddSide({ x: 145, y: 95 }, tallBox)).toBe('top')
  })

  it('respects a custom handle offset', () => {
    // Right handle with offset=30 is at (330, 160); point at (385, 160) is 55px away
    expect(detectNearbyQuickAddSide({ x: 385, y: 160 }, largeBox, 30)).toBe('right')
    expect(detectNearbyQuickAddSide({ x: 385, y: 160 }, largeBox, 18)).toBeNull()
  })
})

describe('computeQuickAddSvgTarget', () => {
  const source: QuickAddSvgRect = { x: 160, y: 80, hw: 68, hh: 27 }

  it('places cleanly on the grid in all 4 directions when unobstructed', () => {
    // dx = 68 + 68 + 80 = 216, dy = 27 + 27 + 80 = 134 -> snapped to 8px grid
    expect(computeQuickAddSvgTarget(source, 'right', [])).toEqual({ x: 376, y: 80 })
    expect(computeQuickAddSvgTarget(source, 'left', [])).toEqual({ x: -56, y: 80 })
    expect(computeQuickAddSvgTarget(source, 'bottom', [])).toEqual({ x: 160, y: 216 }) // 80+134=214 -> 216
    expect(computeQuickAddSvgTarget(source, 'top', [])).toEqual({ x: 160, y: -56 }) // 80-134=-54 -> -56
  })

  it('shifts perpendicular when the direct target slot is occupied', () => {
    const blocker: QuickAddSvgRect = { x: 376, y: 80, hw: 68, hh: 27 }
    const target = computeQuickAddSvgTarget(source, 'right', [source, blocker])
    // Same forward column (x=376), shifted perpendicularly clear of blocker (|y - 80| >= 70)
    expect(target.x).toBe(376)
    expect(Math.abs(target.y - blocker.y)).toBeGreaterThanOrEqual(
      blocker.hh + QUICK_ADD_NEW_NODE_HALF.hh + QUICK_ADD_COLLISION_MARGIN
    )
    expect(target.y % MANUAL_GRID_SIZE).toBe(0)
  })

  it('alternates perpendicular sides when both center and +side are blocked', () => {
    const obstacles: QuickAddSvgRect[] = [
      source,
      { x: 376, y: 80, hw: 68, hh: 27 },
      { x: 376, y: 208, hw: 68, hh: 27 }
    ]
    const target = computeQuickAddSvgTarget(source, 'right', obstacles)
    expect(target.x).toBe(376)
    expect(target.y).toBe(-48) // 80 - 2 * 64 = -48 (shift = -2)
  })

  it('advances forward along dir when the entire perpendicular sweep at k=0 is blocked', () => {
    // Wall covering y from -300 to +500 at x=376
    const wall: QuickAddSvgRect = { x: 376, y: 80, hw: 68, hh: 400 }
    const target = computeQuickAddSvgTarget(source, 'right', [source, wall])
    expect(target.x).toBeGreaterThanOrEqual(
      wall.x + wall.hw + QUICK_ADD_NEW_NODE_HALF.hw + QUICK_ADD_COLLISION_MARGIN
    )
    expect(target.y).toBe(80)
    expect(target.x % MANUAL_GRID_SIZE).toBe(0)
  })

  it('falls back to snapped start position if every candidate in the sweep is blocked', () => {
    const giantBlocker: QuickAddSvgRect = { x: 500, y: 80, hw: 2000, hh: 2000 }
    const target = computeQuickAddSvgTarget(source, 'right', [giantBlocker])
    expect(target).toEqual({ x: 376, y: 80 })
  })

  it('supports custom newHalf dimensions', () => {
    const target = computeQuickAddSvgTarget(source, 'right', [], { hw: 80, hh: 40 })
    // 160 + 68 + 80 + 80 = 388 -> snapped to 392
    expect(target).toEqual({ x: 392, y: 80 })
  })
})

describe('buildQuickAddGhostGeometry', () => {
  const sourceBox = makeBox(100, 100, 112, 50) // cx=156, cy=125

  it('builds a straight shaft and right-pointing open chevron when axis-aligned', () => {
    const ghostBox = makeBox(260, 100, 112, 50) // directly right, gap=48
    const geom = buildQuickAddGhostGeometry(sourceBox, 'right', ghostBox)

    expect(geom.side).toBe('right')
    expect(geom.box).toBe(ghostBox)
    expect(geom.arrowStart).toEqual({ x: 212, y: 125 })
    expect(geom.arrowEnd).toEqual({ x: 258, y: 125 }) // 2px inset back from x=260

    const shaft = parsePathCoords(geom.shaftPath)
    expect(shaft).toEqual([
      { cmd: 'M', x: 212, y: 125 },
      { cmd: 'L', x: 258, y: 125 }
    ])

    const head = parsePathCoords(geom.headPath)
    expect(head).toHaveLength(3)
    expect(head[1]).toEqual({ cmd: 'L', x: 258, y: 125 })
    expect(geom.headPath).not.toContain('Z')
    // Wings sit behind tipX (left of 258), symmetric around y=125, ~9px wing length
    expect(head[0].x).toBeLessThan(258)
    expect(head[2].x).toBeLessThan(258)
    expect(head[0].x).toBeCloseTo(head[2].x, 1)
    expect((head[0].y + head[2].y) / 2).toBeCloseTo(125, 1)
    expect(Math.hypot(head[1].x - head[0].x, head[1].y - head[0].y)).toBeCloseTo(9, 1)
  })

  it('treats perpendicular deltas smaller than 2px as straight', () => {
    const slightlyOffset = makeBox(260, 101.5, 112, 50)
    const geom = buildQuickAddGhostGeometry(sourceBox, 'right', slightlyOffset)
    expect(parsePathCoords(geom.shaftPath)).toHaveLength(2)
  })

  it('builds a 3-segment horizontal elbow when shifted vertically', () => {
    const shiftedGhost = makeBox(260, 220, 112, 50) // cy=245
    const geom = buildQuickAddGhostGeometry(sourceBox, 'right', shiftedGhost)

    expect(geom.arrowStart).toEqual({ x: 212, y: 125 })
    expect(geom.arrowEnd).toEqual({ x: 258, y: 245 })
    const midX = (212 + 258) / 2 // 235
    expect(parsePathCoords(geom.shaftPath)).toEqual([
      { cmd: 'M', x: 212, y: 125 },
      { cmd: 'L', x: midX, y: 125 },
      { cmd: 'L', x: midX, y: 245 },
      { cmd: 'L', x: 258, y: 245 }
    ])
  })

  it('builds a 3-segment vertical elbow for top/bottom sides when shifted horizontally', () => {
    const shiftedBottom = makeBox(220, 198, 112, 50) // cx=276, y=198
    const geom = buildQuickAddGhostGeometry(sourceBox, 'bottom', shiftedBottom)

    expect(geom.arrowStart).toEqual({ x: 156, y: 150 })
    expect(geom.arrowEnd).toEqual({ x: 276, y: 196 }) // 2px inset above y=198
    const midY = (150 + 196) / 2 // 173
    expect(parsePathCoords(geom.shaftPath)).toEqual([
      { cmd: 'M', x: 156, y: 150 },
      { cmd: 'L', x: 156, y: midY },
      { cmd: 'L', x: 276, y: midY },
      { cmd: 'L', x: 276, y: 196 }
    ])

    // Chevron wings sit above tipY=196 pointing down
    const head = parsePathCoords(geom.headPath)
    expect(head[0].y).toBeLessThan(196)
    expect(head[2].y).toBeLessThan(196)
    expect((head[0].x + head[2].x) / 2).toBeCloseTo(276, 1)
  })

  it('insets arrowEnd and orients chevron properly for left and top sides', () => {
    const leftGhost = makeBox(-60, 100, 112, 50) // right edge at x=52
    const leftGeom = buildQuickAddGhostGeometry(sourceBox, 'left', leftGhost)
    expect(leftGeom.arrowEnd).toEqual({ x: 54, y: 125 }) // 2px right of x=52
    const leftHead = parsePathCoords(leftGeom.headPath)
    expect(leftHead[0].x).toBeGreaterThan(54)
    expect(leftHead[2].x).toBeGreaterThan(54)

    const topGhost = makeBox(100, 2, 112, 50) // bottom edge at y=52
    const topGeom = buildQuickAddGhostGeometry(sourceBox, 'top', topGhost)
    expect(topGeom.arrowEnd).toEqual({ x: 156, y: 54 }) // 2px below y=52
    const topHead = parsePathCoords(topGeom.headPath)
    expect(topHead[0].y).toBeGreaterThan(54)
    expect(topHead[2].y).toBeGreaterThan(54)
  })
})

describe('fallbackGhostBox', () => {
  const sourceBox = makeBox(100, 200, 120, 60) // cx=160, cy=230

  it('places scaled ghost boxes on all 4 sides with exact gap', () => {
    const right = fallbackGhostBox(sourceBox, 'right', 1.5)
    expect(right).toEqual({
      x: 220 + 80 * 1.5,
      y: 230 - (54 * 1.5) / 2,
      width: 136 * 1.5,
      height: 54 * 1.5,
      cx: 220 + 80 * 1.5 + (136 * 1.5) / 2,
      cy: 230
    })

    const left = fallbackGhostBox(sourceBox, 'left', 1)
    expect(left).toEqual({
      x: 100 - 80 - 136,
      y: 230 - 27,
      width: 136,
      height: 54,
      cx: 100 - 80 - 68,
      cy: 230
    })

    const bottom = fallbackGhostBox(sourceBox, 'bottom', 2)
    expect(bottom).toEqual({
      x: 160 - 136,
      y: 260 + 160,
      width: 272,
      height: 108,
      cx: 160,
      cy: 260 + 160 + 54
    })

    const top = fallbackGhostBox(sourceBox, 'top', 1)
    expect(top).toEqual({
      x: 160 - 68,
      y: 200 - 80 - 54,
      width: 136,
      height: 54,
      cx: 160,
      cy: 200 - 80 - 27
    })
  })

  it('defaults non-positive or non-finite scales to 1', () => {
    const unit = fallbackGhostBox(sourceBox, 'right', 1)
    expect(fallbackGhostBox(sourceBox, 'right', 0)).toEqual(unit)
    expect(fallbackGhostBox(sourceBox, 'right', -2)).toEqual(unit)
    expect(fallbackGhostBox(sourceBox, 'right', Number.NaN)).toEqual(unit)
  })
})
