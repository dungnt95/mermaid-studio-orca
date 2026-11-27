// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  buildModel,
  compareModel,
  extractDb,
  splitStatements,
  verifyOp,
  type FlowModel
} from '../flow'
import { applyPatches, type Patch } from '../patch'
import {
  EDGE_CURVES,
  getEdgeAppearance,
  setEdgeArrow,
  setEdgeLine,
  setEdgeMeta,
  type EdgeHead,
  type EdgeLine
} from './index'
import type { OpContext, OpResult } from './types'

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
  run: (ctx: OpContext) => OpResult
): Promise<{ res: Extract<OpResult, { ok: true }>; next: string; afterModel: FlowModel }> {
  const ctx = makeCtx(text)
  const res = run(ctx)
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

describe('setEdgeArrow & setEdgeLine', () => {
  const heads: EdgeHead[] = ['none', 'arrow', 'circle', 'cross']
  const lines: EdgeLine[] = ['normal', 'thick', 'dotted']

  it('supports all head × both combinations across normal, thick, and dotted lines', async () => {
    for (const line of lines) {
      const baseOp = line === 'normal' ? '-->' : line === 'thick' ? '==>' : '-.->'
      const input = `flowchart LR\n  A ${baseOp} B\n`
      for (const head of heads) {
        for (const both of [false, true]) {
          const { afterModel } = await runAndVerify(input, (ctx) =>
            setEdgeArrow(ctx, { index: 0, head, both })
          )
          const app = getEdgeAppearance(afterModel, 0)
          expect(app.line).toBe(line)
          expect(app.head).toBe(head)
          expect(app.both).toBe(head === 'none' ? false : both)
        }
      }
    }
  })

  it('switches line styles while preserving arrowheads', async () => {
    const input = 'flowchart LR\n  A o--o B\n'
    const { next, afterModel } = await runAndVerify(input, (ctx) =>
      setEdgeLine(ctx, { index: 0, line: 'dotted' })
    )
    expect(next).toBe('flowchart LR\n  A o-.-o B\n')
    expect(getEdgeAppearance(afterModel, 0)).toEqual({
      head: 'circle',
      both: true,
      line: 'dotted'
    })
  })

  it('allows invisible line with none head, and rejects arrowheads on invisible', async () => {
    const openInput = 'flowchart LR\n  A --- B\n'
    const { next } = await runAndVerify(openInput, (ctx) =>
      setEdgeLine(ctx, { index: 0, line: 'invisible' })
    )
    expect(next).toBe('flowchart LR\n  A ~~~ B\n')

    const arrowCtx = makeCtx('flowchart LR\n  A --> B\n')
    const lineRes = setEdgeLine(arrowCtx, { index: 0, line: 'invisible' })
    expect(lineRes.ok).toBe(false)

    const invisCtx = makeCtx('flowchart LR\n  A ~~~ B\n')
    for (const head of ['arrow', 'circle', 'cross'] as const) {
      const arrowRes = setEdgeArrow(invisCtx, { index: 0, head, both: false })
      expect(arrowRes.ok).toBe(false)
    }
  })

  it('preserves inline labels and converts inline label to pipe for invisible', async () => {
    const input = 'flowchart LR\n  A -- yes --> B\n'
    const { next: dottedNext } = await runAndVerify(input, (ctx) =>
      setEdgeLine(ctx, { index: 0, line: 'dotted' })
    )
    expect(dottedNext).toBe('flowchart LR\n  A -. yes .-> B\n')

    const { next: dblNext } = await runAndVerify(dottedNext, (ctx) =>
      setEdgeArrow(ctx, { index: 0, head: 'circle', both: true })
    )
    expect(dblNext).toBe('flowchart LR\n  A o-. yes .-o B\n')

    const openInline = 'flowchart LR\n  A -- yes --- B\n'
    const { next: invisNext } = await runAndVerify(openInline, (ctx) =>
      setEdgeLine(ctx, { index: 0, line: 'invisible' })
    )
    expect(invisNext).toBe('flowchart LR\n  A ~~~|yes| B\n')
  })

  it('splits & groups cleanly and preserves linkStyle indices and edge ids', async () => {
    const input = ['flowchart LR', '  A & B e1@--> C & D', '  linkStyle 2 stroke:#0f0', ''].join(
      '\n'
    )
    const { afterModel } = await runAndVerify(input, (ctx) =>
      setEdgeArrow(ctx, { index: 2, head: 'cross', both: true })
    )
    expect(afterModel.edges).toHaveLength(4)
    expect(afterModel.edges[2].id).toBe('e1')
    expect(getEdgeAppearance(afterModel, 2)).toMatchObject({
      head: 'cross',
      both: true,
      line: 'normal',
      edgeId: 'e1'
    })
  })

  it('handles chains and CRLF without touching other edges', async () => {
    const input = 'flowchart LR\r\n  A -->|first| B --> C\r\n'
    const { next } = await runAndVerify(input, (ctx) =>
      setEdgeLine(ctx, { index: 1, line: 'thick' })
    )
    expect(next).toBe('flowchart LR\r\n  A -->|first| B ==> C\r\n')
  })
})

describe('setEdgeMeta & getEdgeAppearance', () => {
  it('assigns a unique id, inserts id@{...}, and does not create a node', async () => {
    const input = 'flowchart LR\n  e1[Node] --> B\n'
    const { next, afterModel } = await runAndVerify(input, (ctx) =>
      setEdgeMeta(ctx, { index: 0, animate: true, animation: 'fast', curve: 'linear' })
    )
    expect(next).toBe(
      'flowchart LR\n  e1[Node] e2@--> B\n  e2@{ animate: true, animation: fast, curve: linear }\n'
    )
    expect(afterModel.nodes.has('e2')).toBe(false)
    expect(getEdgeAppearance(afterModel, 0)).toEqual({
      head: 'arrow',
      both: false,
      line: 'normal',
      edgeId: 'e2',
      animate: true,
      animation: 'fast',
      curve: 'linear'
    })
  })

  it('inserts leading space when no whitespace precedes connector', async () => {
    const input = 'flowchart LR\n  A-->B\n'
    const { next } = await runAndVerify(input, (ctx) =>
      setEdgeMeta(ctx, { index: 0, animate: true })
    )
    expect(next).toBe('flowchart LR\n  A e1@-->B\n  e1@{ animate: true }\n')
  })

  it('edits existing metadata statement in place and removes it when all keys cleared', async () => {
    const input = 'flowchart LR\n  A e1@--> B\n  e1@{ animate: true }\n'
    const { next: step1 } = await runAndVerify(input, (ctx) =>
      setEdgeMeta(ctx, { index: 0, curve: 'stepAfter' })
    )
    expect(step1).toBe('flowchart LR\n  A e1@--> B\n  e1@{ animate: true, curve: stepAfter }\n')

    const { next: step2 } = await runAndVerify(step1, (ctx) =>
      setEdgeMeta(ctx, { index: 0, animate: null })
    )
    expect(step2).toBe('flowchart LR\n  A e1@--> B\n  e1@{ curve: stepAfter }\n')

    const { next: step3, afterModel } = await runAndVerify(step2, (ctx) =>
      setEdgeMeta(ctx, { index: 0, curve: null })
    )
    expect(step3).toBe('flowchart LR\n  A e1@--> B\n')
    expect(afterModel.edges[0].id).toBe('e1')
  })

  it('verifies all 12 EDGE_CURVES against mermaid 12.3.0', async () => {
    const input = 'flowchart LR\n  A --> B\n'
    for (const curve of EDGE_CURVES) {
      const { afterModel } = await runAndVerify(input, (ctx) =>
        setEdgeMeta(ctx, { index: 0, curve })
      )
      expect(getEdgeAppearance(afterModel, 0).curve).toBe(curve)
    }
  })

  it('splits & groups when targeting non-(M-1, 0) edge for setEdgeMeta', async () => {
    const input = 'flowchart LR\n  A & B --> C & D\n  linkStyle 0 stroke:#f00\n'
    const { afterModel } = await runAndVerify(input, (ctx) =>
      setEdgeMeta(ctx, { index: 0, animate: true, curve: 'basis' })
    )
    expect(afterModel.edges).toHaveLength(4)
    expect(getEdgeAppearance(afterModel, 0)).toMatchObject({
      edgeId: 'e1',
      animate: true,
      curve: 'basis'
    })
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
      if (ctx.model.edges.length > 0 && ctx.model.edges.length < 20) {
        samples.push(text)
      }
    }
    expect(samples.length).toBeGreaterThanOrEqual(25)

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: samples.length - 1 }),
        fc.nat(50),
        fc.constantFrom<'arrow' | 'line' | 'meta'>('arrow', 'line', 'meta'),
        async (idx, edgePick, opKind) => {
          const text = samples[idx]
          const ctx = makeCtx(text)
          const edgeIdx = edgePick % ctx.model.edges.length
          const edge = ctx.model.edges[edgeIdx]
          const beforeDb = await extractDb(text)

          let res: OpResult
          if (opKind === 'arrow') {
            res = setEdgeArrow(ctx, {
              index: edgeIdx,
              head: edge.connector.stroke === 'invisible' ? 'none' : 'circle',
              both: edge.connector.stroke !== 'invisible'
            })
          } else if (opKind === 'line') {
            res = setEdgeLine(ctx, { index: edgeIdx, line: 'dotted' })
          } else {
            res = setEdgeMeta(ctx, { index: edgeIdx, animate: true, curve: 'basis' })
          }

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
