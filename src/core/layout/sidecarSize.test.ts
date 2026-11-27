import { describe, expect, it } from 'vitest'
import {
  createEmptySidecar,
  parseSidecar,
  renameNode,
  serializeSidecar,
  setPositions
} from './sidecar'

const key = { index: 0, hash: 'h' }

describe('sidecar node size (w/h)', () => {
  it('round-trips an optional size and keeps size-less nodes unchanged', () => {
    const sc = setPositions(createEmptySidecar(), key, {
      A: { x: 1, y: 2, w: 200, h: 80 },
      B: { x: 3, y: 4 }
    })
    const back = parseSidecar(serializeSidecar(sc))
    expect(back?.blocks[0].nodes.A).toEqual({ x: 1, y: 2, w: 200, h: 80 })
    expect(back?.blocks[0].nodes.B).toEqual({ x: 3, y: 4 })
  })

  it('stays backwards compatible: a v1 file without sizes parses as before', () => {
    const raw =
      '{"version":1,"blocks":[{"key":{"index":0,"hash":"h"},"mode":"manual","nodes":{"A":{"x":1,"y":2}},"orphans":{}}]}'
    expect(parseSidecar(raw)?.blocks[0].nodes.A).toEqual({ x: 1, y: 2 })
  })

  it('drops malformed or half-set sizes instead of failing the file', () => {
    const raw = JSON.stringify({
      version: 1,
      blocks: [
        {
          key: { index: 0, hash: 'h' },
          mode: 'manual',
          nodes: {
            A: { x: 1, y: 2, w: 100 },
            B: { x: 1, y: 2, w: -5, h: 10 },
            C: { x: 1, y: 2, w: 'x', h: 10 },
            D: { x: 1, y: 2, w: 50, h: 40 }
          },
          orphans: {}
        }
      ]
    })
    const nodes = parseSidecar(raw)?.blocks[0].nodes
    expect(nodes?.A).toEqual({ x: 1, y: 2 })
    expect(nodes?.B).toEqual({ x: 1, y: 2 })
    expect(nodes?.C).toEqual({ x: 1, y: 2 })
    expect(nodes?.D).toEqual({ x: 1, y: 2, w: 50, h: 40 })
  })

  it('setPositions without a size clears a previous size (Reset size)', () => {
    const sized = setPositions(createEmptySidecar(), key, { A: { x: 1, y: 2, w: 9, h: 9 } })
    const reset = setPositions(sized, key, { A: { x: 1, y: 2 } }, { replace: true })
    expect(reset.blocks[0].nodes.A).toEqual({ x: 1, y: 2 })
  })

  it('keeps the size when a node is renamed', () => {
    const sized = setPositions(createEmptySidecar(), key, { A: { x: 1, y: 2, w: 9, h: 7 } })
    expect(renameNode(sized, 0, 'A', 'Z').blocks[0].nodes.Z).toEqual({ x: 1, y: 2, w: 9, h: 7 })
  })
})
