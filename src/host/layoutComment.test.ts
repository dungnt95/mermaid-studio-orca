import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { LayoutBlock } from '../core/layout/sidecar'
import {
  appendLayoutComment,
  decodeLayout,
  encodeLayout,
  stripLayoutComment
} from './layoutComment'

type Stored = Pick<LayoutBlock, 'mode' | 'engine' | 'nodes'>

describe('encode/decode', () => {
  it('is compact, sorted and integer-only', () => {
    const s: Stored = {
      mode: 'manual',
      engine: 'elk',
      nodes: { B: { x: 300.4, y: -0, w: 180.6, h: 60 }, A: { x: 120, y: 40.5 } }
    }
    expect(encodeLayout(s)).toBe('v2;e=elk;n=A:120,41;B:300,0,181x60')
    expect(decodeLayout(encodeLayout(s))).toEqual({
      mode: 'manual',
      engine: 'elk',
      nodes: { A: { x: 120, y: 41 }, B: { x: 300, y: 0, w: 181, h: 60 } }
    })
  })

  it('handles empty nodes, auto mode and missing engine', () => {
    expect(encodeLayout({ mode: 'manual', nodes: {} })).toBe('v2')
    expect(decodeLayout('v2')).toEqual({ mode: 'manual', nodes: {} })
    expect(encodeLayout({ mode: 'auto', engine: 'dagre', nodes: { A: { x: 1, y: 2 } } })).toBe(
      'v2;e=dagre;m=auto;n=A:1,2'
    )
    expect(decodeLayout('v2;m=auto')?.mode).toBe('auto')
  })

  it('escapes structural characters in ids and never emits %% or newlines', () => {
    const ids = ['a-b_c.d', 'Nút 1', 'x;y:z,w=v', '100%', '%%', 'a b\tc\nd', '__proto__', 'é😀']
    const nodes = Object.fromEntries(ids.map((id, i) => [id, { x: i, y: -i }]))
    const payload = encodeLayout({ mode: 'manual', nodes })
    expect(payload).not.toMatch(/%%|\n|\r/)
    const back = decodeLayout(payload)!
    expect(Object.keys(back.nodes).sort()).toEqual([...ids].sort())
    for (const [i, id] of ids.entries()) {
      expect(Object.getOwnPropertyDescriptor(back.nodes, id)?.value).toEqual({
        x: i,
        y: i === 0 ? 0 : -i
      })
    }
  })

  it('rejects other versions and skips malformed entries', () => {
    expect(decodeLayout('v1;n=A:1,2')).toBeNull()
    expect(decodeLayout('{"version":1}')).toBeNull()
    expect(decodeLayout('v2;n=A:1,2;B:x,2;C:1;D:1,2,0x5;E:3,4')?.nodes).toEqual({
      A: { x: 1, y: 2 },
      E: { x: 3, y: 4 }
    })
  })

  it('round-trips arbitrary ids and sizes', () => {
    const entry = fc.tuple(
      fc.string({ minLength: 1, maxLength: 8 }),
      fc.integer({ min: -5000, max: 5000 }),
      fc.integer({ min: -5000, max: 5000 }),
      fc.option(fc.tuple(fc.integer({ min: 1, max: 900 }), fc.integer({ min: 1, max: 900 })))
    )
    fc.assert(
      fc.property(
        fc.array(entry, { maxLength: 8 }),
        fc.constantFrom('manual', 'auto'),
        (es, mode) => {
          const nodes: Stored['nodes'] = {}
          for (const [id, x, y, sz] of es) {
            Object.defineProperty(nodes, id, {
              value: { x, y, ...(sz ? { w: sz[0], h: sz[1] } : {}) },
              enumerable: true,
              writable: true,
              configurable: true
            })
          }
          const s: Stored = { mode, nodes }
          const payload = encodeLayout(s)
          expect(payload).not.toMatch(/%%|[\r\n\u2028\u2029]/)
          expect(decodeLayout(payload)).toEqual(s)
        }
      )
    )
  })
})

describe('strip/append', () => {
  it('appends as the last line and strips it back', () => {
    expect(appendLayoutComment('flowchart TD\n  A-->B\n', 'v2')).toBe(
      'flowchart TD\n  A-->B\n%% studio-layout: v2\n'
    )
    expect(stripLayoutComment('flowchart TD\n%% studio-layout: v2\n')).toEqual({
      text: 'flowchart TD\n',
      payload: 'v2'
    })
  })

  it('handles a missing trailing newline symmetrically', () => {
    const joined = appendLayoutComment('flowchart TD\n  A-->B', 'v2')
    expect(joined).toBe('flowchart TD\n  A-->B\n%% studio-layout: v2')
    expect(stripLayoutComment(joined)).toEqual({ text: 'flowchart TD\n  A-->B', payload: 'v2' })
  })

  it('handles CRLF', () => {
    const joined = appendLayoutComment('a\r\nb\r\n', 'v2')
    expect(joined).toBe('a\r\nb\r\n%% studio-layout: v2\r\n')
    expect(stripLayoutComment(joined)).toEqual({ text: 'a\r\nb\r\n', payload: 'v2' })
    expect(stripLayoutComment('a\r\n%% studio-layout: v2')).toEqual({ text: 'a', payload: 'v2' })
  })

  it('replaces an existing comment and leaves other %% comments alone', () => {
    const t = 'flowchart TD\n%% my note\n  A-->B\n%% studio-layout: v2;n=A:1,1\n'
    expect(appendLayoutComment(t, 'v2;n=A:2,2')).toBe(
      'flowchart TD\n%% my note\n  A-->B\n%% studio-layout: v2;n=A:2,2\n'
    )
    expect(stripLayoutComment('flowchart TD\n%% my note\n')).toEqual({
      text: 'flowchart TD\n%% my note\n',
      payload: null
    })
  })

  it('works on comment-only and empty text', () => {
    expect(appendLayoutComment('', 'v2')).toBe('%% studio-layout: v2')
    expect(stripLayoutComment('%% studio-layout: v2')).toEqual({ text: '', payload: 'v2' })
  })
})
