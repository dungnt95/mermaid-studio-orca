// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import fc from 'fast-check'
import mermaid from 'mermaid'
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
import { deleteClassDef, setEdgeStyle, setNodeStyle, upsertClassDef } from './style'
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

async function getDbClasses(text: string): Promise<Map<string, { styles: string[] }>> {
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
  const diag = await mermaid.mermaidAPI.getDiagramFromText(text)
  const db = diag.db as unknown as { getClasses(): Map<string, { styles: string[] }> }
  return db.getClasses()
}

describe('ops/style.ts', () => {
  describe('upsertClassDef', () => {
    it('edits known props in place keeping unknown props and order', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]:::hot --> B[Beta]',
        '  classDef hot font-weight:bold, fill:#f00, opacity:0.8, stroke:#333'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        upsertClassDef(ctx, {
          name: 'hot',
          props: { fill: '#0f0', color: '#fff', 'stroke-width': '2px' }
        })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A[Alpha]:::hot --> B[Beta]',
          '  classDef hot font-weight:bold, fill:#0f0, opacity:0.8, stroke:#333, color:#fff, stroke-width:2px'
        ].join('\n')
      )
      const classes = await getDbClasses(after)
      expect(classes.get('hot')?.styles.map((s) => s.trim())).toEqual([
        'font-weight:bold',
        'fill:#0f0',
        'opacity:0.8',
        'stroke:#333',
        'color:#fff',
        'stroke-width:2px'
      ])
    })

    it('creates a new classDef after the last classDef, or at end if none exist', async () => {
      const withExisting = [
        'flowchart LR',
        '  A --> B',
        '  classDef first fill:#111',
        '  class A first'
      ].join('\n')

      const { after: a1 } = await runAndVerify(withExisting, (ctx) =>
        upsertClassDef(ctx, { name: 'second', props: { fill: '#222', 'stroke-dasharray': '5 5' } })
      )
      expect(a1).toBe(
        [
          'flowchart LR',
          '  A --> B',
          '  classDef first fill:#111',
          '  classDef second fill:#222,stroke-dasharray:5 5',
          '  class A first'
        ].join('\n')
      )

      const withoutExisting = ['flowchart LR\r\n  A --> B\r\n'].join('')
      const { after: a2 } = await runAndVerify(withoutExisting, (ctx) =>
        upsertClassDef(ctx, { name: 'muted', props: { stroke: '#999' } })
      )
      expect(a2).toBe('flowchart LR\r\n  A --> B\r\n  classDef muted stroke:#999\r\n')
    })

    it('splits multi-name classDef when updating one name', async () => {
      const before = [
        'flowchart LR',
        '  A:::a --> B:::b',
        '  classDef a,b fill:#f00,stroke:#000'
      ].join('\n')

      const { after } = await runAndVerify(before, (ctx) =>
        upsertClassDef(ctx, { name: 'a', props: { fill: '#00f' } })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A:::a --> B:::b',
          '  classDef b fill:#f00,stroke:#000',
          '  classDef a fill:#00f,stroke:#000'
        ].join('\n')
      )
      const classes = await getDbClasses(after)
      expect(classes.get('a')?.styles).toEqual(['fill:#00f', 'stroke:#000'])
      expect(classes.get('b')?.styles).toEqual(['fill:#f00', 'stroke:#000'])
    })

    it('rejects invalid name or empty creation props', () => {
      const ctx = makeCtx('flowchart LR\n  A --> B\n')
      expect(upsertClassDef(ctx, { name: 'bad name', props: { fill: '#fff' } }).ok).toBe(false)
      expect(upsertClassDef(ctx, { name: 'valid', props: {} }).ok).toBe(false)
      expect(upsertClassDef(ctx, { name: 'valid', props: { fill: 'a;b' } }).ok).toBe(false)
    })
  })

  describe('deleteClassDef', () => {
    it('deletes classDef and removes :::name and class statements', async () => {
      const before = [
        'flowchart LR',
        '  A[Alpha]:::hot --> B[Beta]',
        '  C[Gamma]:::keep',
        '  class B,C hot',
        '  classDef hot fill:#f00,color:#fff',
        '  classDef keep fill:#0f0'
      ].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        deleteClassDef(ctx, { name: 'hot' })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A[Alpha] --> B[Beta]',
          '  C[Gamma]:::keep',
          '  classDef keep fill:#0f0'
        ].join('\n')
      )
      expect(afterDb.classesByVertex.get('A')).toEqual([])
      expect(afterDb.classesByVertex.get('B')).toEqual([])
      expect(afterDb.classesByVertex.get('C')).toEqual(['keep'])
      const classes = await getDbClasses(after)
      expect(classes.has('hot')).toBe(false)
      expect(classes.has('keep')).toBe(true)
    })

    it('removes only target name from multi-name classDef', async () => {
      const before = ['flowchart LR', '  A:::a --> B:::b', '  classDef a,b fill:#f00'].join('\n')

      const { after } = await runAndVerify(before, (ctx) => deleteClassDef(ctx, { name: 'a' }))

      expect(after).toBe(['flowchart LR', '  A --> B:::b', '  classDef b fill:#f00'].join('\n'))
    })

    it('returns error when classDef does not exist', () => {
      const ctx = makeCtx('flowchart LR\n  A --> B\n')
      expect(deleteClassDef(ctx, { name: 'missing' }).ok).toBe(false)
    })
  })

  describe('setNodeStyle', () => {
    it('merges into existing style keeping unknown props and order', async () => {
      const before = [
        'flowchart LR',
        '  A --> B',
        '  style A opacity:0.5, fill:#111, font-size:14px'
      ].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: '#222', stroke: '#333' } })
      )

      expect(after).toBe(
        [
          'flowchart LR',
          '  A --> B',
          '  style A opacity:0.5, fill:#222, font-size:14px, stroke:#333'
        ].join('\n')
      )
      expect(afterDb.vertices.get('A')?.styles.map((s) => s.trim())).toEqual([
        'opacity:0.5',
        'fill:#222',
        'font-size:14px',
        'stroke:#333'
      ])
    })

    it('places new style with existing style statements or before classDef block', async () => {
      const withStyle = [
        'flowchart LR',
        '  A --> B',
        '  style A fill:#111',
        '  classDef hot fill:#f00'
      ].join('\n')

      const { after: a1 } = await runAndVerify(withStyle, (ctx) =>
        setNodeStyle(ctx, { id: 'B', props: { stroke: '#0f0' } })
      )
      expect(a1).toBe(
        [
          'flowchart LR',
          '  A --> B',
          '  style A fill:#111',
          '  style B stroke:#0f0',
          '  classDef hot fill:#f00'
        ].join('\n')
      )

      const withClassDefOnly = ['flowchart LR', '  A --> B', '  classDef hot fill:#f00'].join('\n')

      const { after: a2 } = await runAndVerify(withClassDefOnly, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: '#abc' } })
      )
      expect(a2).toBe(
        ['flowchart LR', '  A --> B', '  style A fill:#abc', '  classDef hot fill:#f00'].join('\n')
      )
    })

    it('null removes known props and deletes statement only if empty', async () => {
      const mixed = [
        'flowchart LR',
        '  A --> B',
        '  style A fill:#111, opacity:0.7, stroke:#222',
        '  style B fill:#333, color:#fff',
        ''
      ].join('\n')

      const { after: a1, afterDb: db1 } = await runAndVerify(mixed, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: null })
      )
      expect(a1).toBe(
        [
          'flowchart LR',
          '  A --> B',
          '  style A opacity:0.7',
          '  style B fill:#333, color:#fff',
          ''
        ].join('\n')
      )
      expect(db1.vertices.get('A')?.styles).toEqual(['opacity:0.7'])

      const { after: a2, afterDb: db2 } = await runAndVerify(a1, (ctx) =>
        setNodeStyle(ctx, { id: 'B', props: null })
      )
      expect(a2).toBe(['flowchart LR', '  A --> B', '  style A opacity:0.7', ''].join('\n'))
      expect(db2.vertices.get('B')?.styles).toEqual([])
    })
  })

  describe('setNodeStyle per-key removal (null value)', () => {
    it('removes only the named key and keeps the others', async () => {
      const before = 'flowchart LR\n  A --> B\n  style A fill:#111, stroke:#333, opacity:0.5'
      const { after } = await runAndVerify(before, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: null } })
      )
      expect(after).toBe('flowchart LR\n  A --> B\n  style A stroke:#333, opacity:0.5')
    })

    it('deletes the style statement once it becomes empty', async () => {
      const before = 'flowchart LR\n  A --> B\n  style A fill:#111\n  style B fill:#222'
      const { after } = await runAndVerify(before, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: null } })
      )
      expect(after).toBe('flowchart LR\n  A --> B\n  style B fill:#222')
    })

    it('removes several keys while setting another in the same call', async () => {
      const before = 'flowchart LR\n  A --> B\n  style A fill:#111,stroke:#333,color:#fff'
      const { after } = await runAndVerify(before, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: null, stroke: null, color: '#000' } })
      )
      expect(after).toBe('flowchart LR\n  A --> B\n  style A color:#000')
    })

    it('removes the key from every style statement of the node', async () => {
      const before = 'flowchart LR\n  A --> B\n  style A fill:#111\n  style A fill:#222,stroke:#333'
      const { after } = await runAndVerify(before, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: null } })
      )
      expect(after).toBe('flowchart LR\n  A --> B\n  style A stroke:#333')
    })

    it('is a no-op for nodes without the key or without any style', async () => {
      const bare = await runAndVerify('flowchart LR\n  A --> B', (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: null } })
      )
      expect(bare.result.patches).toEqual([])
      const other = await runAndVerify('flowchart LR\n  A --> B\n  style A stroke:#333', (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: null } })
      )
      expect(other.result.patches).toEqual([])
    })

    it('creates a style statement when removing and setting on a node without style', async () => {
      const { after } = await runAndVerify('flowchart LR\n  A --> B', (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { fill: null, stroke: '#333' } })
      )
      expect(after).toBe('flowchart LR\n  A --> B\n  style A stroke:#333')
    })

    it('works for nodes inside subgraphs', async () => {
      const before = [
        'flowchart LR',
        '  subgraph S',
        '    A --> B',
        '  end',
        '  style A fill:#111,stroke:#333',
        '  style S fill:#eee,stroke:#333'
      ].join('\n')
      const node = await runAndVerify(before, (ctx) =>
        setNodeStyle(ctx, { id: 'A', props: { stroke: null } })
      )
      expect(node.after).toContain('style A fill:#111\n')
      const sub = await runAndVerify(before, (ctx) =>
        setNodeStyle(ctx, { id: 'S', props: { fill: null } })
      )
      expect(sub.after).toContain('style S stroke:#333')
    })
  })

  describe('setNodeStyle on subgraph ids', () => {
    const base = [
      'flowchart LR',
      '  subgraph S',
      '    A --> B',
      '  end',
      '  style S fill:#eee'
    ].join('\n')

    it('removing the last style declaration of a subgraph passes the gate', async () => {
      const { after } = await runAndVerify(base, (ctx) =>
        setNodeStyle(ctx, { id: 'S', props: { fill: null } })
      )
      expect(after).not.toContain('style S')
    })

    it('props:null removes all known styles of a subgraph and passes the gate', async () => {
      const { after } = await runAndVerify(base, (ctx) =>
        setNodeStyle(ctx, { id: 'S', props: null })
      )
      expect(after).not.toContain('style S')
    })

    it('adding a style to a subgraph passes the gate', async () => {
      const plain = ['flowchart LR', '  subgraph S', '    A --> B', '  end'].join('\n')
      await runAndVerify(plain, (ctx) => setNodeStyle(ctx, { id: 'S', props: { fill: '#eee' } }))
    })
  })

  describe('setEdgeStyle', () => {
    it('creates, updates, and clears linkStyle while leaving default untouched', async () => {
      const before = [
        'flowchart LR',
        '  A --> B --> C',
        '  linkStyle default stroke:#999',
        ''
      ].join('\n')

      const { after: a1 } = await runAndVerify(before, (ctx) =>
        setEdgeStyle(ctx, { index: 0, props: { stroke: '#f00', 'stroke-width': '3px' } })
      )
      expect(a1).toBe(
        [
          'flowchart LR',
          '  A --> B --> C',
          '  linkStyle default stroke:#999',
          '  linkStyle 0 stroke:#f00,stroke-width:3px',
          ''
        ].join('\n')
      )

      const { after: a2 } = await runAndVerify(a1, (ctx) =>
        setEdgeStyle(ctx, { index: 0, props: null })
      )
      expect(a2).toBe(before)
    })

    it('splits shared multi-index linkStyle when editing or clearing one index', async () => {
      const before = [
        'flowchart LR',
        '  A --> B --> C --> D',
        '  linkStyle 0,1,2 stroke:#333, stroke-width:2px'
      ].join('\n')

      const { after: a1, afterDb: db1 } = await runAndVerify(before, (ctx) =>
        setEdgeStyle(ctx, { index: 1, props: { stroke: '#f00' } })
      )
      expect(a1).toBe(
        [
          'flowchart LR',
          '  A --> B --> C --> D',
          '  linkStyle 0,2 stroke:#333, stroke-width:2px',
          '  linkStyle 1 stroke:#f00, stroke-width:2px'
        ].join('\n')
      )
      expect(db1.linkStyleByEdgeIndex.get(0)).toEqual([
        'stroke:#333',
        'stroke-width:2px',
        'fill:none'
      ])
      expect(db1.linkStyleByEdgeIndex.get(1)).toEqual([
        'stroke:#f00',
        'stroke-width:2px',
        'fill:none'
      ])
      expect(db1.linkStyleByEdgeIndex.get(2)).toEqual([
        'stroke:#333',
        'stroke-width:2px',
        'fill:none'
      ])

      const { after: a2, afterDb: db2 } = await runAndVerify(a1, (ctx) =>
        setEdgeStyle(ctx, { index: 2, props: null })
      )
      expect(a2).toBe(
        [
          'flowchart LR',
          '  A --> B --> C --> D',
          '  linkStyle 0 stroke:#333, stroke-width:2px',
          '  linkStyle 1 stroke:#f00, stroke-width:2px'
        ].join('\n')
      )
      expect(db2.linkStyleByEdgeIndex.get(2)).toBeUndefined()
    })

    it('preserves interpolate and unknown props on linkStyle clear', async () => {
      const before = [
        'flowchart LR',
        '  A --> B',
        '  linkStyle 0 interpolate basis stroke:#333,opacity:0.5'
      ].join('\n')

      const { after, afterDb } = await runAndVerify(before, (ctx) =>
        setEdgeStyle(ctx, { index: 0, props: null })
      )
      expect(after).toBe(
        ['flowchart LR', '  A --> B', '  linkStyle 0 interpolate basis opacity:0.5'].join('\n')
      )
      expect(afterDb.edges[0].interpolate).toBe('basis')
    })
  })

  describe('property tests on generated & corpus flowcharts', () => {
    type StyleChoice =
      | { kind: 'upsertClassDef'; name: string; fill: string; stroke: string }
      | { kind: 'deleteClassDef'; name: string }
      | { kind: 'setNodeStyle'; nodePick: number; clear: boolean; fill: string }
      | { kind: 'setEdgeStyle'; edgePick: number; clear: boolean; stroke: string }

    const styleOpArb: fc.Arbitrary<StyleChoice> = fc.oneof(
      fc.record({
        kind: fc.constant('upsertClassDef' as const),
        name: fc.constantFrom('hot', 'muted', 'accent'),
        fill: fc.constantFrom('#f00', '#0f0', '#00f'),
        stroke: fc.constantFrom('#111', '#333')
      }),
      fc.record({
        kind: fc.constant('deleteClassDef' as const),
        name: fc.constantFrom('hot', 'muted', 'accent')
      }),
      fc.record({
        kind: fc.constant('setNodeStyle' as const),
        nodePick: fc.nat(20),
        clear: fc.boolean(),
        fill: fc.constantFrom('#fee', '#eef', '#efe')
      }),
      fc.record({
        kind: fc.constant('setEdgeStyle' as const),
        edgePick: fc.nat(20),
        clear: fc.boolean(),
        stroke: fc.constantFrom('#f00', '#0a0', '#00f')
      })
    )

    function runStyleChoice(ctx: OpContext, choice: StyleChoice): OpResult | null {
      const nodeIds = [...ctx.model.nodes.keys()]
      switch (choice.kind) {
        case 'upsertClassDef':
          return upsertClassDef(ctx, {
            name: choice.name,
            props: { fill: choice.fill, stroke: choice.stroke }
          })
        case 'deleteClassDef':
          return deleteClassDef(ctx, { name: choice.name })
        case 'setNodeStyle': {
          if (nodeIds.length === 0) return null
          const id = nodeIds[choice.nodePick % nodeIds.length]
          return setNodeStyle(ctx, {
            id,
            props: choice.clear ? null : { fill: choice.fill }
          })
        }
        case 'setEdgeStyle': {
          if (ctx.model.edges.length === 0) return null
          const index = choice.edgePick % ctx.model.edges.length
          return setEdgeStyle(ctx, {
            index,
            props: choice.clear ? null : { stroke: choice.stroke }
          })
        }
      }
      return null
    }

    it('verifies random style op sequences on corpus flowcharts', async () => {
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

      const seqs = fc.sample(fc.array(styleOpArb, { minLength: 4, maxLength: 5 }), {
        numRuns: sampled.length,
        seed: 20261114
      })

      for (let i = 0; i < sampled.length; i++) {
        let current = sampled[i]
        for (const choice of seqs[i]) {
          const ctx = makeCtx(current)
          const res = runStyleChoice(ctx, choice)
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
