import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import {
  createEmptySidecar,
  createLayoutBlock,
  matchBlock,
  matchBlocks,
  parse,
  parseSidecar,
  pruneOrphans,
  removeNodes,
  renameNode,
  restoreNode,
  serialize,
  serializeSidecar,
  setBlockEngine,
  setBlockMode,
  setPositions,
  sidecarPathFor,
  type LayoutBlock,
  type LayoutSidecar
} from './sidecar'

const arbFiniteCoord = fc
  .double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true })
  .map((n) => (n === 0 ? 0 : n))

const arbSafeId = fc.oneof(
  fc.string({ minLength: 1, maxLength: 24 }),
  fc.constantFrom('A', 'B', 'node_1', '__proto__', 'constructor', 'toString', 'valueOf')
)

const arbNodeRecord = fc
  .array(fc.tuple(arbSafeId, fc.record({ x: arbFiniteCoord, y: arbFiniteCoord })), {
    maxLength: 15
  })
  .map((entries) => {
    const out: Record<string, { x: number; y: number }> = {}
    for (const [k, v] of entries) {
      Object.defineProperty(out, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true
      })
    }
    return out
  })

const arbOrphanRecord = fc
  .array(
    fc.tuple(
      arbSafeId,
      fc.record({
        x: arbFiniteCoord,
        y: arbFiniteCoord,
        removedAt: fc.integer({ min: 0, max: 2_000_000_000_000 })
      })
    ),
    { maxLength: 10 }
  )
  .map((entries) => {
    const out: Record<string, { x: number; y: number; removedAt: number }> = {}
    for (const [k, v] of entries) {
      Object.defineProperty(out, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true
      })
    }
    return out
  })

const arbBlock: fc.Arbitrary<LayoutBlock> = fc.record({
  key: fc.record({
    index: fc.integer({ min: 0, max: 50 }),
    hash: fc.string({ minLength: 0, maxLength: 64 })
  }),
  mode: fc.constantFrom<'auto' | 'manual'>('auto', 'manual'),
  nodes: arbNodeRecord,
  orphans: arbOrphanRecord
})

const arbSidecar: fc.Arbitrary<LayoutSidecar> = fc.record({
  version: fc.constant(1 as const),
  blocks: fc.array(arbBlock, { maxLength: 8 })
})

