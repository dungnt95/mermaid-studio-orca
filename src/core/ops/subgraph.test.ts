// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  buildModel,
  compareModel,
  splitStatements,
  verifyOp,
  type DbSubgraphSnapshot,
  type ExtractedFlowDb,
  type Statement
} from '../flow'
import { applyPatches, type Patch } from '../patch'
import type { FlowDirection } from './node'
import {
  createSubgraph,
  moveToSubgraph,
  renameSubgraph,
  setSubgraphDirection,
  ungroupSubgraph
} from './subgraph'
import type { OpContext, OpResult } from './types'

function makeCtx(text: string): OpContext {
  const statements = splitStatements(text)
  const model = buildModel(statements)
  return { text, statements, model }
}

function assertPatchesValid(textLength: number, patches: readonly Patch[]): void {
  let cursor = 0
  for (const p of patches) {
    expect(p.from).toBeGreaterThanOrEqual(cursor)
    expect(p.to).toBeGreaterThanOrEqual(p.from)
    expect(p.to).toBeLessThanOrEqual(textLength)
    cursor = p.to
  }
}

function assertUntouchedStatementsByteIdentical(
  before: string,
  stmts: readonly Statement[],
  patches: readonly Patch[],
  after: string
): void {
  const sorted = [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
  for (const s of stmts) {
    const touched = sorted.some((p) => {
      if (p.from === p.to) {
        return p.from > s.start && p.from < s.end
      }
      return p.from < s.end && p.to > s.start
    })
    if (touched) continue

    let delta = 0
    for (const p of sorted) {
      if (p.to <= s.start) {
        delta += p.insert.length - (p.to - p.from)
      }
    }
    const afterSlice = after.slice(s.start + delta, s.end + delta)
    expect(afterSlice).toBe(s.text)
    expect(s.text).toBe(before.slice(s.start, s.end))
  }
}

function normalizeSubgraphSnapshots(
  subgraphs: readonly DbSubgraphSnapshot[]
): Array<{ id: string; title: string; memberIds: string[]; direction?: string }> {
  return subgraphs
    .map((sg) => ({
      id: sg.id,
      title: sg.title,
      memberIds: [...sg.memberIds].sort(),
      direction: sg.direction
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

async function runAndVerify(
  before: string,
  op: (ctx: OpContext) => OpResult
): Promise<{
  after: string
  result: Extract<OpResult, { ok: true }>
  beforeDb: ExtractedFlowDb
  afterDb: ExtractedFlowDb
}> {
  const ctx = makeCtx(before)
  const res = op(ctx)
  if (!res.ok) {
    throw new Error(`Expected op to succeed, got failure: ${res.reason}`)
  }
  assertPatchesValid(before.length, res.patches)
  const after = applyPatches(before, res.patches)
  assertUntouchedStatementsByteIdentical(before, ctx.statements, res.patches, after)

  const verified = await verifyOp(before, after, res.expectation)
  expect(verified.diffs).toEqual([])
  expect(verified.ok).toBe(true)

  const afterModel = buildModel(splitStatements(after))
  const cmp = compareModel(afterModel, verified.afterDb)
  expect(cmp.diffs).toEqual([])
  expect(cmp.ok).toBe(true)

  return { after, result: res, beforeDb: verified.beforeDb, afterDb: verified.afterDb }
}

describe('ops/subgraph.ts', () => {
  describe('createSubgraph', () => {
    it('moves standalone nodeDecls into new subgraph S1 while keeping edges untouched', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]',
        '  C[Gamma]',
        '  B(Beta)',
        '  A --> B',
        '  B --> C'
      ].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        createSubgraph(ctx, { ids: ['A', 'B'], title: 'Core Group' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  subgraph S1[Core Group]',
          '    A[Alpha]',
          '    B(Beta)',
          '  end',
          '  C[Gamma]',
          '  A --> B',
          '  B --> C'
        ].join('\n')
      )
      expect(normalizeSubgraphSnapshots(afterDb.subgraphs)).toEqual([
        { id: 'S1', title: 'Core Group', memberIds: ['A', 'B'], direction: undefined }
      ])
    })

    it('adds bare id inside subgraph for edge-only nodes without moving edges', async () => {
      const before = ['flowchart LR', '  A[Alpha] --> B[Beta]', '  B --> C[Gamma]'].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        createSubgraph(ctx, { ids: ['A', 'B'] })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  subgraph S1',
          '    A',
          '    B',
          '  end',
          '  A[Alpha] --> B[Beta]',
          '  B --> C[Gamma]'
        ].join('\n')
      )
      expect(normalizeSubgraphSnapshots(afterDb.subgraphs)).toEqual([
        { id: 'S1', title: 'S1', memberIds: ['A', 'B'], direction: undefined }
      ])
    })

    it('splits & nodeDecl and skips existing S1 id + preserves CRLF', async () => {
      const before = [
        'flowchart TB',
        '  subgraph S1[Existing]',
        '    X[Existing Node]',
        '  end',
        '  A[Alpha] & B[Beta]',
        '  A --> B'
      ].join('\r\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        createSubgraph(ctx, { ids: ['A'], title: 'Special [1]' })
      )

      expect(after).toBe(
        [
          'flowchart TB',
          '  subgraph S1[Existing]',
          '    X[Existing Node]',
          '  end',
          '  subgraph S2["Special [1]"]',
          '    A[Alpha]',
          '  end',
          '  B[Beta]',
          '  A --> B'
        ].join('\r\n')
      )
      expect(normalizeSubgraphSnapshots(afterDb.subgraphs)).toEqual([
        { id: 'S1', title: 'Existing', memberIds: ['X'], direction: undefined },
        { id: 'S2', title: 'Special [1]', memberIds: ['A'], direction: undefined }
      ])
    })
  })

  describe('renameSubgraph', () => {
    it('renames bracketed, unbracketed, and anonymous subgraphs preserving ids', async () => {
      const bracketed = ['flowchart LR', '  subgraph S1[Old Title]', '    A --> B', '  end'].join(
        '\n'
      )
      const { after: a1, afterDb: db1 } = await runAndVerify(bracketed, (ctx) =>
        renameSubgraph(ctx, { id: 'S1', title: 'New Title' })
      )
      expect(a1).toContain('subgraph S1[New Title]')
      expect(normalizeSubgraphSnapshots(db1.subgraphs)).toEqual([
        { id: 'S1', title: 'New Title', memberIds: ['A', 'B'], direction: undefined }
      ])

      const unbracketed = ['flowchart LR', '  subgraph S1', '    A --> B', '  end'].join('\n')
      const { after: a2, afterDb: db2 } = await runAndVerify(unbracketed, (ctx) =>
        renameSubgraph(ctx, { id: 'S1', title: 'Named' })
      )
      expect(a2).toContain('subgraph S1[Named]')
      expect(db2.subgraphs[0]).toMatchObject({ id: 'S1', title: 'Named' })

      const anonymous = ['flowchart LR', '  subgraph Old Group', '    A --> B', '  end'].join('\n')
      const { after: a3, afterDb: db3 } = await runAndVerify(anonymous, (ctx) =>
        renameSubgraph(ctx, { id: 'subGraph0', title: 'SingleWord' })
      )
      expect(a3).toContain('subgraph subGraph0[SingleWord]')
      expect(db3.subgraphs[0]).toMatchObject({ id: 'subGraph0', title: 'SingleWord' })
    })
  })

  describe('moveToSubgraph', () => {
    it('moves nodes between subgraphs and out to top level', async () => {
      const before = [
        'flowchart LR',
        '  subgraph S1[One]',
        '    A[Alpha]',
        '    B[Beta]',
        '  end',
        '  subgraph S2[Two]',
        '    C[Gamma]',
        '  end',
        '  D[Delta]',
        '  A --> C'
      ].join('\n')

      // Top-level D into S1
      const { after: a1, afterDb: db1 } = await runAndVerify(before, (ctx) =>
        moveToSubgraph(ctx, { ids: ['D'], subgraphId: 'S1' })
      )
      expect(normalizeSubgraphSnapshots(db1.subgraphs)).toEqual([
        { id: 'S1', title: 'One', memberIds: ['A', 'B', 'D'], direction: undefined },
        { id: 'S2', title: 'Two', memberIds: ['C'], direction: undefined }
      ])

      // S1's A into S2
      const { after: a2, afterDb: db2 } = await runAndVerify(a1, (ctx) =>
        moveToSubgraph(ctx, { ids: ['A'], subgraphId: 'S2' })
      )
      expect(normalizeSubgraphSnapshots(db2.subgraphs)).toEqual([
        { id: 'S1', title: 'One', memberIds: ['B', 'D'], direction: undefined },
        { id: 'S2', title: 'Two', memberIds: ['A', 'C'], direction: undefined }
      ])

      // Move A out to top level (null)
      const { afterDb: db3 } = await runAndVerify(a2, (ctx) =>
        moveToSubgraph(ctx, { ids: ['A'], subgraphId: null })
      )
      expect(normalizeSubgraphSnapshots(db3.subgraphs)).toEqual([
        { id: 'S1', title: 'One', memberIds: ['B', 'D'], direction: undefined },
        { id: 'S2', title: 'Two', memberIds: ['C'], direction: undefined }
      ])
    })

    it('moves edge-only node into subgraph via bare id and safely exits edge-only node when edge order allows', async () => {
      const before = ['flowchart LR', '  subgraph S1[Group]', '    A --> B', '  end'].join('\n')

      const { after: a1, afterDb: db1 } = await runAndVerify(before, (ctx) =>
        moveToSubgraph(ctx, { ids: ['A'], subgraphId: null })
      )
      expect(normalizeSubgraphSnapshots(db1.subgraphs)).toEqual([
        { id: 'S1', title: 'Group', memberIds: ['B'], direction: undefined }
      ])
      expect(a1).toContain('  A --> B')

      // Edge-only node moved back into S1
      const topOnly = ['flowchart LR', '  subgraph S1[Group]', '    B', '  end', '  A --> B'].join(
        '\n'
      )
      const { afterDb: db2 } = await runAndVerify(topOnly, (ctx) =>
        moveToSubgraph(ctx, { ids: ['A'], subgraphId: 'S1' })
      )
      expect(normalizeSubgraphSnapshots(db2.subgraphs)).toEqual([
        { id: 'S1', title: 'Group', memberIds: ['A', 'B'], direction: undefined }
      ])
    })

    it('rejects moving an edge-trapped node out when exiting would reorder edges', () => {
      const ctx = makeCtx(
        [
          'flowchart LR',
          '  subgraph S1[Group]',
          '    X --> Y',
          '    A --> B',
          '    Y --> Z',
          '  end'
        ].join('\n')
      )
      const res = moveToSubgraph(ctx, { ids: ['A'], subgraphId: null })
      expect(res.ok).toBe(false)
    })
  })

  describe('setSubgraphDirection', () => {
    it('inserts, updates, and clears subgraph direction without touching nested subgraphs', async () => {
      const before = [
        'flowchart LR',
        '  subgraph Outer[Outer]',
        '    subgraph Inner[Inner]',
        '      direction BT',
        '      A --> B',
        '    end',
        '    C',
        '  end'
      ].join('\n')

      const { after: a1, afterDb: db1 } = await runAndVerify(before, (ctx) =>
        setSubgraphDirection(ctx, { id: 'Outer', direction: 'TB' })
      )
      expect(normalizeSubgraphSnapshots(db1.subgraphs)).toEqual([
        { id: 'Inner', title: 'Inner', memberIds: ['A', 'B'], direction: 'BT' },
        { id: 'Outer', title: 'Outer', memberIds: ['C', 'Inner'], direction: 'TB' }
      ])

      const { after: a2, afterDb: db2 } = await runAndVerify(a1, (ctx) =>
        setSubgraphDirection(ctx, { id: 'Outer', direction: 'RL' })
      )
      expect(normalizeSubgraphSnapshots(db2.subgraphs)).toEqual([
        { id: 'Inner', title: 'Inner', memberIds: ['A', 'B'], direction: 'BT' },
        { id: 'Outer', title: 'Outer', memberIds: ['C', 'Inner'], direction: 'RL' }
      ])

      const { afterDb: db3 } = await runAndVerify(a2, (ctx) =>
        setSubgraphDirection(ctx, { id: 'Outer', direction: null })
      )
      expect(normalizeSubgraphSnapshots(db3.subgraphs)).toEqual([
        { id: 'Inner', title: 'Inner', memberIds: ['A', 'B'], direction: 'BT' },
        { id: 'Outer', title: 'Outer', memberIds: ['C', 'Inner'], direction: undefined }
      ])
    })
  })

  describe('ungroupSubgraph', () => {
    it('removes subgraph/end lines, removes direct direction, and dedents members', async () => {
      const before = [
        'flowchart LR',
        '  subgraph S1[Group]',
        '    direction TB',
        '    A@{',
        '      shape: rect',
        '      label: "Alpha"',
        '    }',
        '    B[Beta]',
        '    A --> B',
        '  end',
        ''
      ].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        ungroupSubgraph(ctx, { id: 'S1' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A@{',
          '    shape: rect',
          '    label: "Alpha"',
          '  }',
          '  B[Beta]',
          '  A --> B',
          ''
        ].join('\n')
      )
      expect(afterDb.subgraphs).toEqual([])
      expect(afterDb.direction).toBe('LR')
    })

    it('preserves nested subgraph when ungrouping outer subgraph', async () => {
      const before = [
        'flowchart LR',
        '  subgraph Outer',
        '    direction RL',
        '    subgraph Inner',
        '      direction TB',
        '      A --> B',
        '    end',
        '  end',
        ''
      ].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        ungroupSubgraph(ctx, { id: 'Outer' })
      )

      expect(after).toBe(
        ['flowchart LR', '  subgraph Inner', '    direction TB', '    A --> B', '  end', ''].join(
          '\n'
        )
      )
      expect(normalizeSubgraphSnapshots(afterDb.subgraphs)).toEqual([
        { id: 'Inner', title: 'Inner', memberIds: ['A', 'B'], direction: 'TB' }
      ])
    })
  })

  describe('property tests on generated & corpus flowcharts', () => {
    type SgChoice =
      | { kind: 'createSubgraph'; pick: number; title?: string }
      | { kind: 'renameSubgraph'; sgPick: number; title: string }
      | { kind: 'moveToSubgraph'; nodePick: number; sgPick: number; toTop: boolean }
      | { kind: 'setSubgraphDirection'; sgPick: number; dir: FlowDirection | null }
      | { kind: 'ungroupSubgraph'; sgPick: number }

    const sgOpArb: fc.Arbitrary<SgChoice> = fc.oneof(
      fc.record({
        kind: fc.constant('createSubgraph' as const),
        pick: fc.nat(20),
        title: fc.constantFrom(undefined, 'Cluster', 'My Group')
      }),
      fc.record({
        kind: fc.constant('renameSubgraph' as const),
        sgPick: fc.nat(20),
        title: fc.constantFrom('Renamed', 'Step Two')
      }),
      fc.record({
        kind: fc.constant('moveToSubgraph' as const),
        nodePick: fc.nat(20),
        sgPick: fc.nat(20),
        toTop: fc.boolean()
      }),
      fc.record({
        kind: fc.constant('setSubgraphDirection' as const),
        sgPick: fc.nat(20),
        dir: fc.constantFrom<FlowDirection | null>('LR', 'TB', 'RL', null)
      }),
      fc.record({
        kind: fc.constant('ungroupSubgraph' as const),
        sgPick: fc.nat(20)
      })
    )

    function runSgChoice(ctx: OpContext, choice: SgChoice): OpResult | null {
      const nodeIds = [...ctx.model.nodes.keys()]
      const subgraphs = ctx.model.subgraphs
      switch (choice.kind) {
        case 'createSubgraph': {
          if (nodeIds.length === 0) return null
          const id = nodeIds[choice.pick % nodeIds.length]
          return createSubgraph(ctx, { ids: [id], title: choice.title })
        }
        case 'renameSubgraph': {
          if (subgraphs.length === 0) return null
          const sg = subgraphs[choice.sgPick % subgraphs.length]
          return renameSubgraph(ctx, { id: sg.id, title: choice.title })
        }
        case 'moveToSubgraph': {
          if (nodeIds.length === 0) return null
          if (!choice.toTop && subgraphs.length === 0) return null
          const id = nodeIds[choice.nodePick % nodeIds.length]
          const targetId = choice.toTop ? null : subgraphs[choice.sgPick % subgraphs.length].id
          return moveToSubgraph(ctx, { ids: [id], subgraphId: targetId })
        }
        case 'setSubgraphDirection': {
          if (subgraphs.length === 0) return null
          const sg = subgraphs[choice.sgPick % subgraphs.length]
          return setSubgraphDirection(ctx, { id: sg.id, direction: choice.dir })
        }
        case 'ungroupSubgraph': {
          if (subgraphs.length === 0) return null
          const sg = subgraphs[choice.sgPick % subgraphs.length]
          return ungroupSubgraph(ctx, { id: sg.id })
        }
      }
    }

    it('verifies random subgraph op sequences on corpus flowcharts', async () => {
      const corpusDir = path.resolve(process.cwd(), 'test/corpus/flowchart')
      const manifest = JSON.parse(
        fs.readFileSync(path.join(corpusDir, 'manifest.json'), 'utf8')
      ) as {
        accepted: Array<{ file: string }>
      }

      const sampled: string[] = []
      for (let i = 0; i < manifest.accepted.length && sampled.length < 25; i += 35) {
        const text = fs.readFileSync(path.join(corpusDir, manifest.accepted[i].file), 'utf8')
        const ctx = makeCtx(text)
        if (ctx.model.headerStmtIndex !== undefined && ctx.model.nodes.size > 0) {
          sampled.push(text)
        }
      }
      expect(sampled.length).toBeGreaterThan(0)

      const seqs = fc.sample(fc.array(sgOpArb, { minLength: 3, maxLength: 4 }), {
        numRuns: sampled.length,
        seed: 20261115
      })

      for (let i = 0; i < sampled.length; i++) {
        let current = sampled[i]
        for (const choice of seqs[i]) {
          const ctx = makeCtx(current)
          const res = runSgChoice(ctx, choice)
          if (!res || !res.ok) continue

          assertPatchesValid(current.length, res.patches)
          const after = applyPatches(current, res.patches)
          assertUntouchedStatementsByteIdentical(current, ctx.statements, res.patches, after)

          const gate = await verifyOp(current, after, res.expectation)
          if (!gate.ok) {
            throw new Error(
              `Corpus[${i}] verifyOp failed for ${choice.kind}: ${gate.diffs.map((d) => d.detail).join('; ')}`
            )
          }
          const cmp = compareModel(buildModel(splitStatements(after)), gate.afterDb)
          if (!cmp.ok) {
            throw new Error(
              `Corpus[${i}] compareModel failed after ${choice.kind}: ${cmp.diffs.map((d) => d.detail).join('; ')}`
            )
          }
          current = after
        }
      }
    }, 60_000)
  })
})
