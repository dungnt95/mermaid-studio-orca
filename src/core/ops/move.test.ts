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
  type ExtractedFlowDb,
  type Statement
} from '../flow'
import { applyPatches, type Patch } from '../patch'
import { moveStatement, type MoveDirection } from './move'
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

async function runAndVerify(
  before: string,
  op: (ctx: OpContext) => OpResult
): Promise<{
  after: string
  result: Extract<OpResult, { ok: true }>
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

  return { after, result: res, afterDb: verified.afterDb }
}

describe('ops/move.ts', () => {
  describe('moveStatement', () => {
    it('moves a standalone nodeDecl up and down across non-blank statements and skips blank lines', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]',
        '',
        '  B[Beta]',
        '  C[Gamma]',
        '  A --> B --> C'
      ].join('\n')

      const { after: movedDown } = await runAndVerify(before, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'down' })
      )
      expect(movedDown).toBe(
        ['flowchart LR', '', '  B[Beta]', '  A[Alpha]', '  C[Gamma]', '  A --> B --> C'].join('\n')
      )

      const { after: movedBack } = await runAndVerify(movedDown, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'up' })
      )
      expect(movedBack).toBe(
        ['flowchart LR', '', '  A[Alpha]', '  B[Beta]', '  C[Gamma]', '  A --> B --> C'].join('\n')
      )
    })

    it('moves nodeDecl across an edgeChain while keeping edge order identical', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]',
        '  B[Beta] --> C[Gamma]',
        '  C --> D[Delta]'
      ].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'down' })
      )

      expect(after).toBe(
        ['flowchart LR', '  B[Beta] --> C[Gamma]', '  A[Alpha]', '  C --> D[Delta]'].join('\n')
      )
      expect(afterDb.edges.map((e) => `${e.start}->${e.end}`)).toEqual(['B->C', 'C->D'])
    })

    it('moves across a sibling subgraph block without entering it', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]',
        '  subgraph S1[Group]',
        '    X --> Y',
        '  end',
        '  Z[Zeta]'
      ].join('\n')

      const { after: down } = await runAndVerify(before, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'down' })
      )
      expect(down).toBe(
        [
          'flowchart LR',
          '  subgraph S1[Group]',
          '    X --> Y',
          '  end',
          '  A[Alpha]',
          '  Z[Zeta]'
        ].join('\n')
      )

      const { after: up } = await runAndVerify(down, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'up' })
      )
      expect(up).toBe(before)
    })

    it('stays within subgraph scope and returns error at boundaries', async () => {
      const before = [
        'flowchart LR',
        '  subgraph S1[Group]',
        '    A[Alpha]',
        '    B[Beta]',
        '  end'
      ].join('\r\n')

      // At top of S1: cannot move up
      expect(moveStatement(makeCtx(before), { id: 'A', direction: 'up' }).ok).toBe(false)
      // At bottom of S1: cannot move down
      expect(moveStatement(makeCtx(before), { id: 'B', direction: 'down' }).ok).toBe(false)

      // Swap inside S1 preserving CRLF
      const { after } = await runAndVerify(before, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'down' })
      )
      expect(after).toBe(
        ['flowchart LR', '  subgraph S1[Group]', '    B[Beta]', '    A[Alpha]', '  end'].join(
          '\r\n'
        )
      )
    })

    it('errors at top-level boundaries and when moving an edgeChain across another edgeChain', () => {
      const topBoundary = makeCtx('flowchart LR\n  A[Alpha]\n  B[Beta]\n')
      expect(moveStatement(topBoundary, { id: 'A', direction: 'up' }).ok).toBe(false)
      expect(moveStatement(topBoundary, { id: 'B', direction: 'down' }).ok).toBe(false)

      const edgeConflict = makeCtx('flowchart LR\n  A --> B\n  C --> D\n')
      expect(moveStatement(edgeConflict, { id: 'A', direction: 'down' }).ok).toBe(false)
      expect(moveStatement(edgeConflict, { id: 'C', direction: 'up' }).ok).toBe(false)
    })

    it('allows moving an edge-only node past a non-edge statement without changing edge order', async () => {
      const before = ['flowchart LR', '  A[Alpha] --> B[Beta]', '  C[Gamma]'].join('\n')
      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'down' })
      )
      expect(after).toBe(['flowchart LR', '  C[Gamma]', '  A[Alpha] --> B[Beta]'].join('\n'))
      expect(afterDb.edges.map((e) => `${e.start}->${e.end}`)).toEqual(['A->B'])
    })

    it('blocks moving first declaration past a dependent class statement', () => {
      const ctx = makeCtx('flowchart LR\n  A[Alpha]\n  class A hot\n  classDef hot fill:#f00\n')
      expect(moveStatement(ctx, { id: 'A', direction: 'down' }).ok).toBe(false)
    })

    it('preserves multi-line @{} node declarations', async () => {
      const before = [
        'flowchart LR',
        '  A@{',
        '    shape: rect',
        '    label: "Alpha"',
        '  }',
        '  B[Beta]'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        moveStatement(ctx, { id: 'A', direction: 'down' })
      )
      expect(after).toBe(
        ['flowchart LR', '  B[Beta]', '  A@{', '    shape: rect', '    label: "Alpha"', '  }'].join(
          '\n'
        )
      )
    })
  })

  describe('property tests on generated & corpus flowcharts', () => {
    type MoveChoice = { nodePick: number; direction: MoveDirection }
    const moveOpArb: fc.Arbitrary<MoveChoice> = fc.record({
      nodePick: fc.nat(30),
      direction: fc.constantFrom<MoveDirection>('up', 'down')
    })

    it('verifies random moveStatement sequences on corpus flowcharts', async () => {
      const corpusDir = path.resolve(process.cwd(), 'test/corpus/flowchart')
      const manifest = JSON.parse(
        fs.readFileSync(path.join(corpusDir, 'manifest.json'), 'utf8')
      ) as {
        accepted: Array<{ file: string }>
      }

      const sampled: string[] = []
      for (let i = 0; i < manifest.accepted.length && sampled.length < 30; i += 30) {
        const text = fs.readFileSync(path.join(corpusDir, manifest.accepted[i].file), 'utf8')
        const ctx = makeCtx(text)
        if (ctx.model.headerStmtIndex !== undefined && ctx.model.nodes.size > 0) {
          sampled.push(text)
        }
      }
      expect(sampled.length).toBeGreaterThan(0)

      const seqs = fc.sample(fc.array(moveOpArb, { minLength: 4, maxLength: 6 }), {
        numRuns: sampled.length,
        seed: 20261116
      })

      for (let i = 0; i < sampled.length; i++) {
        let current = sampled[i]
        for (const choice of seqs[i]) {
          const ctx = makeCtx(current)
          const nodeIds = [...ctx.model.nodes.keys()]
          if (nodeIds.length === 0) continue
          const id = nodeIds[choice.nodePick % nodeIds.length]
          const res = moveStatement(ctx, { id, direction: choice.direction })
          if (!res.ok) continue

          assertPatchesValid(current.length, res.patches)
          const after = applyPatches(current, res.patches)
          assertUntouchedStatementsByteIdentical(current, ctx.statements, res.patches, after)

          const gate = await verifyOp(current, after, res.expectation)
          if (!gate.ok) {
            throw new Error(
              `Corpus[${i}] verifyOp failed for move(${id}, ${choice.direction}): ${gate.diffs.map((d) => d.detail).join('; ')}`
            )
          }
          const cmp = compareModel(buildModel(splitStatements(after)), gate.afterDb)
          if (!cmp.ok) {
            throw new Error(
              `Corpus[${i}] compareModel failed after move(${id}, ${choice.direction}): ${cmp.diffs.map((d) => d.detail).join('; ')}`
            )
          }
          current = after
        }
      }
    }, 60_000)
  })
})