describe('sidecar.ts', () => {
  it('computes sidecar path and empty constructors', () => {
    expect(sidecarPathFor('/ws/flow.mmd')).toBe('/ws/flow.mmd.mermaid-layout.json')
    expect(createEmptySidecar()).toEqual({ version: 1, blocks: [] })
    expect(createLayoutBlock({ index: 0, hash: 'abc' }, 'manual')).toEqual({
      key: { index: 0, hash: 'abc' },
      mode: 'manual',
      nodes: {},
      orphans: {}
    })
  })

  describe('parseSidecar & serializeSidecar', () => {
    it('returns null on invalid JSON, non-object, wrong version, or invalid block schema', () => {
      expect(parseSidecar('')).toBeNull()
      expect(parseSidecar('{broken')).toBeNull()
      expect(parseSidecar('null')).toBeNull()
      expect(parseSidecar('[]')).toBeNull()
      expect(parseSidecar(123)).toBeNull()
      expect(parseSidecar({ version: 2, blocks: [] })).toBeNull()
      expect(parseSidecar({ version: '1', blocks: [] })).toBeNull()
      expect(parseSidecar({ version: 1, blocks: {} })).toBeNull()
      expect(parseSidecar({ version: 1, blocks: [null] })).toBeNull()
      expect(
        parseSidecar({
          version: 1,
          blocks: [{ key: { index: -1, hash: 'h' }, mode: 'manual', nodes: {}, orphans: {} }]
        })
      ).toBeNull()
      expect(
        parseSidecar({
          version: 1,
          blocks: [{ key: { index: 0.5, hash: 'h' }, mode: 'manual', nodes: {}, orphans: {} }]
        })
      ).toBeNull()
      expect(
        parseSidecar({
          version: 1,
          blocks: [{ key: { index: 0, hash: 99 }, mode: 'manual', nodes: {}, orphans: {} }]
        })
      ).toBeNull()
      expect(
        parseSidecar({
          version: 1,
          blocks: [{ key: { index: 0, hash: 'h' }, mode: 'elk', nodes: {}, orphans: {} }]
        })
      ).toBeNull()
      expect(
        parseSidecar({
          version: 1,
          blocks: [{ key: { index: 0, hash: 'h' }, mode: 'auto', nodes: 'bad', orphans: {} }]
        })
      ).toBeNull()
      expect(
        parseSidecar({
          version: 1,
          blocks: [{ key: { index: 0, hash: 'h' }, mode: 'auto', nodes: {}, orphans: [] }]
        })
      ).toBeNull()
    })

    it('is tolerant of missing orphans, extra fields, and corrupt individual node/orphan entries', () => {
      const raw = JSON.stringify({
        version: 1,
        extraTop: true,
        blocks: [
          {
            key: { index: 0, hash: 'h0', extraKey: 'ignored' },
            mode: 'manual',
            extraBlock: 42,
            nodes: {
              B: { x: 20, y: 40, extra: 'x' },
              Bad1: { x: 'nan', y: 10 },
              Bad2: null,
              A: { x: 10, y: -0 }
            },
            orphans: {
              OldOk: { x: 5, y: 6, removedAt: 1000 },
              OldBad: { x: 5, y: 6 }
            }
          },
          {
            key: { index: 1, hash: 'h1' },
            mode: 'auto',
            nodes: {}
          }
        ]
      })

      const parsed = parse(raw)
      expect(parsed).toEqual({
        version: 1,
        blocks: [
          {
            key: { index: 0, hash: 'h0' },
            mode: 'manual',
            nodes: {
              A: { x: 10, y: 0 },
              B: { x: 20, y: 40 }
            },
            orphans: {
              OldOk: { x: 5, y: 6, removedAt: 1000 }
            }
          },
          {
            key: { index: 1, hash: 'h1' },
            mode: 'auto',
            nodes: {},
            orphans: {}
          }
        ]
      })
    })

    it('serializes with deterministic sorted key order regardless of insertion order', () => {
      const s1: LayoutSidecar = {
        version: 1,
        blocks: [
          {
            key: { index: 0, hash: 'abc' },
            mode: 'manual',
            nodes: { Z: { y: 2, x: 1 }, A: { x: 3, y: 4 } },
            orphans: {
              O2: { removedAt: 20, y: 2, x: 1 },
              O1: { x: 5, y: 6, removedAt: 10 }
            }
          }
        ]
      }
      const s2: LayoutSidecar = {
        version: 1,
        blocks: [
          {
            mode: 'manual',
            orphans: {
              O1: { x: 5, y: 6, removedAt: 10 },
              O2: { x: 1, y: 2, removedAt: 20 }
            },
            nodes: { A: { x: 3, y: 4 }, Z: { x: 1, y: 2 } },
            key: { hash: 'abc', index: 0 }
          }
        ]
      }

      expect(serialize(s1)).toBe(serializeSidecar(s2))
      expect(serialize(s1).endsWith('\n')).toBe(true)
    })

    it('fuzzes serialize/parse roundtrip and arbitrary input tolerance with fast-check', () => {
      fc.assert(
        fc.property(arbSidecar, (sidecar) => {
          const json = serializeSidecar(sidecar)
          const reparsed = parseSidecar(json)
          expect(reparsed).not.toBeNull()
          expect(serializeSidecar(reparsed!)).toBe(json)
          expect(reparsed).toEqual(parseSidecar(sidecar))
        }),
        { numRuns: 300 }
      )

      fc.assert(
        fc.property(fc.string(), (arbitraryText) => {
          const parsed = parseSidecar(arbitraryText)
          expect(parsed === null || (parsed.version === 1 && Array.isArray(parsed.blocks))).toBe(
            true
          )
        }),
        { numRuns: 300 }
      )
    })
  })

  describe('matchBlock', () => {
    const sample: LayoutSidecar = {
      version: 1,
      blocks: [
        {
          key: { index: 0, hash: 'hash-0' },
          mode: 'manual',
          nodes: { A: { x: 0, y: 0 }, B: { x: 10, y: 0 }, C: { x: 20, y: 0 }, D: { x: 30, y: 0 } },
          orphans: {}
        },
        {
          key: { index: 1, hash: 'hash-1' },
          mode: 'manual',
          nodes: { X: { x: 0, y: 0 }, Y: { x: 10, y: 0 }, Z: { x: 20, y: 0 }, W: { x: 30, y: 0 } },
          orphans: {}
        }
      ]
    }

    it('matches exact hash first even if block index shifted', () => {
      const matched = matchBlock(sample, {
        index: 5,
        hash: 'hash-1',
        nodeIds: ['UNRELATED']
      })
      expect(matched?.key.hash).toBe('hash-1')
      expect(matched?.key.index).toBe(1)
    })

    it('falls back to index match when hash changed and overlap >= 50%', () => {
      // 2 of 4 nodes match = exactly 50%
      const matched = matchBlock(sample, {
        index: 0,
        hash: 'new-hash',
        nodeIds: ['A', 'B', 'N1', 'N2']
      })
      expect(matched?.key.index).toBe(0)
    })

    it('rejects index match when overlap < 50% and falls back to best overlap >= 50% or null', () => {
      // Index 0 has only 1/4 = 25% overlap, while index 1 has 3/4 = 75% overlap
      const matchedOther = matchBlock(sample, {
        index: 0,
        hash: 'changed',
        nodeIds: ['A', 'X', 'Y', 'Z']
      })
      expect(matchedOther?.key.index).toBe(1)

      // Neither reaches 50%
      const noMatch = matchBlock(sample, {
        index: 0,
        hash: 'changed',
        nodeIds: ['A', 'M1', 'M2', 'M3']
      })
      expect(noMatch).toBeNull()
    })

    it('supports single-block .mmd index 0 matching and returns null for empty sidecar', () => {
      const mmd: LayoutSidecar = {
        version: 1,
        blocks: [sample.blocks[0]]
      }
      expect(matchBlock(mmd, { index: 0, hash: 'hash-0', nodeIds: ['A'] })?.key.index).toBe(0)
      expect(
        matchBlock(createEmptySidecar(), { index: 0, hash: 'hash-0', nodeIds: ['A'] })
      ).toBeNull()
    })
  })

  describe('matchBlocks', () => {
    const mkBlock = (index: number, hash: string, ids: string[]): LayoutBlock => ({
      key: { index, hash },
      mode: 'manual',
      nodes: Object.fromEntries(ids.map((id, i) => [id, { x: i * 10, y: 0 }])),
      orphans: {}
    })

    it('returns null for empty sidecar or queries and keeps nodeIds lazy on Pass 1/2 hits', () => {
      const sidecar: LayoutSidecar = {
        version: 1,
        blocks: [mkBlock(0, 'h0', ['A', 'B']), mkBlock(1, 'h1', ['X', 'Y'])]
      }
      expect(
        matchBlocks(createEmptySidecar(), [
          {
            index: 0,
            hash: 'h0',
            nodeIds: () => {
              throw new Error('should not evaluate nodeIds on empty sidecar')
            }
          }
        ])
      ).toEqual([null])
      expect(matchBlocks(sidecar, [])).toEqual([])

      const lazy0 = vi.fn(() => ['A', 'B'])
      const lazy1 = vi.fn(() => ['X', 'Y'])
      const matched = matchBlocks(sidecar, [
        { index: 0, hash: 'h0', nodeIds: lazy0 },
        { index: 2, hash: 'h1', nodeIds: lazy1 }
      ])
      expect(matched).toEqual([sidecar.blocks[0], sidecar.blocks[1]])
      expect(lazy0).not.toHaveBeenCalled()
      expect(lazy1).not.toHaveBeenCalled()
    })

    it('prevents cross-block stealing when an unstyled block has >= 50% node overlap or identical hash', () => {
      const ownerOverlap = mkBlock(1, 'h1', ['Start', 'Maker', 'Checker', 'Post', 'Done'])
      const sidecarOverlap: LayoutSidecar = { version: 1, blocks: [ownerOverlap] }
      expect(
        matchBlocks(sidecarOverlap, [
          {
            index: 0,
            hash: 'new-block-hash',
            nodeIds: ['Start', 'Maker', 'Checker', 'Post', 'Other']
          },
          {
            index: 1,
            hash: 'h1',
            nodeIds: ['Start', 'Maker', 'Checker', 'Post', 'Done']
          }
        ])
      ).toEqual([null, ownerOverlap])

      const ownerSameHash = mkBlock(1, 'shared-hash', ['A', 'B'])
      const sidecarSameHash: LayoutSidecar = { version: 1, blocks: [ownerSameHash] }
      expect(
        matchBlocks(sidecarSameHash, [
          { index: 0, hash: 'shared-hash', nodeIds: ['A', 'B'] },
          { index: 1, hash: 'shared-hash', nodeIds: ['A', 'B'] }
        ])
      ).toEqual([null, ownerSameHash])
    })

    it('matches shifted blocks via Pass 2 (closest index delta first) without stealing', () => {
      const shiftedOwner = mkBlock(0, 'orig-hash', ['A', 'B', 'C'])
      expect(
        matchBlocks({ version: 1, blocks: [shiftedOwner] }, [
          { index: 0, hash: 'inserted-hash', nodeIds: ['A', 'B', 'C'] },
          { index: 1, hash: 'orig-hash', nodeIds: ['A', 'B', 'C'] }
        ])
      ).toEqual([null, shiftedOwner])

      const sbNearZero = mkBlock(0, 'dup-hash', ['A'])
      const sbNearFive = mkBlock(5, 'dup-hash', ['B'])
      expect(
        matchBlocks({ version: 1, blocks: [sbNearZero, sbNearFive] }, [
          { index: 2, hash: 'dup-hash', nodeIds: ['A'] },
          { index: 4, hash: 'dup-hash', nodeIds: ['B'] }
        ])
      ).toEqual([sbNearZero, sbNearFive])
    })

    it('matches in-place edited block via Pass 3 before any Pass 4 overlap steal', () => {
      const sb1 = mkBlock(1, 'old-hash', ['A', 'B', 'C', 'D'])
      expect(
        matchBlocks({ version: 1, blocks: [sb1] }, [
          // 100% overlap at index 0 must not steal index 1's 50% in-place edit
          { index: 0, hash: 'other-hash', nodeIds: ['A', 'B', 'C', 'D'] },
          { index: 1, hash: 'edited-hash', nodeIds: ['A', 'B', 'E', 'F'] }
        ])
      ).toEqual([null, sb1])
    })

    it('matches moved and edited blocks via Pass 4 by highest overlap then closest index', () => {
      const sb0 = mkBlock(0, 'h0', ['A', 'B', 'C', 'D'])
      const sb1 = mkBlock(2, 'h1', ['W', 'X', 'Y', 'Z'])
      expect(
        matchBlocks({ version: 1, blocks: [sb0, sb1] }, [
          { index: 1, hash: 'moved-0', nodeIds: ['A', 'B', 'C', 'E'] },
          { index: 3, hash: 'moved-1', nodeIds: ['W', 'X', 'Y', 'Z', 'Q'] }
        ])
      ).toEqual([sb0, sb1])

      // Higher overlap wins over closer index distance
      const single: LayoutSidecar = { version: 1, blocks: [sb0] }
      expect(
        matchBlocks(single, [
          { index: 1, hash: 'low-overlap', nodeIds: ['A', 'B', 'E', 'F'] },
          { index: 2, hash: 'high-overlap', nodeIds: ['A', 'B', 'C', 'E'] }
        ])
      ).toEqual([null, sb0])

      // Equal overlap prefers closest index distance
      const sbAtThree = mkBlock(3, 'h3', ['A', 'B', 'C', 'D'])
      expect(
        matchBlocks({ version: 1, blocks: [sbAtThree] }, [
          { index: 0, hash: 'far', nodeIds: ['A', 'B', 'C', 'E'] },
          { index: 2, hash: 'near', nodeIds: ['A', 'B', 'C', 'F'] }
        ])
      ).toEqual([null, sbAtThree])
    })
  })

  describe('mutations (renameNode, removeNodes, restoreNode, pruneOrphans, setPositions)', () => {
    const base: LayoutSidecar = {
      version: 1,
      blocks: [
        {
          key: { index: 0, hash: 'h0' },
          mode: 'manual',
          nodes: { A: { x: 10, y: 20 }, B: { x: 30, y: 40 }, C: { x: 50, y: 60 } },
          orphans: { Z: { x: 99, y: 88, removedAt: 1000 } }
        }
      ]
    }

    it('renames nodes and orphans immutably', () => {
      const next = renameNode(base, 0, 'A', 'A_renamed')
      expect(next.blocks[0].nodes).toEqual({
        A_renamed: { x: 10, y: 20 },
        B: { x: 30, y: 40 },
        C: { x: 50, y: 60 }
      })
      expect(base.blocks[0].nodes.A).toEqual({ x: 10, y: 20 })

      const orphanRenamed = renameNode(next, 0, 'Z', 'Z2')
      expect(orphanRenamed.blocks[0].orphans).toEqual({
        Z2: { x: 99, y: 88, removedAt: 1000 }
      })
    })

    it('moves removed nodes to orphans with timestamp and restores them', () => {
      const removed = removeNodes(base, 0, ['B', 'MISSING'], 5000)
      expect(removed.blocks[0].nodes).toEqual({
        A: { x: 10, y: 20 },
        C: { x: 50, y: 60 }
      })
      expect(removed.blocks[0].orphans).toEqual({
        B: { x: 30, y: 40, removedAt: 5000 },
        Z: { x: 99, y: 88, removedAt: 1000 }
      })

      const restored = restoreNode(removed, 0, 'B')
      expect(restored.blocks[0].nodes.B).toEqual({ x: 30, y: 40 })
      expect(restored.blocks[0].orphans.B).toBeUndefined()
      expect(restored.blocks[0].orphans.Z).toEqual({ x: 99, y: 88, removedAt: 1000 })
    })

    it('prunes orphans older than threshold', () => {
      const withOrphans = removeNodes(base, 0, ['B'], 9500)
      // Z at 1000 (age 9000), B at 9500 (age 500) when now = 10000
      const pruned = pruneOrphans(withOrphans, 2000, 10000)
      expect(pruned.blocks[0].orphans).toEqual({
        B: { x: 30, y: 40, removedAt: 9500 }
      })

      // Exact boundary (age === olderThanMs) is kept
      const boundary = pruneOrphans(withOrphans, 9000, 10000)
      expect(boundary.blocks[0].orphans.Z).toBeDefined()
    })

    it('sets positions (create, merge, replace) and updates hash/mode', () => {
      const created = setPositions(
        createEmptySidecar(),
        { index: 0, hash: 'h-init' },
        { A: { x: 100, y: 200 } }
      )
      expect(created.blocks).toHaveLength(1)
      expect(created.blocks[0]).toEqual({
        key: { index: 0, hash: 'h-init' },
        mode: 'manual',
        nodes: { A: { x: 100, y: 200 } },
        orphans: {}
      })

      const merged = setPositions(
        base,
        { index: 0, hash: 'h0-next' },
        { B: { x: 333, y: 444 }, Z: { x: 12, y: 34 } }
      )
      expect(merged.blocks[0].key.hash).toBe('h0-next')
      expect(merged.blocks[0].nodes).toEqual({
        A: { x: 10, y: 20 },
        B: { x: 333, y: 444 },
        C: { x: 50, y: 60 },
        Z: { x: 12, y: 34 }
      })
      // Setting Z clears Z from orphans
      expect(merged.blocks[0].orphans.Z).toBeUndefined()

      const replaced = setPositions(
        base,
        { index: 0, hash: 'h0-rep' },
        { Only: { x: 1, y: 2 } },
        { replace: true, mode: 'auto' }
      )
      expect(replaced.blocks[0].mode).toBe('auto')
      expect(replaced.blocks[0].nodes).toEqual({ Only: { x: 1, y: 2 } })

      const modeChanged = setBlockMode(replaced, 0, 'manual')
      expect(modeChanged.blocks[0].mode).toBe('manual')
    })

    it('persists and tolerantly parses per-block engine', () => {
      const base = createEmptySidecar()
      const withElk = setBlockEngine(base, 0, { index: 0, hash: 'h0' }, 'elk')
      expect(withElk.blocks[0].engine).toBe('elk')
      const serialized = serializeSidecar(withElk)
      const reparsed = parseSidecar(serialized)
      expect(reparsed?.blocks[0].engine).toBe('elk')

      // Invalid engine values in older/corrupt sidecars are ignored tolerantly
      const badEngine = JSON.stringify({
        version: 1,
        blocks: [
          { key: { index: 0, hash: 'h0' }, mode: 'auto', engine: 'unknown', nodes: {}, orphans: {} }
        ]
      })
      expect(parseSidecar(badEngine)?.blocks[0].engine).toBeUndefined()
    })
  })
})
