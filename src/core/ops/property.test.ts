// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { buildModel, compareModel, splitStatements, verifyOp } from '../flow'
import { applyPatches, type Patch } from '../patch'
import {
  addNode,
  assignClass,
  connect,
  deleteEdge,
  deleteNode,
  renameLabel,
  setDirection,
  setEdgeKind,
  setEdgeLabel,
  setShape,
  type EdgeKind,
  type FlowDirection,
  type NodeShape,
  type OpContext,
  type OpResult
} from './index'

const ALL_EDGE_KINDS: readonly EdgeKind[] = [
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

const ALL_SHAPES: readonly NodeShape[] = [
  'rect',
  'round',
  'stadium',
  'subroutine',
  'cylinder',
  'circle',
  'double-circle',
  'diamond',
  'hexagon',
  'parallelogram',
  'parallelogram-alt',
  'trapezoid',
  'trapezoid-alt',
  'asymmetric'
]

const ALL_DIRECTIONS: readonly FlowDirection[] = ['TB', 'TD', 'BT', 'LR', 'RL']

const SAFE_LABELS = [
  'Alpha',
  'Step 1',
  'Node_2',
  'Check (v2)',
  '50% done',
  'A|B',
  'x & y',
  'say "hi"',
  'Done!'
]

const CLASS_NAMES = ['hot', 'muted', 'accent']

function makeCtx(text: string): OpContext {
  const statements = splitStatements(text)
  const model = buildModel(statements)
  return { text, statements, model }
}

function assertUntouchedByteIdentical(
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
      if (p.from === p.to) return p.from > stmt.start && p.from < stmt.end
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

type OpChoice =
  | { kind: 'renameLabel'; nodePick: number; label: string }
  | { kind: 'addNode'; withAfter: boolean; afterPick: number; shape: NodeShape; label: string }
  | { kind: 'deleteNode'; nodePick: number; count: number }
  | { kind: 'setShape'; nodePick: number; shape: NodeShape }
  | { kind: 'setDirection'; direction: FlowDirection }
  | { kind: 'assignClass'; nodePick: number; className: string | null }
  | { kind: 'connect'; fromPick: number; toPick: number; edgeKind: EdgeKind; label?: string }
  | { kind: 'deleteEdge'; edgePick: number }
  | { kind: 'setEdgeKind'; edgePick: number; edgeKind: EdgeKind }
  | { kind: 'setEdgeLabel'; edgePick: number; label: string | null }

const opChoiceArb: fc.Arbitrary<OpChoice> = fc.oneof(
  fc.record({
    kind: fc.constant('renameLabel' as const),
    nodePick: fc.nat(100),
    label: fc.constantFrom(...SAFE_LABELS)
  }),
  fc.record({
    kind: fc.constant('addNode' as const),
    withAfter: fc.boolean(),
    afterPick: fc.nat(100),
    shape: fc.constantFrom(...ALL_SHAPES),
    label: fc.constantFrom(...SAFE_LABELS)
  }),
  fc.record({
    kind: fc.constant('deleteNode' as const),
    nodePick: fc.nat(100),
    count: fc.integer({ min: 1, max: 2 })
  }),
  fc.record({
    kind: fc.constant('setShape' as const),
    nodePick: fc.nat(100),
    shape: fc.constantFrom(...ALL_SHAPES)
  }),
  fc.record({
    kind: fc.constant('setDirection' as const),
    direction: fc.constantFrom(...ALL_DIRECTIONS)
  }),
  fc.record({
    kind: fc.constant('assignClass' as const),
    nodePick: fc.nat(100),
    className: fc.option(fc.constantFrom(...CLASS_NAMES), { nil: null })
  }),
  fc.record({
    kind: fc.constant('connect' as const),
    fromPick: fc.nat(100),
    toPick: fc.nat(100),
    edgeKind: fc.constantFrom(...ALL_EDGE_KINDS),
    label: fc.option(fc.constantFrom(...SAFE_LABELS), { nil: undefined })
  }),
  fc.record({
    kind: fc.constant('deleteEdge' as const),
    edgePick: fc.nat(100)
  }),
  fc.record({
    kind: fc.constant('setEdgeKind' as const),
    edgePick: fc.nat(100),
    edgeKind: fc.constantFrom(...ALL_EDGE_KINDS)
  }),
  fc.record({
    kind: fc.constant('setEdgeLabel' as const),
    edgePick: fc.nat(100),
    label: fc.option(fc.constantFrom(...SAFE_LABELS), { nil: null })
  })
)

function runChosenOp(ctx: OpContext, choice: OpChoice): OpResult | null {
  const nodeIds = [...ctx.model.nodes.keys()]
  const edgeCount = ctx.model.edges.length

  switch (choice.kind) {
    case 'renameLabel': {
      if (nodeIds.length === 0) return null
      const id = nodeIds[choice.nodePick % nodeIds.length]
      return renameLabel(ctx, { id, label: choice.label })
    }
    case 'addNode': {
      const after =
        choice.withAfter && nodeIds.length > 0
          ? nodeIds[choice.afterPick % nodeIds.length]
          : undefined
      return addNode(ctx, { after, shape: choice.shape, label: choice.label })
    }
    case 'deleteNode': {
      if (nodeIds.length <= 1) return null
      const ids: string[] = []
      for (let i = 0; i < Math.min(choice.count, nodeIds.length - 1); i++) {
        ids.push(nodeIds[(choice.nodePick + i) % nodeIds.length])
      }
      return deleteNode(ctx, { ids })
    }
    case 'setShape': {
      if (nodeIds.length === 0) return null
      const id = nodeIds[choice.nodePick % nodeIds.length]
      return setShape(ctx, { id, shape: choice.shape })
    }
    case 'setDirection':
      return setDirection(ctx, { direction: choice.direction })
    case 'assignClass': {
      if (nodeIds.length === 0) return null
      const id = nodeIds[choice.nodePick % nodeIds.length]
      return assignClass(ctx, { ids: [id], className: choice.className })
    }
    case 'connect': {
      if (nodeIds.length === 0) return null
      const from = nodeIds[choice.fromPick % nodeIds.length]
      const to = nodeIds[choice.toPick % nodeIds.length]
      return connect(ctx, { from, to, kind: choice.edgeKind, label: choice.label })
    }
    case 'deleteEdge': {
      if (edgeCount === 0) return null
      return deleteEdge(ctx, { index: choice.edgePick % edgeCount })
    }
    case 'setEdgeKind': {
      if (edgeCount === 0) return null
      return setEdgeKind(ctx, { index: choice.edgePick % edgeCount, kind: choice.edgeKind })
    }
    case 'setEdgeLabel': {
      if (edgeCount === 0) return null
      return setEdgeLabel(ctx, { index: choice.edgePick % edgeCount, label: choice.label })
    }
  }
}

const smallFlowchartArb = fc
  .record({
    dir: fc.constantFrom<FlowDirection>('LR', 'TD', 'TB', 'RL'),
    eol: fc.constantFrom('\n', '\r\n'),
    withSubgraph: fc.boolean(),
    withAmp: fc.boolean(),
    withLinkStyle: fc.boolean()
  })
  .map(({ dir, eol, withSubgraph, withAmp, withLinkStyle }) => {
    const lines = [`flowchart ${dir}`]
    if (withSubgraph) {
      lines.push('  subgraph S1[Group]')
      lines.push('    A[Alpha] --> B(Beta)')
      lines.push('  end')
    } else {
      lines.push('  A[Alpha] --> B(Beta)')
    }
    if (withAmp) {
      lines.push('  B & C[Gamma] -->|step| D{Decide}')
    } else {
      lines.push('  B -->|step| C[Gamma] --> D{Decide}')
    }
    lines.push('  classDef hot fill:#f00,color:#fff')
    lines.push('  class A hot')
    if (withLinkStyle) {
      lines.push('  linkStyle 0 stroke:#00f')
      lines.push('  linkStyle default stroke:#999')
    }
    return lines.join(eol) + eol
  })

describe('ops property tests (all 10 ops)', () => {
  it('verifies random op sequences on random small flowcharts', async () => {
    await fc.assert(
      fc.asyncProperty(
        smallFlowchartArb,
        fc.array(opChoiceArb, { minLength: 5, maxLength: 10 }),
        async (initial, seq) => {
          let current = initial
          for (const choice of seq) {
            const ctx = makeCtx(current)
            const res = runChosenOp(ctx, choice)
            if (!res || !res.ok) continue

            const after = applyPatches(current, res.patches)
            assertUntouchedByteIdentical(current, after, res.patches)

            const afterStmts = splitStatements(after)
            expect(afterStmts.map((s) => s.text).join('')).toBe(after)

            const gate = await verifyOp(current, after, res.expectation)
            if (!gate.ok) {
              throw new Error(
                `verifyOp failed for ${choice.kind}: ${gate.diffs.map((d) => d.detail).join('; ')}\nBEFORE:\n${current}\nAFTER:\n${after}`
              )
            }
            const afterModel = buildModel(afterStmts)
            const cmp = compareModel(afterModel, gate.afterDb)
            if (!cmp.ok) {
              throw new Error(
                `compareModel failed after ${choice.kind}: ${cmp.diffs.map((d) => d.detail).join('; ')}\nAFTER:\n${after}`
              )
            }

            current = after
          }
        }
      ),
      { numRuns: 60, seed: 20261113 }
    )
  }, 60_000)

  it('verifies random op sequences on 100 sampled corpus flowcharts', async () => {
    const corpusDir = path.resolve(process.cwd(), 'test/corpus/flowchart')
    const manifest = JSON.parse(fs.readFileSync(path.join(corpusDir, 'manifest.json'), 'utf8')) as {
      accepted: Array<{ file: string }>
    }

    const step = 10
    const sampled: string[] = []
    for (let i = 0; i < manifest.accepted.length && sampled.length < 100; i += step) {
      const text = fs.readFileSync(path.join(corpusDir, manifest.accepted[i].file), 'utf8')
      const ctx = makeCtx(text)
      if (ctx.model.headerStmtIndex !== undefined && ctx.model.nodes.size > 0) {
        sampled.push(text)
      }
    }
    expect(sampled).toHaveLength(100)

    const seqs = fc.sample(fc.array(opChoiceArb, { minLength: 3, maxLength: 4 }), {
      numRuns: sampled.length,
      seed: 424242
    })

    for (let i = 0; i < sampled.length; i++) {
      let current = sampled[i]
      for (const choice of seqs[i]) {
        const ctx = makeCtx(current)
        const res = runChosenOp(ctx, choice)
        if (!res || !res.ok) continue

        const after = applyPatches(current, res.patches)
        assertUntouchedByteIdentical(current, after, res.patches)

        const afterStmts = splitStatements(after)
        expect(afterStmts.map((s) => s.text).join('')).toBe(after)

        const gate = await verifyOp(current, after, res.expectation)
        if (!gate.ok) {
          throw new Error(
            `Corpus[${i}] verifyOp failed for ${choice.kind}: ${gate.diffs.map((d) => d.detail).join('; ')}\nBEFORE:\n${current}\nAFTER:\n${after}`
          )
        }
        const cmp = compareModel(buildModel(afterStmts), gate.afterDb)
        if (!cmp.ok) {
          throw new Error(
            `Corpus[${i}] compareModel failed after ${choice.kind}: ${cmp.diffs.map((d) => d.detail).join('; ')}\nAFTER:\n${after}`
          )
        }
        current = after
      }
    }
  }, 120_000)
})
