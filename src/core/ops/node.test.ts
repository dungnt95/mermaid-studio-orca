// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  buildModel,
  extractDb,
  shortShapeName,
  splitStatements,
  verifyOp,
  type Statement
} from '../flow'
import { applyPatches, type Patch } from '../patch'
import {
  addNode,
  assignClass,
  renameLabel,
  setDirection,
  setShape,
  type FlowDirection
} from './node'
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

/**
 * Verifies every statement whose interior `[s.start, s.end]` is untouched by any patch
 * appears byte-identically at its shifted offset in `after`.
 */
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
        // Zero-width insertion inside (s.start, s.end) touches `s`, whereas insertion at
        // `s.start` or `s.end` leaves `s`'s bytes intact.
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
): Promise<{ after: string; result: Extract<OpResult, { ok: true }> }> {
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
  return { after, result: res }
}

/** Shapes with a bracket syntax (`A[..]`, `A([..])`, ...). */
const BRACKET_SHAPES = [
  'rect',
  'rounded',
  'stadium',
  'fr-rect',
  'cyl',
  'circle',
  'dbl-circ',
  'diam',
  'hex',
  'lean-r',
  'lean-l',
  'trap-b',
  'trap-t',
  'odd'
]

/** Every distinct Mermaid shape in the shape menu catalogue. */
const ALL_SHAPES = [
  ...BRACKET_SHAPES,
  'text',
  'tri',
  'h-cyl',
  'sm-circ',
  'fr-circ',
  'f-circ',
  'notch-rect',
  'anchor',
  'tag-rect',
  'st-rect',
  'div-rect',
  'lin-rect',
  'flip-tri',
  'hourglass',
  'notch-pent',
  'sl-rect',
  'fork',
  'delay',
  'doc',
  'tag-doc',
  'docs',
  'brace',
  'brace-r',
  'braces',
  'cross-circ',
  'lin-doc',
  'lin-cyl',
  'win-pane',
  'curv-trap',
  'bow-rect',
  'bolt',
  'flag'
]

