// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { applyPatches, type Patch } from '../patch'
import {
  buildModel,
  compareModel,
  extractDb,
  splitStatements,
  verifyOp,
  type FlowModel
} from '../flow'
import type { OpContext, OpResult } from './types'
import { duplicateNode } from './index'

function makeCtx(text: string): OpContext {
  const statements = splitStatements(text)
  return { text, statements, model: buildModel(statements) }
}

function assertUntouchedByteIdentical(
  before: string,
  after: string,
  patches: readonly Patch[]
): void {
  const sorted = [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
  let bPos = 0
  let aPos = 0
  for (const p of sorted) {
    const unchangedLen = p.from - bPos
    expect(after.slice(aPos, aPos + unchangedLen)).toBe(before.slice(bPos, p.from))
    bPos = p.to
    aPos += unchangedLen + p.insert.length
  }
  expect(after.slice(aPos)).toBe(before.slice(bPos))
}

async function runAndVerify(
  text: string,
  id: string
): Promise<{ res: Extract<OpResult, { ok: true }>; next: string; afterModel: FlowModel }> {
  const ctx = makeCtx(text)
  const res = duplicateNode(ctx, { id })
  expect(res.ok).toBe(true)
  if (!res.ok) throw new Error(res.reason)
  const next = applyPatches(text, res.patches)
  assertUntouchedByteIdentical(text, next, res.patches)
  const check = await verifyOp(text, next, res.expectation)
  expect(check.diffs).toEqual([])
  expect(check.ok).toBe(true)
  const afterModel = buildModel(splitStatements(next))
  const cmp = compareModel(afterModel, check.afterDb)
  expect(cmp.diffs).toEqual([])
  return { res, next, afterModel }
}

describe('duplicateNode', () => {
  it('duplicates a node with bracket shape and label, without copying edges', async () => {
    const input = ['flowchart TD', '  A(Round Node) --> B[Target]', ''].join('\n')
    const { res, next, afterModel } = await runAndVerify(input, 'A')
    expect(res.selection).toEqual({ nodes: ['N1'] })
    expect(next).toBe(
      ['flowchart TD', '  A(Round Node) --> B[Target]', '  N1(Round Node)', ''].join('\n')
    )
    expect(afterModel.edges).toHaveLength(1)
  })

  it('duplicates a bare node preserving its displayed label', async () => {
    const input = 'flowchart LR\n  A --> B\n'
    const { next } = await runAndVerify(input, 'A')
    expect(next).toBe('flowchart LR\n  A --> B\n  N1[A]\n')
  })

  it('copies :::class, extra class statements, and style statements', async () => {
    const input = [
      'flowchart TD',
      '  classDef hot fill:#f96,stroke:#333',
      '  classDef bold stroke-width:3px',
      '  A[Alpha]:::hot --> B',
      '  class A bold',
      '  style A fill:#ff0,color:#000',
      ''
    ].join('\n')
    const { next } = await runAndVerify(input, 'A')
    expect(next).toContain('N1[Alpha]:::hot')
    expect(next).toContain('class N1 bold')
    expect(next).toContain('style N1 fill:#ff0,color:#000')
  })

  it('copies v11 @{} metadata nodes', async () => {
    const input = [
      'flowchart LR',
      '  A@{ shape: doc, label: "Spec Doc", icon: "fa:file" } --> B',
      ''
    ].join('\n')
    const { next } = await runAndVerify(input, 'A')
    expect(next).toContain('N1@{ shape: doc, label: "Spec Doc", icon: "fa:file" }')
  })

  it('copies bracket shape plus extra @{} metadata', async () => {
    const input = ['flowchart LR', '  A[Hello]', '  A@{ icon: "fa:star" }', ''].join('\n')
    const { next } = await runAndVerify(input, 'A')
    expect(next).toContain('N1[Hello]@{ icon: "fa:star" }')
  })

  it('emits classes as class statements when the copy carries @{} metadata (mermaid rejects @{...}:::cls)', async () => {
    const input = [
      'flowchart LR',
      '  classDef warn fill:#fee',
      '  A@{ shape: diamond, label: "Check" }',
      '  class A warn',
      ''
    ].join('\n')
    const { next } = await runAndVerify(input, 'A')
    expect(next).not.toMatch(/@\{[^}]*\}:::/)
    expect(next).toContain('class N1 warn')
  })

  it('inserts inside the same subgraph scope even if style is outside', async () => {
    const input = [
      'flowchart TD',
      '  subgraph sg1',
      '    A[Inside] --> B',
      '  end',
      '  style A fill:#abc',
      ''
    ].join('\n')
    const { next, afterModel } = await runAndVerify(input, 'A')
    expect(next).toBe(
      [
        'flowchart TD',
        '  subgraph sg1',
        '    A[Inside] --> B',
        '    N1[Inside]',
        '    style N1 fill:#abc',
        '  end',
        '  style A fill:#abc',
        ''
      ].join('\n')
    )
    const sg = afterModel.subgraphs.find((s) => s.id === 'sg1')
    expect(sg?.memberIds).toContain('N1')
  })

  it('preserves CRLF line endings and linkStyle indices', async () => {
    const input = 'flowchart LR\r\n  A[Start] --> B[End]\r\n  linkStyle 0 stroke:#f00\r\n'
    const { next } = await runAndVerify(input, 'A')
    expect(next).toBe(
      'flowchart LR\r\n  A[Start] --> B[End]\r\n  N1[Start]\r\n  linkStyle 0 stroke:#f00\r\n'
    )
  })

  it('does not copy implicit clickable class from click statements', async () => {
    const input = ['flowchart LR', '  A[Link] --> B', '  click A "https://example.com"', ''].join(
      '\n'
    )
    const { next } = await runAndVerify(input, 'A')
    expect(next).not.toContain(':::clickable')
  })

  it('returns ok:false for unknown node', () => {
    const ctx = makeCtx('flowchart LR\n  A --> B\n')
    const res = duplicateNode(ctx, { id: 'Missing' })
    expect(res.ok).toBe(false)
  })

  it('satisfies verifyOp and byte-identity across ~30 corpus samples', async () => {
    const corpusDir = path.resolve(process.cwd(), 'test/corpus/flowchart')
    const manifest = JSON.parse(fs.readFileSync(path.join(corpusDir, 'manifest.json'), 'utf8')) as {
      accepted: Array<{ file: string }>
    }

    const samples: string[] = []
    for (const entry of manifest.accepted) {
      if (samples.length >= 30) break
      const text = fs.readFileSync(path.join(corpusDir, entry.file), 'utf8')
      const ctx = makeCtx(text)
      if (ctx.model.nodes.size > 0 && ctx.model.nodes.size < 25) {
        samples.push(text)
      }
    }
    expect(samples.length).toBeGreaterThanOrEqual(25)

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: samples.length - 1 }),
        fc.nat(50),
        async (idx, pick) => {
          const text = samples[idx]
          const ctx = makeCtx(text)
          const nodeIds = [...ctx.model.nodes.keys()]
          const targetId = nodeIds[pick % nodeIds.length]
          const beforeDb = await extractDb(text)
          // Skip corpus samples with pre-existing duplicate-label quirks if any
          if (!beforeDb.vertices.has(targetId)) return
          const res = duplicateNode(ctx, { id: targetId })
          expect(res.ok).toBe(true)
          if (!res.ok) return
          const next = applyPatches(text, res.patches)
          assertUntouchedByteIdentical(text, next, res.patches)
          const check = await verifyOp(beforeDb, next, res.expectation)
          expect(check.diffs).toEqual([])
        }
      ),
      { numRuns: 30 }
    )
  }, 60_000)
})
