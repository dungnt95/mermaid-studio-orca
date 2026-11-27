import { describe, expect, it } from 'vitest'
import { relayoutMembers } from './subgraphLayout'

describe('relayoutMembers', () => {
  it('lays members out like the candidate around their current centre, leaving others alone', () => {
    const current = {
      X: { x: 0, y: 0 },
      A: { x: 96, y: 208 },
      B: { x: 96, y: 304 },
      C: { x: 96, y: 400 }
    }
    const candidate = {
      X: { x: 999, y: 999 },
      A: { x: 16, y: 48 },
      B: { x: 112, y: 48 },
      C: { x: 208, y: 48 }
    }
    const next = relayoutMembers(current, candidate, ['A', 'B', 'C'])
    expect(next.X).toEqual({ x: 0, y: 0 })
    expect(next.B).toEqual({ x: 96, y: 304 })
    expect(next.A).toEqual({ x: 0, y: 304 })
    expect(next.A.y).toBe(next.C.y)
    expect(next.C.x - next.A.x).toBe(192)
  })

  it('returns the current positions when the candidate has none of the members', () => {
    const current = { A: { x: 1, y: 2 } }
    expect(relayoutMembers(current, {}, ['A'])).toBe(current)
  })
})
