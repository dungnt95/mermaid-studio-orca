import { describe, expect, it } from 'vitest'
import {
  applyGroupDelta,
  hitTestMarquee,
  normalizeRect,
  nudgeStep,
  rectsIntersect,
  resolveMoveSet,
  snapGroupDelta,
  subgraphDescendants,
  type RectLike
} from './groupMove'

const r = (x: number, y: number, width = 40, height = 20): RectLike => ({ x, y, width, height })

describe('marquee hit-testing', () => {
  it('normalizes a rect dragged in any direction', () => {
    expect(normalizeRect(50, 40, 10, 5)).toEqual({ x: 10, y: 5, width: 40, height: 35 })
  })

  it('treats touching edges as non-intersecting', () => {
    expect(rectsIntersect(r(0, 0), r(40, 0))).toBe(false)
    expect(rectsIntersect(r(0, 0), r(39, 0))).toBe(true)
  })

  it('selects nodes that intersect and ignores the rest', () => {
    const hit = hitTestMarquee(
      normalizeRect(0, 0, 60, 30),
      [
        ['A', r(10, 10)],
        ['B', r(50, 10)],
        ['C', r(200, 200)]
      ],
      []
    )
    expect(hit.nodes).toEqual(['A', 'B'])
    expect(hit.clusters).toEqual([])
  })

  it('selects a subgraph only when it is fully inside the marquee', () => {
    const clusters: Array<[string, RectLike]> = [['sg', r(20, 20, 100, 80)]]
    expect(hitTestMarquee(normalizeRect(0, 0, 60, 60), [], clusters).clusters).toEqual([])
    expect(hitTestMarquee(normalizeRect(0, 0, 130, 110), [], clusters).clusters).toEqual(['sg'])
  })
})

describe('subgraph move set', () => {
  const subgraphs = [
    { id: 'outer', memberIds: ['A', 'inner'] },
    { id: 'inner', memberIds: ['B', 'C'] },
    { id: 'loop', memberIds: ['loop', 'D'] }
  ]

  it('collects nested subgraph members recursively', () => {
    const s = subgraphDescendants(subgraphs, 'outer')
    expect(s.nodes.sort()).toEqual(['A', 'B', 'C'])
    expect(s.clusters.sort()).toEqual(['inner', 'outer'])
  })

  it('survives self-referencing members', () => {
    expect(subgraphDescendants(subgraphs, 'loop').nodes).toEqual(['D'])
  })

  it('merges selected nodes with nodes of selected subgraphs without duplicates', () => {
    const set = resolveMoveSet({ nodes: ['A', 'X'], edges: [], clusters: ['inner'] }, subgraphs)
    expect(set.nodes.sort()).toEqual(['A', 'B', 'C', 'X'])
    expect(set.clusters).toEqual(['inner'])
  })
})

describe('group move math', () => {
  it('snaps by the anchor offset so relative layout is preserved', () => {
    // Anchor at 13,13 → target 13+7=20→24: delta 11 (not a grid multiple itself)
    const d = snapGroupDelta({ x: 13, y: 13 }, { dx: 7, dy: 7 })
    expect(d).toEqual({ dx: 11, dy: 11 })
    const moved = applyGroupDelta(
      { a: { x: 13, y: 13 }, b: { x: 33, y: 13 } },
      ['a', 'b'],
      d.dx,
      d.dy
    )
    expect(moved.a).toEqual({ x: 24, y: 24 })
    expect(moved.b.x - moved.a.x).toBe(20)
  })

  it('does not snap with Alt (snap=false)', () => {
    expect(snapGroupDelta({ x: 13, y: 13 }, { dx: 7.5, dy: 1 }, false)).toEqual({ dx: 7.5, dy: 1 })
  })

  it('translates only ids that have a position and leaves others untouched', () => {
    const next = applyGroupDelta({ a: { x: 0, y: 0 }, b: { x: 5, y: 5 } }, ['a', 'zzz'], 8, -8)
    expect(next).toEqual({ a: { x: 8, y: -8 }, b: { x: 5, y: 5 } })
  })

  it('nudges by one grid cell, Shift ×4', () => {
    expect(nudgeStep(false)).toBe(8)
    expect(nudgeStep(true)).toBe(32)
  })
})

describe('applyGroupDelta keeps a custom size', () => {
  it('moves the centre and leaves w/h untouched', () => {
    const next = applyGroupDelta({ A: { x: 10, y: 10, w: 120, h: 40 } }, ['A'], 8, -8)
    expect(next.A).toEqual({ x: 18, y: 2, w: 120, h: 40 })
  })
})
