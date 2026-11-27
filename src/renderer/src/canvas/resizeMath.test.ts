import { describe, expect, it } from 'vitest'
import { resizeBox, type ResizeBox } from './resizeMath'

// Left 96, right 256, top 64, bottom 128 (centre 176,96; 160x64) — every edge on the 8px grid.
const start: ResizeBox = { x: 176, y: 96, w: 160, h: 64 }
const base = { minW: 48, minH: 28, grid: 8 }

describe('resizeBox', () => {
  it('bottom-right corner grows and anchors the top-left corner', () => {
    const r = resizeBox(start, 'br', { dx: 40, dy: 24 }, base)
    expect(r.w).toBe(200)
    expect(r.h).toBe(88)
    expect(r.x - r.w / 2).toBe(96)
    expect(r.y - r.h / 2).toBe(64)
  })

  it('top-left corner anchors the bottom-right corner', () => {
    const r = resizeBox(start, 'tl', { dx: -40, dy: -16 }, base)
    expect(r.x + r.w / 2).toBe(256)
    expect(r.y + r.h / 2).toBe(128)
    expect(r.w).toBe(200)
    expect(r.h).toBe(80)
  })

  it('an edge handle changes one dimension only', () => {
    const right = resizeBox(start, 'r', { dx: 48, dy: 99 }, base)
    expect(right).toEqual({ x: 200, y: 96, w: 208, h: 64 })
    const top = resizeBox(start, 't', { dx: 99, dy: -24 }, base)
    expect(top).toEqual({ x: 176, y: 84, w: 160, h: 88 })
  })

  it('snaps the moving edge to the grid, not the size', () => {
    const r = resizeBox(start, 'r', { dx: 13, dy: 0 }, base)
    expect(r.x + r.w / 2).toBe(272) // 256+13=269 → 272
  })

  it('never goes below the minimum size and keeps the anchor', () => {
    const r = resizeBox(start, 'br', { dx: -500, dy: -500 }, base)
    expect(r.w).toBe(48)
    expect(r.h).toBe(28)
    expect(r.x - r.w / 2).toBe(96)
    expect(r.y - r.h / 2).toBe(64)
    const l = resizeBox(start, 'l', { dx: 500, dy: 0 }, base)
    expect(l.w).toBe(48)
    expect(l.x + l.w / 2).toBe(256)
  })

  it('keeps the aspect ratio on a corner drag (Shift)', () => {
    const r = resizeBox(start, 'br', { dx: 80, dy: 0 }, { ...base, keepAspect: true })
    expect(r.w / r.h).toBeCloseTo(160 / 64, 5)
    expect(r.w).toBe(240)
    expect(r.h).toBe(96)
    expect(r.x - r.w / 2).toBe(96)
    expect(r.y - r.h / 2).toBe(64)
  })

  it('aspect lock with a tiny drag respects both minimums', () => {
    const r = resizeBox(start, 'br', { dx: -500, dy: -500 }, { ...base, keepAspect: true })
    expect(r.w).toBeGreaterThanOrEqual(48)
    expect(r.h).toBeGreaterThanOrEqual(28)
    expect(r.w / r.h).toBeCloseTo(160 / 64, 5)
  })

  it('aspect lock on an edge scales the other axis about the centre line', () => {
    const r = resizeBox(start, 'r', { dx: 80, dy: 0 }, { ...base, keepAspect: true })
    expect(r.w).toBe(240)
    expect(r.h).toBeCloseTo(96, 5)
    expect(r.y).toBe(96)
  })

  it('Alt resizes from the centre', () => {
    const r = resizeBox(start, 'br', { dx: 24, dy: 16 }, { ...base, fromCenter: true })
    expect(r.x).toBe(176)
    expect(r.y).toBe(96)
    expect(r.w).toBe(208)
    expect(r.h).toBe(96)
  })

  it('a circle (w = h, aspect locked) stays circular', () => {
    const c: ResizeBox = { x: 100, y: 100, w: 56, h: 56 }
    const r = resizeBox(c, 'br', { dx: 48, dy: 8 }, { ...base, keepAspect: true })
    expect(r.w).toBe(r.h)
  })
})