describe('ops/node.ts', () => {
  describe('renameLabel', () => {
    it('edits effective bracket label keeping shape, :::class, and @{}', async () => {
      const before = [
        'flowchart LR',
        '  A([Old Label]):::hot@{ icon: "star" } --> B[Keep]',
        '  B --> C'
      ].join('\n')

      const { after, result } = await runAndVerify(before, (ctx) =>
        renameLabel(ctx, { id: 'A', label: 'New (Label)!' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A(["New (Label)!"]):::hot@{ icon: "star" } --> B[Keep]',
          '  B --> C'
        ].join('\n')
      )
      expect(result.selection).toEqual({ nodes: ['A'] })
    })

    it('drops quotes when renaming a quoted label to a plain one', async () => {
      const before = 'flowchart LR\n  A["Old: (1)"] --> B'
      const { after } = await runAndVerify(before, (ctx) =>
        renameLabel(ctx, { id: 'A', label: 'Plain Label 1_2-3,.' })
      )
      expect(after).toBe('flowchart LR\n  A[Plain Label 1_2-3,.] --> B')
    })

    it('edits effective (last) label declaration across repeated declarations', async () => {
      const before = [
        'flowchart LR',
        '  A[First]:::c1',
        '  A(Second):::c2 --> B',
        '  A@{ shape: hexagon }'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        renameLabel(ctx, { id: 'A', label: 'Updated' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A[First]:::c1',
          '  A(Updated):::c2 --> B',
          '  A@{ shape: hexagon }'
        ].join('\n')
      )
    })

    it('edits @{ label: ... } metadata and adds label into @{ shape: ... } without clobbering shape', async () => {
      const withLabel = 'flowchart LR\n  A@{ shape: circle, label: "Old" }'
      const r1 = await runAndVerify(withLabel, (ctx) =>
        renameLabel(ctx, { id: 'A', label: 'Simple' })
      )
      expect(r1.after).toBe('flowchart LR\n  A@{ shape: circle, label: Simple }')

      const shapeOnly = 'flowchart LR\n  A@{ shape: circle }'
      const r2 = await runAndVerify(shapeOnly, (ctx) =>
        renameLabel(ctx, { id: 'A', label: 'A, B' })
      )
      expect(r2.after).toBe('flowchart LR\n  A@{ shape: circle, label: "A, B" }')
    })

    it('adds id[label] right after first statement mentioning a bare node with matching indent', async () => {
      const before = [
        'flowchart TD',
        '  subgraph S1',
        '    A:::cls1 --> B',
        '  end',
        '  B --> C'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        renameLabel(ctx, { id: 'A', label: 'Alpha Node' })
      )

      expect(after).toBe(
        [
          'flowchart TD',
          '  subgraph S1',
          '    A:::cls1 --> B',
          '    A[Alpha Node]',
          '  end',
          '  B --> C'
        ].join('\n')
      )
    })

    it('preserves CRLF and returns no-op when label is unchanged', async () => {
      const before = 'flowchart LR\r\n  A[Same] --> B\r\n'
      const r1 = await runAndVerify(before, (ctx) => renameLabel(ctx, { id: 'A', label: 'Same' }))
      expect(r1.result.patches).toEqual([])
      expect(r1.after).toBe(before)

      const bareCrlf = 'flowchart LR\r\n  A --> B\r\n'
      const r2 = await runAndVerify(bareCrlf, (ctx) =>
        renameLabel(ctx, { id: 'A', label: 'Alpha' })
      )
      expect(r2.after).toBe('flowchart LR\r\n  A --> B\r\n  A[Alpha]\r\n')
    })

    it('rejects unknown nodes and empty labels', () => {
      const ctx = makeCtx('flowchart LR\n  A --> B')
      expect(renameLabel(ctx, { id: 'Missing', label: 'X' }).ok).toBe(false)
      expect(renameLabel(ctx, { id: 'A', label: '   ' }).ok).toBe(false)
    })
  })

  describe('addNode', () => {
    it('adds N# before trailing classDef block with defaults and avoids collisions', async () => {
      const before = [
        'flowchart LR',
        '  N1[One] --> B[Two]',
        '',
        '  classDef hot fill:#f00',
        '  class N1 hot'
      ].join('\n')

      const { after, result } = await runAndVerify(before, (ctx) => addNode(ctx))

      expect(after).toBe(
        [
          'flowchart LR',
          '  N1[One] --> B[Two]',
          '  N2[New node]',
          '',
          '  classDef hot fill:#f00',
          '  class N1 hot'
        ].join('\n')
      )
      expect(result.selection).toEqual({ nodes: ['N2'] })
    })

    it('adds at end when there is no trailing classDef block', async () => {
      const before = 'flowchart LR\n  A[Start] --> B[End]'
      const { after, result } = await runAndVerify(before, (ctx) =>
        addNode(ctx, { shape: 'diamond', label: 'Check?' })
      )
      expect(after).toBe('flowchart LR\n  A[Start] --> B[End]\n  N1{"Check?"}')
      expect(result.selection).toEqual({ nodes: ['N1'] })
    })

    it('inserts node + edge after `after` last related statement and reindexes linkStyle', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha] --> B[Beta]',
        '  C[Gamma] --> D[Delta]',
        '  E[Epsilon] --> F[Zeta]',
        '  linkStyle 0 stroke:#0f0',
        '  linkStyle 1,2 stroke:#f00',
        '  linkStyle default stroke:#999'
      ].join('\n')

      const { after, result } = await runAndVerify(before, (ctx) =>
        addNode(ctx, { after: 'A', shape: 'round', label: 'Next Step' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A[Alpha] --> B[Beta]',
          '  N1(Next Step)',
          '  A --> N1',
          '  C[Gamma] --> D[Delta]',
          '  E[Epsilon] --> F[Zeta]',
          '  linkStyle 0 stroke:#0f0',
          '  linkStyle 2,3 stroke:#f00',
          '  linkStyle default stroke:#999'
        ].join('\n')
      )
      expect(result.selection).toEqual({ nodes: ['N1'] })
      expect(result.expectation.linkStyleMapping).toEqual({
        indexMap: { 0: 0, 1: 2, 2: 3 }
      })
    })

    it('supports every catalogue shape', async () => {
      for (const shape of ALL_SHAPES) {
        const before = 'flowchart LR\n  A --> B'
        const { result } = await runAndVerify(before, (ctx) =>
          addNode(ctx, { after: 'A', shape, label: `Shape ${shape}` })
        )
        expect(result.selection).toEqual({ nodes: ['N1'] })
      }
    })

    it('preserves CRLF and rejects invalid inputs', async () => {
      const before = 'flowchart LR\r\n  A --> B\r\n'
      const { after } = await runAndVerify(before, (ctx) => addNode(ctx, { after: 'A' }))
      expect(after).toBe('flowchart LR\r\n  A --> B\r\n  N1[New node]\r\n  A --> N1\r\n')

      expect(addNode(makeCtx('A --> B')).ok).toBe(false)
      expect(addNode(makeCtx('flowchart LR\n  A --> B'), { after: 'Missing' }).ok).toBe(false)
    })
    it('inserts after semicolon-separated statement cleanly', async () => {
      const before = 'flowchart LR\n  A --> B; C --> D'
      const { after } = await runAndVerify(before, (ctx) =>
        addNode(ctx, { after: 'A', label: 'Mid' })
      )
      expect(after).toBe('flowchart LR\n  A --> B; \n  N1[Mid]\n  A --> N1\nC --> D')
    })
  })

  describe('setShape', () => {
    it('Case 1: swaps brackets on bracket declarations preserving label, :::cls, and @{}', async () => {
      const before = 'flowchart LR\n  A[Start]:::hot@{ icon: "bolt" } --> B'
      const { after, result } = await runAndVerify(before, (ctx) =>
        setShape(ctx, { id: 'A', shape: 'stadium' })
      )
      expect(after).toBe('flowchart LR\n  A([Start]):::hot@{ icon: "bolt" } --> B')
      expect(result.selection).toEqual({ nodes: ['A'] })
    })

    it('Case 1: swaps across every bracket shape', async () => {
      for (const shape of BRACKET_SHAPES) {
        const before = 'flowchart LR\n  A[Alpha] --> B'
        await runAndVerify(before, (ctx) => setShape(ctx, { id: 'A', shape }))
      }
    })

    it('Case 2: edits shape value inside @{ shape: x } for every shape', async () => {
      for (const shape of ALL_SHAPES) {
        const before = 'flowchart LR\n  A@{ shape: diamond, label: "Check" } --> B'
        if (shape === 'diam') continue
        await runAndVerify(before, (ctx) => setShape(ctx, { id: 'A', shape }))
      }
    })

    it('Case 3: adds declaration for bare node right after first statement mentioning it', async () => {
      const before = 'flowchart LR\n  A --> B\n  B --> C'
      const { after } = await runAndVerify(before, (ctx) =>
        setShape(ctx, { id: 'A', shape: 'hexagon' })
      )
      expect(after).toBe('flowchart LR\n  A --> B\n  A{{A}}\n  B --> C')
    })

    it('edits only the effective (last) shape declaration when repeated', async () => {
      const before = [
        'flowchart LR',
        '  A[First]',
        '  A(Second) --> B',
        '  A@{ shape: circle }'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        setShape(ctx, { id: 'A', shape: 'diamond' })
      )

      expect(after).toBe(
        ['flowchart LR', '  A[First]', '  A(Second) --> B', '  A{Second}'].join('\n')
      )
    })

    it('is a no-op when node already has equivalent shape', async () => {
      const before = 'flowchart LR\n  A@{ shape: rect } --> B'
      const { result } = await runAndVerify(before, (ctx) =>
        setShape(ctx, { id: 'A', shape: 'rect' })
      )
      expect(result.patches).toEqual([])
    })
    it('quotes unquoted label when swapping brackets if needed and handles @{} without shape', async () => {
      const unquotedSpecial = 'flowchart LR\n  A[Check?] --> B'
      const r1 = await runAndVerify(unquotedSpecial, (ctx) =>
        setShape(ctx, { id: 'A', shape: 'round' })
      )
      expect(r1.after).toBe('flowchart LR\n  A("Check?") --> B')
      const metaNoShape = 'flowchart LR\n  A@{ label: "Only" } --> B'
      const r2 = await runAndVerify(metaNoShape, (ctx) =>
        setShape(ctx, { id: 'A', shape: 'diamond' })
      )
      expect(r2.after).toBe('flowchart LR\n  A@{ label: "Only", shape: diam } --> B')
    })
  })

  describe('extended Mermaid shapes', () => {
    it('round-trips rect -> doc -> rect restoring bracket syntax', async () => {
      const before = 'flowchart LR\n  A[Start] --> B'
      const toDoc = await runAndVerify(before, (ctx) => setShape(ctx, { id: 'A', shape: 'doc' }))
      expect(toDoc.after).toBe('flowchart LR\n  A@{ shape: doc, label: "Start" } --> B')
      const back = await runAndVerify(toDoc.after, (ctx) =>
        setShape(ctx, { id: 'A', shape: 'rect' })
      )
      expect(back.after).toBe(before)
    })

    it('keeps :::class and extra metadata when moving between bracket and @{} forms', async () => {
      const cls = await runAndVerify('flowchart LR\n  A[Start]:::hot --> B', (ctx) =>
        setShape(ctx, { id: 'A', shape: 'lin-doc' })
      )
      expect(cls.after).toBe('flowchart LR\n  A:::hot@{ shape: lin-doc, label: "Start" } --> B')

      const meta = await runAndVerify('flowchart LR\n  A[Start]@{ icon: "bolt" } --> B', (ctx) =>
        setShape(ctx, { id: 'A', shape: 'doc' })
      )
      expect(meta.after).toBe(
        'flowchart LR\n  A@{ icon: "bolt", shape: doc, label: "Start" } --> B'
      )

      const extra = await runAndVerify(
        'flowchart LR\n  A@{ shape: doc, label: "Start", icon: "bolt" } --> B',
        (ctx) => setShape(ctx, { id: 'A', shape: 'diam' })
      )
      expect(extra.after).toBe(
        'flowchart LR\n  A@{ shape: diam, label: "Start", icon: "bolt" } --> B'
      )
    })

    it('preserves labels that need quoting through the round trip', async () => {
      const before = 'flowchart LR\n  A["Check, #quot;this#quot;?"] --> B'
      const toDoc = await runAndVerify(before, (ctx) => setShape(ctx, { id: 'A', shape: 'doc' }))
      await runAndVerify(toDoc.after, (ctx) => setShape(ctx, { id: 'A', shape: 'rect' }))
    })

    it('adds @{} declaration for a bare node and treats aliases as the same shape', async () => {
      const bare = await runAndVerify('flowchart LR\n  A --> B', (ctx) =>
        setShape(ctx, { id: 'A', shape: 'doc' })
      )
      expect(bare.after).toBe('flowchart LR\n  A --> B\n  A@{ shape: doc }')

      const noop = await runAndVerify('flowchart LR\n  A@{ shape: document } --> B', (ctx) =>
        setShape(ctx, { id: 'A', shape: 'doc' })
      )
      expect(noop.result.patches).toEqual([])
    })

    it('addNode writes @{ shape, label } for shapes without bracket syntax', async () => {
      const { after, result } = await runAndVerify('flowchart LR\n  A --> B', (ctx) =>
        addNode(ctx, { after: 'A', shape: 'doc' })
      )
      expect(after).toBe(
        'flowchart LR\n  A --> B\n  N1@{ shape: doc, label: "New node" }\n  A --> N1'
      )
      expect(result.selection).toEqual({ nodes: ['N1'] })
    })

    it('resolves aliases to canonical short names and rejects unknown shapes', async () => {
      expect(shortShapeName('document')).toBe('doc')
      expect(shortShapeName('lean_right')).toBe('lean-r')
      expect(shortShapeName('inv_trapezoid')).toBe('trap-t')
      expect(shortShapeName('lin-doc')).toBe('lin-doc')
      const built = makeCtx('flowchart LR\n  A@{ shape: lin-doc } --> B')
      expect(shortShapeName(built.model.nodes.get('A')?.shape ?? '')).toBe('lin-doc')
      expect(setShape(built, { id: 'A', shape: 'nope' }).ok).toBe(false)
      expect(addNode(built, { shape: 'nope' }).ok).toBe(false)
    })

    it('every catalogue shape survives addNode + setShape + verifyOp', async () => {
      for (const shape of ALL_SHAPES) {
        await runAndVerify('flowchart LR\n  A[Alpha] --> B', (ctx) => addNode(ctx, { shape }))
        await runAndVerify('flowchart LR\n  A[Alpha] --> B', (ctx) =>
          setShape(ctx, { id: 'B', shape })
        )
      }
    })
  })

  describe('setDirection', () => {
    it('replaces existing header direction token', async () => {
      const before = 'flowchart LR\n  A --> B'
      const { after } = await runAndVerify(before, (ctx) => setDirection(ctx, { direction: 'BT' }))
      expect(after).toBe('flowchart BT\n  A --> B')
    })

    it('handles TD -> TB equivalence in db', async () => {
      const before = 'graph LR\n  A --> B'
      const { after } = await runAndVerify(before, (ctx) => setDirection(ctx, { direction: 'TD' }))
      expect(after).toBe('graph TD\n  A --> B')
    })

    it('inserts direction token when header has none and handles semicolon/elk headers', async () => {
      const bare = 'flowchart\n  A --> B'
      const r1 = await runAndVerify(bare, (ctx) => setDirection(ctx, { direction: 'LR' }))
      expect(r1.after).toBe('flowchart LR\n  A --> B')

      const inline = 'flowchart LR; A --> B'
      const r2 = await runAndVerify(inline, (ctx) => setDirection(ctx, { direction: 'RL' }))
      expect(r2.after).toBe('flowchart RL; A --> B')

      const elk = 'flowchart-elk TD\n  A --> B'
      const r3 = await runAndVerify(elk, (ctx) => setDirection(ctx, { direction: 'LR' }))
      expect(r3.after).toBe('flowchart-elk LR\n  A --> B')
    })

    it('is a no-op when direction token matches and rejects invalid directions', async () => {
      const before = 'flowchart LR\n  A --> B'
      const r = await runAndVerify(before, (ctx) => setDirection(ctx, { direction: 'LR' }))
      expect(r.result.patches).toEqual([])
      expect(setDirection(makeCtx(before), { direction: 'XX' as FlowDirection }).ok).toBe(false)
    })
  })

  describe('assignClass', () => {
    it('replaces existing :::x and appends :::c (before @{}) on declarations without :::', async () => {
      const before = [
        'flowchart LR',
        '  A[One]:::old --> B[Two]@{ shape: circle }',
        '  C --> D',
        '  classDef old fill:#eee',
        '  classDef hot fill:#f00'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        assignClass(ctx, { ids: ['A', 'B', 'C'], className: 'hot' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A[One]:::hot --> B[Two]:::hot@{ shape: circle }',
          '  C:::hot --> D',
          '  classDef old fill:#eee',
          '  classDef hot fill:#f00'
        ].join('\n')
      )
    })

    it('adds `class id c` after last class statement or style when node has no declarations', async () => {
      const before = [
        'flowchart LR',
        '  A --> B',
        '  style C fill:#0f0',
        '  classDef hot fill:#f00',
        '  class A hot'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        assignClass(ctx, { ids: ['C'], className: 'hot' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A --> B',
          '  style C fill:#0f0',
          '  classDef hot fill:#f00',
          '  class A hot',
          '  class C hot'
        ].join('\n')
      )
    })

    it('adds `class id c` before classDef block when no class statements exist after node creation', async () => {
      const before = ['flowchart LR', '  style A fill:#0f0', '  classDef hot fill:#f00'].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        assignClass(ctx, { ids: ['A'], className: 'hot' })
      )

      expect(after).toBe(
        ['flowchart LR', '  style A fill:#0f0', '  class A hot', '  classDef hot fill:#f00'].join(
          '\n'
        )
      )
    })

    it('removes ::: and updates/deletes `class` lists when className is null', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]:::hot --> B[Beta]',
        '  C[Gamma] --> D[Delta]',
        '  click A "https://example.com"',
        '  class B,C,D hot',
        '  class A solo'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        assignClass(ctx, { ids: ['A', 'C'], className: null })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A[Alpha] --> B[Beta]',
          '  C[Gamma] --> D[Delta]',
          '  click A "https://example.com"',
          '  class B,D hot',
          ''
        ].join('\n')
      )
    })
  })
})

