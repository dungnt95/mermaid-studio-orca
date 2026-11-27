import { describe, expect, it } from 'vitest'
import { createLayoutBlock, type LayoutSidecar } from '../core/layout/sidecar'
import { mergeDocValues, merge3 } from './merge'

const base = 'a\nb\nc\nd\ne\n'

describe('merge3', () => {
  it('combines disjoint edits', () => {
    const r = merge3(base, 'A\nb\nc\nd\ne\n', 'a\nb\nc\nd\nE\n')
    expect(r).toEqual({ text: 'A\nb\nc\nd\nE\n', conflicted: false })
  })

  it('combines an insertion and a deletion', () => {
    const r = merge3(base, 'a\nx\nb\nc\nd\ne\n', 'a\nb\nc\ne\n')
    expect(r).toEqual({ text: 'a\nx\nb\nc\ne\n', conflicted: false })
  })

  it('applies identical edits once', () => {
    const r = merge3(base, 'a\nB\nc\nd\ne\n', 'a\nB\nc\nd\ne\n')
    expect(r).toEqual({ text: 'a\nB\nc\nd\ne\n', conflicted: false })
    const r2 = merge3(base, 'a\nB\nc\nd\ne\nz\n', 'a\nB\nc\nd\ne\n')
    expect(r2.text).toBe('a\nB\nc\nd\ne\nz\n')
    expect(r2.conflicted).toBe(false)
  })

  it('takes outside on overlapping different edits', () => {
    const r = merge3(base, 'a\nOUT\nc\nd\ne\n', 'a\nMINE\nc\nd\nE\n')
    expect(r).toEqual({ text: 'a\nOUT\nc\nd\nE\n', conflicted: true })
  })

  it('returns the changed side when only one changed', () => {
    expect(merge3(base, base, 'x\n')).toEqual({ text: 'x\n', conflicted: false })
    expect(merge3(base, 'y\n', base)).toEqual({ text: 'y\n', conflicted: false })
  })
})

function layoutOf(x: number): LayoutSidecar {
  const block = createLayoutBlock({ index: 0, hash: 'h' }, 'manual')
  block.nodes = { A: { x, y: 0 } }
  return { version: 1, blocks: [block] }
}

describe('mergeDocValues', () => {
  it('takes outside layout when mine did not change it', () => {
    const r = mergeDocValues(
      { text: 'a\n', layout: layoutOf(1) },
      { text: 'a\n', layout: layoutOf(2) },
      { text: 'a\nb\n', layout: layoutOf(1) }
    )
    expect(r.value.layout).toEqual(layoutOf(2))
    expect(r.value.text).toBe('a\nb\n')
    expect(r.conflicted).toBe(false)
  })

  it('keeps local layout after a drag', () => {
    const r = mergeDocValues(
      { text: 'a\n', layout: layoutOf(1) },
      { text: 'b\n', layout: layoutOf(2) },
      { text: 'a\n', layout: layoutOf(3) }
    )
    expect(r.value).toEqual({ text: 'b\n', layout: layoutOf(3) })
  })

  it('treats null and missing layout alike and reports text conflicts only', () => {
    const r = mergeDocValues(
      { text: 'a\n', layout: null },
      { text: 'o\n', layout: layoutOf(2) },
      { text: 'm\n', layout: null }
    )
    expect(r.value.layout).toEqual(layoutOf(2))
    expect(r.conflicted).toBe(true)
  })
})

describe('merge3 size guard', () => {
  it('falls back to the outside text, conflicted, when the changed region is huge', () => {
    const lines = (p: string): string => Array.from({ length: 2500 }, (_, i) => `${p}${i}`).join('\n')
    const r = merge3(lines('b'), lines('o'), lines('m'))
    expect(r).toEqual({ text: lines('o'), conflicted: true })
  })
})
