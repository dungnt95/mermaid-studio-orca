// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { buildModel, splitStatements, verifyOp } from '../flow'
import { applyPatches, type Patch } from '../patch'
import { connect, deleteEdge, setEdgeKind, setEdgeLabel } from './edge'
import type { EdgeKind, OpContext } from './types'

function makeCtx(text: string): OpContext {
  const statements = splitStatements(text)
  const model = buildModel(statements)
  return { text, statements, model }
}

function assertPatchesValidAndUntouchedByteIdentical(
  before: string,
  after: string,
  patches: readonly Patch[]
): void {
  const sorted = [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
  for (let i = 1; i < sorted.length; i++) {
    expect(sorted[i].from).toBeGreaterThanOrEqual(sorted[i - 1].to)
  }

  const stmts = splitStatements(before)
  for (const stmt of stmts) {
    const touched = sorted.some((p) => {
      if (p.from === p.to) {
        return p.from > stmt.start && p.from < stmt.end
      }
      return p.from < stmt.end && p.to > stmt.start
    })
    if (touched) continue

    let delta = 0
    for (const p of sorted) {
      if (p.to <= stmt.start) {
        delta += p.insert.length - (p.to - p.from)
      }
    }
    expect(after.slice(stmt.start + delta, stmt.end + delta)).toBe(stmt.text)
  }
}

describe('ops/edge.ts', () => {
  describe('connect', () => {
    it('inserts at end of edge region before metadata, preserves indent/CRLF, and keeps linkStyle indices stable', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha] --> B[Beta]',
        '  C[Gamma]',
        '  %% keep comment',
        '  classDef hot fill:#f00',
        '  linkStyle 0 stroke:#00f'
      ].join('\r\n')

      const ctx = makeCtx(before)
      const res = connect(ctx, { from: 'B', to: 'C', kind: 'dotted-arrow', label: 'next (1)' })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe(
        [
          'flowchart LR',
          '  A[Alpha] --> B[Beta]',
          '  B -.->|"next (1)"| C[Gamma]',
          '  C[Gamma]',
          '  %% keep comment',
          '  classDef hot fill:#f00',
          '  linkStyle 0 stroke:#00f'
        ]
          .join('\r\n')
          .replace(
            '  B -.->|"next (1)"| C[Gamma]\r\n  C[Gamma]',
            '  B -.->|"next (1)"| C\r\n  C[Gamma]'
          )
      )
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.diffs).toEqual([])
      expect(gate.ok).toBe(true)
      expect(res.selection).toEqual({ edges: [1] })
    })

    it('inserts outside subgraph when connecting across subgraph boundary', async () => {
      const before = ['flowchart LR', '  subgraph S1', '    A --> B', '  end', '  C', ''].join('\n')

      const res = connect(makeCtx(before), { from: 'B', to: 'C' })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe(
        ['flowchart LR', '  subgraph S1', '    A --> B', '  end', '  B --> C', '  C', ''].join('\n')
      )
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.ok).toBe(true)
    })

    it('supports all 10 EdgeKinds', async () => {
      const kinds: EdgeKind[] = [
        'arrow',
        'open',
        'dotted-arrow',
        'dotted',
        'thick-arrow',
        'thick',
        'circle',
        'cross',
        'bidirectional',
        'invisible'
      ]
      const before = 'flowchart LR\n  A\n  B\n'
      for (const kind of kinds) {
        const res = connect(makeCtx(before), { from: 'A', to: 'B', kind })
        expect(res.ok).toBe(true)
        if (!res.ok) continue
        const after = applyPatches(before, res.patches)
        const gate = await verifyOp(before, after, res.expectation)
        expect(gate.diffs).toEqual([])
        expect(gate.ok).toBe(true)
      }
    })
  })

  describe('deleteEdge', () => {
    it('keeps labeled node declarations on separate lines and reindexes linkStyle', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]:::hot -->|go| B(Beta)',
        '  B --> C',
        '  linkStyle default stroke:#333',
        '  linkStyle 0 stroke:#f00',
        '  linkStyle 1 stroke:#0f0',
        ''
      ].join('\n')

      const res = deleteEdge(makeCtx(before), { index: 0 })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe(
        [
          'flowchart LR',
          '  A[Alpha]:::hot',
          '  B(Beta)',
          '  B --> C',
          '  linkStyle default stroke:#333',
          '  linkStyle 0 stroke:#0f0',
          ''
        ].join('\n')
      )
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.diffs).toEqual([])
      expect(gate.ok).toBe(true)
    })

    it('preserves bare nodes that have no other declaration so nodes are not dropped', async () => {
      const before = 'flowchart LR\n  A --> B\n'
      const res = deleteEdge(makeCtx(before), { index: 0 })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe('flowchart LR\n  A\n  B\n')
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.diffs).toEqual([])
      expect(gate.ok).toBe(true)
    })

    it('splits multi-segment chain when deleting middle edge and reindexes linkStyle', async () => {
      const before = [
        'flowchart LR',
        '  A --> B --> C --> D',
        '  linkStyle 0,2 stroke:#00f',
        ''
      ].join('\n')

      const res = deleteEdge(makeCtx(before), { index: 1 })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe(
        ['flowchart LR', '  A --> B', '  C --> D', '  linkStyle 0,1 stroke:#00f', ''].join('\n')
      )
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.diffs).toEqual([])
      expect(gate.ok).toBe(true)
    })

    it('splits & group cleanly and preserves exact edge order and decorations', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha] & B -->|x| C[Cat] & D',
        '  linkStyle 0,3 stroke:#f00',
        ''
      ].join('\n')

      // Edges: 0: A->C, 1: A->D, 2: B->C, 3: B->D. Delete 0 (A->C).
      const res = deleteEdge(makeCtx(before), { index: 0 })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe(
        [
          'flowchart LR',
          '  A[Alpha] -->|x| D',
          '  B -->|x| C[Cat] & D',
          '  linkStyle 2 stroke:#f00',
          ''
        ].join('\n')
      )
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.diffs).toEqual([])
      expect(gate.ok).toBe(true)
    })
  })

  describe('setEdgeKind', () => {
    it('changes connector in place without touching chain neighbors or labels', async () => {
      const before = 'flowchart LR\n  A -->|go| B -- "step 2" --> C\n'
      const res0 = setEdgeKind(makeCtx(before), { index: 0, kind: 'thick-arrow' })
      expect(res0.ok).toBe(true)
      if (!res0.ok) return

      const after0 = applyPatches(before, res0.patches)
      expect(after0).toBe('flowchart LR\n  A ==>|go| B -- "step 2" --> C\n')
      assertPatchesValidAndUntouchedByteIdentical(before, after0, res0.patches)
      expect((await verifyOp(before, after0, res0.expectation)).ok).toBe(true)

      const res1 = setEdgeKind(makeCtx(after0), { index: 1, kind: 'dotted-arrow' })
      expect(res1.ok).toBe(true)
      if (!res1.ok) return

      const after1 = applyPatches(after0, res1.patches)
      expect(after1).toBe('flowchart LR\n  A ==>|go| B -. "step 2" .-> C\n')
      expect((await verifyOp(after0, after1, res1.expectation)).ok).toBe(true)
    })

    it('splits only the targeted segment in an & group while preserving exact edge order', async () => {
      const before = 'flowchart LR\n  A[One] & B -->|x| C & D\n  linkStyle 1 stroke:#f00\n'
      const res = setEdgeKind(makeCtx(before), { index: 1, kind: 'dotted-arrow' })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe(
        [
          'flowchart LR',
          '  A[One] -->|x| C',
          '  A -.->|x| D',
          '  B -->|x| C & D',
          '  linkStyle 1 stroke:#f00',
          ''
        ].join('\n')
      )
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.diffs).toEqual([])
      expect(gate.ok).toBe(true)
    })
  })

  describe('setEdgeLabel', () => {
    it('adds, edits, and removes labels while preferring existing pipe or inline form', async () => {
      const s0 = 'flowchart LR\n  A --> B\n  C -- old --> D\n'
      // Add label to A --> B (defaults to pipe)
      const r1 = setEdgeLabel(makeCtx(s0), { index: 0, label: 'go (1)' })
      expect(r1.ok).toBe(true)
      if (!r1.ok) return
      const s1 = applyPatches(s0, r1.patches)
      expect(s1).toBe('flowchart LR\n  A -->|"go (1)"| B\n  C -- old --> D\n')
      assertPatchesValidAndUntouchedByteIdentical(s0, s1, r1.patches)
      expect((await verifyOp(s0, s1, r1.expectation)).ok).toBe(true)

      // Update inline label on C -- old --> D (preserves inline form)
      const r2 = setEdgeLabel(makeCtx(s1), { index: 1, label: 'updated' })
      expect(r2.ok).toBe(true)
      if (!r2.ok) return
      const s2 = applyPatches(s1, r2.patches)
      expect(s2).toBe('flowchart LR\n  A -->|"go (1)"| B\n  C -- updated --> D\n')
      assertPatchesValidAndUntouchedByteIdentical(s1, s2, r2.patches)
      expect((await verifyOp(s1, s2, r2.expectation)).ok).toBe(true)

      // Remove pipe label
      const r3 = setEdgeLabel(makeCtx(s2), { index: 0, label: null })
      expect(r3.ok).toBe(true)
      if (!r3.ok) return
      const s3 = applyPatches(s2, r3.patches)
      expect(s3).toBe('flowchart LR\n  A --> B\n  C -- updated --> D\n')
      expect((await verifyOp(s2, s3, r3.expectation)).ok).toBe(true)

      // Remove inline label
      const r4 = setEdgeLabel(makeCtx(s3), { index: 1, label: null })
      expect(r4.ok).toBe(true)
      if (!r4.ok) return
      const s4 = applyPatches(s3, r4.patches)
      expect(s4).toBe('flowchart LR\n  A --> B\n  C --> D\n')
      expect((await verifyOp(s3, s4, r4.expectation)).ok).toBe(true)
    })

    it('splits & group when labeling one edge inside an & group', async () => {
      const before = 'flowchart LR\n  A & B --> C & D\n'
      const res = setEdgeLabel(makeCtx(before), { index: 2, label: 'mid' })
      expect(res.ok).toBe(true)
      if (!res.ok) return

      const after = applyPatches(before, res.patches)
      expect(after).toBe(
        ['flowchart LR', '  A --> C & D', '  B -->|mid| C', '  B --> D', ''].join('\n')
      )
      assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
      const gate = await verifyOp(before, after, res.expectation)
      expect(gate.diffs).toEqual([])
      expect(gate.ok).toBe(true)
    })
  })
})