describe('ops/node.ts property & corpus tests', () => {
  it('survives random sequences of node ops on small flowcharts with verifyOp + byte-identical untouched statements', async () => {
    const SAFE_LABELS = ['Start', 'Process step', 'Check (v2)', 'A/B test', 'Done!', 'Step 1_2-3,.']
    const DIRS: FlowDirection[] = ['LR', 'TB', 'TD', 'RL', 'BT']
    const CLASSES = ['hot', 'muted', 'accent', null]

    const opArb = fc.oneof(
      fc.record({
        kind: fc.constant('renameLabel' as const),
        nodeIdx: fc.nat(10),
        label: fc.constantFrom(...SAFE_LABELS)
      }),
      fc.record({
        kind: fc.constant('addNode' as const),
        withAfter: fc.boolean(),
        afterIdx: fc.nat(10),
        shape: fc.constantFrom(...ALL_SHAPES),
        label: fc.constantFrom(...SAFE_LABELS)
      }),
      fc.record({
        kind: fc.constant('setShape' as const),
        nodeIdx: fc.nat(10),
        shape: fc.constantFrom(...ALL_SHAPES)
      }),
      fc.record({
        kind: fc.constant('setDirection' as const),
        direction: fc.constantFrom(...DIRS)
      }),
      fc.record({
        kind: fc.constant('assignClass' as const),
        nodeIdx: fc.nat(10),
        className: fc.constantFrom(...CLASSES)
      })
    )

    const seeds = [
      [
        'flowchart LR',
        '  A[Alpha] --> B[Beta]',
        '  B --> C[Gamma]',
        '  linkStyle 0 stroke:#f00',
        '  linkStyle 1 stroke:#00f',
        '  classDef hot fill:#f00',
        '  classDef muted fill:#eee'
      ].join('\n'),
      [
        'flowchart\r\n',
        '  subgraph S1\r\n',
        '    A --> B\r\n',
        '  end\r\n',
        '  B --> C@{ shape: circle }\r\n',
        '  linkStyle 1 stroke:#0f0\r\n'
      ].join('')
    ]

    const samples = fc.sample(fc.array(opArb, { minLength: 4, maxLength: 8 }), {
      seed: 42,
      numRuns: 15
    })

    for (let runIdx = 0; runIdx < samples.length; runIdx++) {
      let text = seeds[runIdx % seeds.length]
      for (const step of samples[runIdx]) {
        const ctx = makeCtx(text)
        const nodeIds = [...ctx.model.nodes.keys()]
        if (nodeIds.length === 0) break

        let res: OpResult
        switch (step.kind) {
          case 'renameLabel': {
            const id = nodeIds[step.nodeIdx % nodeIds.length]
            res = renameLabel(ctx, { id, label: step.label })
            break
          }
          case 'addNode': {
            const after = step.withAfter ? nodeIds[step.afterIdx % nodeIds.length] : undefined
            res = addNode(ctx, { after, shape: step.shape, label: step.label })
            break
          }
          case 'setShape': {
            const id = nodeIds[step.nodeIdx % nodeIds.length]
            res = setShape(ctx, { id, shape: step.shape })
            break
          }
          case 'setDirection': {
            res = setDirection(ctx, { direction: step.direction })
            break
          }
          case 'assignClass': {
            const id = nodeIds[step.nodeIdx % nodeIds.length]
            res = assignClass(ctx, { ids: [id], className: step.className })
            break
          }
        }

        if (!res.ok) continue
        assertPatchesValid(text.length, res.patches)
        const next = applyPatches(text, res.patches)
        assertUntouchedStatementsByteIdentical(text, ctx.statements, res.patches, next)
        const verified = await verifyOp(text, next, res.expectation)
        expect(verified.diffs).toEqual([])
        expect(verified.ok).toBe(true)
        text = next
      }
    }
  }, 60_000)

  it('applies node ops cleanly across 100 sampled corpus diagrams', async () => {
    const corpusDir = path.resolve(process.cwd(), 'test/corpus/flowchart')
    const manifest = JSON.parse(fs.readFileSync(path.join(corpusDir, 'manifest.json'), 'utf8')) as {
      accepted: Array<{ file: string }>
    }

    const total = manifest.accepted.length
    const step = Math.max(1, Math.floor(total / 100))
    const sampled: string[] = []
    for (let i = 0; i < total && sampled.length < 100; i += step) {
      sampled.push(manifest.accepted[i].file)
    }
    expect(sampled).toHaveLength(100)

    let checked = 0
    for (let i = 0; i < sampled.length; i++) {
      const initial = fs.readFileSync(path.join(corpusDir, sampled[i]), 'utf8')
      let text = initial
      const ctx0 = makeCtx(text)
      if (ctx0.model.headerStmtIndex === undefined) continue

      // Exercise each op deterministically across the 100 corpus files
      const dirs: FlowDirection[] = ['LR', 'TB', 'RL', 'BT', 'TD']
      const rDir = await runAndVerify(text, (c) =>
        setDirection(c, { direction: dirs[i % dirs.length] })
      )
      text = rDir.after

      const ctx1 = makeCtx(text)
      const firstNodeId = [...ctx1.model.nodes.keys()][0]
      const rAdd = await runAndVerify(text, (c) =>
        addNode(c, {
          after: firstNodeId,
          shape: ALL_SHAPES[i % ALL_SHAPES.length],
          label: `Added ${i}`
        })
      )
      text = rAdd.after
      const addedId = rAdd.result.selection!.nodes![0]

      const rRename = await runAndVerify(text, (c) =>
        renameLabel(c, { id: addedId, label: `Renamed (${i})` })
      )
      text = rRename.after

      const rShape = await runAndVerify(text, (c) =>
        setShape(c, { id: addedId, shape: ALL_SHAPES[(i + 3) % ALL_SHAPES.length] })
      )
      text = rShape.after

      const rCls = await runAndVerify(text, (c) =>
        assignClass(c, { ids: [addedId], className: 'clsTest' })
      )
      text = rCls.after

      const rUncls = await runAndVerify(text, (c) =>
        assignClass(c, { ids: [addedId], className: null })
      )
      expect(await extractDb(rUncls.after)).toBeDefined()
      checked++
    }

    expect(checked).toBe(100)
  }, 60_000)
})
