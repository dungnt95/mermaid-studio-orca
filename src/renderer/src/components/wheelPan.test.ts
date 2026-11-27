import { describe, expect, it } from 'vitest'
import { classifyWheel, type WheelAction, type WheelEventLike } from './wheelPan'

function ev(o: Partial<WheelEventLike> = {}): WheelEventLike {
  return { deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, ...o }
}
const c = (e: WheelEventLike, scale = 1): WheelAction => classifyWheel(e, scale, 800, 600)

describe('classifyWheel', () => {
  it('plain vertical wheel pans Y', () => {
    expect(c(ev({ deltaY: 100 }))).toEqual({ kind: 'pan', dx: 0, dy: -100 })
    expect(c(ev({ deltaY: -40 }))).toEqual({ kind: 'pan', dx: 0, dy: 40 })
  })
  it('trackpad diagonal pans both axes', () => {
    expect(c(ev({ deltaX: 30, deltaY: 10 }))).toEqual({ kind: 'pan', dx: -30, dy: -10 })
  })
  it('shift maps deltaY to horizontal pan', () => {
    expect(c(ev({ deltaY: 120, shiftKey: true }))).toEqual({ kind: 'pan', dx: -120, dy: 0 })
    expect(c(ev({ deltaX: 50, shiftKey: true }))).toEqual({ kind: 'pan', dx: -50, dy: 0 })
  })
  it('meta zooms', () => {
    expect(c(ev({ deltaY: 10, metaKey: true }))).toEqual({ kind: 'zoom' })
  })
  it('ctrl (pinch) zooms, even with shift', () => {
    expect(c(ev({ deltaY: 10, ctrlKey: true }))).toEqual({ kind: 'zoom' })
    expect(c(ev({ deltaY: 10, ctrlKey: true, shiftKey: true }))).toEqual({ kind: 'zoom' })
  })
  it('normalizes deltaMode lines and pages', () => {
    expect(c(ev({ deltaY: 3, deltaMode: 1 }))).toEqual({ kind: 'pan', dx: 0, dy: -48 })
    expect(c(ev({ deltaY: 1, deltaMode: 2 }))).toEqual({ kind: 'pan', dx: 0, dy: -600 })
    expect(c(ev({ deltaY: 1, deltaMode: 2, shiftKey: true }))).toEqual({
      kind: 'pan',
      dx: -800,
      dy: 0
    })
  })
  it('divides by scale', () => {
    expect(c(ev({ deltaX: 100, deltaY: 50 }), 2)).toEqual({ kind: 'pan', dx: -50, dy: -25 })
    expect(c(ev({ deltaY: 100 }), 0)).toEqual({ kind: 'pan', dx: 0, dy: -100 })
  })
})
