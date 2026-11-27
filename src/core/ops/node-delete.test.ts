// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { buildModel, splitStatements, verifyOp } from '../flow'
import { applyPatches, type Patch } from '../patch'
import { deleteNode } from './node-delete'
import type { OpContext } from './types'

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

describe('ops/node-delete.ts', () => {
  it('removes declarations, incident edges, & branches, class/style/click refs, and reindexes linkStyle', async () => {
    const before = [
      'flowchart LR',
      '  A[Alpha]',
      '  B[Beta]',
      '  A & B --> C[Gamma] --> D[Delta]',
      '  C --> E[Epsilon]',
      '  classDef hot fill:#f00',
      '  class A,B,C hot',
      '  class B hot',
      '  style B fill:#0f0',
      '  style C fill:#00f',
      '  click B,D "https://example.com"',
      '  click B "https://example.com/b"',
      '  linkStyle default stroke:#999',
      '  linkStyle 0,1,3 stroke:#f00',
      '  linkStyle 2 stroke:#00f',
      ''
    ].join('\n')

    // Edges before: 0: A->C, 1: B->C, 2: C->D, 3: C->E.
    // Delete B -> removes edge 1 (B->C); surviving edges: 0: A->C, 1: C->D, 2: C->E.
    const res = deleteNode(makeCtx(before), { ids: ['B'] })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const after = applyPatches(before, res.patches)
    expect(after).toBe(
      [
        'flowchart LR',
        '  A[Alpha]',
        '  A --> C[Gamma] --> D[Delta]',
        '  C --> E[Epsilon]',
        '  classDef hot fill:#f00',
        '  class A,C hot',
        '  style C fill:#00f',
        '  click D "https://example.com"',
        '  linkStyle default stroke:#999',
        '  linkStyle 0,2 stroke:#f00',
        '  linkStyle 1 stroke:#00f',
        ''
      ].join('\n')
    )
    assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
    const gate = await verifyOp(before, after, res.expectation)
    expect(gate.diffs).toEqual([])
    expect(gate.ok).toBe(true)
  })

  it('splits chains and preserves decorated or isolated surviving nodes when deleting middle node', async () => {
    const before = [
      'flowchart LR',
      '  A[Alpha] --> B[Beta] --> C[Gamma]',
      '  B --> D',
      '  linkStyle 2 stroke:#0f0',
      ''
    ].join('\n')

    const res = deleteNode(makeCtx(before), { ids: ['B'] })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const after = applyPatches(before, res.patches)
    expect(after).toBe(['flowchart LR', '  A[Alpha]', '  C[Gamma]', '  D', ''].join('\n'))
    assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
    const gate = await verifyOp(before, after, res.expectation)
    expect(gate.diffs).toEqual([])
    expect(gate.ok).toBe(true)
  })

  it('deletes a node inside a subgraph while keeping subgraph statements valid and intact', async () => {
    const before = [
      'flowchart LR',
      '  subgraph S1["Group One"]',
      '    direction TB',
      '    A[Alpha] --> B[Beta]',
      '    C[Gamma]',
      '  end',
      '  B --> D[Delta]',
      ''
    ].join('\n')

    const res = deleteNode(makeCtx(before), { ids: ['A'] })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const after = applyPatches(before, res.patches)
    expect(after).toBe(
      [
        'flowchart LR',
        '  subgraph S1["Group One"]',
        '    direction TB',
        '    B[Beta]',
        '    C[Gamma]',
        '  end',
        '  B --> D[Delta]',
        ''
      ].join('\n')
    )
    assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
    const gate = await verifyOp(before, after, res.expectation)
    expect(gate.diffs).toEqual([])
    expect(gate.ok).toBe(true)

    // Deleting the last node inside a subgraph keeps the subgraph block valid
    const sgOnly = 'flowchart LR\n  subgraph S1\n    A\n  end\n  B\n'
    const res2 = deleteNode(makeCtx(sgOnly), { ids: ['A'] })
    expect(res2.ok).toBe(true)
    if (!res2.ok) return
    const after2 = applyPatches(sgOnly, res2.patches)
    expect(after2).toBe('flowchart LR\n  subgraph S1\n  end\n  B\n')
    const gate2 = await verifyOp(sgOnly, after2, res2.expectation)
    expect(gate2.diffs).toEqual([])
    expect(gate2.ok).toBe(true)
  })

  it('deletes multiple nodes at once and preserves CRLF', async () => {
    const before = ['flowchart TD', '  A --> B', '  B --> C', '  C --> D', ''].join('\r\n')
    const res = deleteNode(makeCtx(before), { ids: ['A', 'C'] })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const after = applyPatches(before, res.patches)
    expect(after).toBe(['flowchart TD', '  B', '  D', ''].join('\r\n'))
    assertPatchesValidAndUntouchedByteIdentical(before, after, res.patches)
    const gate = await verifyOp(before, after, res.expectation)
    expect(gate.diffs).toEqual([])
    expect(gate.ok).toBe(true)
  })
})
