// @vitest-environment jsdom
import mermaid from 'mermaid'
import { beforeAll, describe, expect, it } from 'vitest'
import { SEQ_FIXTURES } from './fixtures'
import { verifySeqModel } from './gate'
import { buildSeqModel, type SeqModel } from './model'
import * as ops from './ops'
import { moveSlot, slotForY } from './place'
import { runSeqOp } from './run'

beforeAll(() => {
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
})

async function run<A>(
  text: string,
  op: (m: SeqModel, a: A) => ops.SeqOpResult,
  args: A
): Promise<string> {
  const out = await runSeqOp(text, op, args)
  if (!out.ok) throw new Error(out.error)
  expect(await verifySeqModel(out.nextText)).toEqual({ ok: true })
  return out.nextText
}

const stmtIndex = (text: string, needle: string): number =>
  buildSeqModel(text).stmts.findIndex((s) => text.slice(s.from, s.to).includes(needle))

describe('addParticipant', () => {
  it('appends after the last declaration (rightmost)', async () => {
    const out = await run(SEQ_FIXTURES.declared, ops.addParticipant, { id: 'D', label: 'Dave' })
    expect(out).toContain('    participant C\n    participant D as Dave\n    A->>B: Hello Bob')
  })
  it('appends to the end when the last participant is implicit', async () => {
    const out = await run(SEQ_FIXTURES.basic, ops.addParticipant, {})
    expect(out.endsWith('See you later!\n    participant P3\n')).toBe(true)
  })
  it('places an actor after a box', async () => {
    const out = await run(SEQ_FIXTURES.boxes, ops.addParticipant, { kind: 'actor', id: 'Z' })
    expect(out).toContain('    end\n    actor Z\n    A->>J: Hello John')
  })
  it('goes after the message that follows `create`', async () => {
    const out = await run(SEQ_FIXTURES.createDestroy, ops.addParticipant, { id: 'Q' })
    expect(out).toContain('    A->>D: Hi D\n    participant Q\n')
  })
  it('keeps CRLF and tabs', async () => {
    const crlf = await run(SEQ_FIXTURES.crlf, ops.addParticipant, { id: 'N' })
    expect(crlf).toBe(
      'sequenceDiagram\r\n    participant A\r\n    A->>B: one\r\n    B-->>A: two\r\n    participant N\r\n'
    )
    const tabs = await run(SEQ_FIXTURES.tabs, ops.addParticipant, { id: 'N' })
    expect(tabs).toContain('\tparticipant B\n\tparticipant N\n\tloop x')
  })
  it('rejects duplicates and bad ids', () => {
    const m = buildSeqModel(SEQ_FIXTURES.declared)
    expect(ops.addParticipant(m, { id: 'A' }).ok).toBe(false)
    expect(ops.addParticipant(m, { id: 'a b as c' }).ok).toBe(false)
  })
})

describe('renameParticipant', () => {
  it('replaces an existing alias, never the id references', async () => {
    const out = await run(SEQ_FIXTURES.declared, ops.renameParticipant, { id: 'A', label: 'Ann' })
    expect(out).toContain('participant A as Ann')
    expect(out).toContain('A->>B: Hello Bob')
  })
  it('adds an alias to a bare declaration and removes it when equal to the id', async () => {
    const a = await run(SEQ_FIXTURES.declared, ops.renameParticipant, { id: 'C', label: 'Carol' })
    expect(a).toContain('participant C as Carol')
    const b = await run(a, ops.renameParticipant, { id: 'C', label: 'C' })
    expect(b).toBe(SEQ_FIXTURES.declared)
  })
  it('declares implicit participants without reordering them', async () => {
    const out = await run(SEQ_FIXTURES.basic, ops.renameParticipant, {
      id: 'John',
      label: 'Johnny'
    })
    expect(out).toContain('    participant Alice\n    participant John as Johnny\n    Alice->>John')
  })
  it('works with @{} config and special characters', async () => {
    const out = await run(SEQ_FIXTURES.config, ops.renameParticipant, {
      id: 'API',
      label: 'Public; API #1'
    })
    expect(out).toContain('participant API@{ "type": "boundary" } as Public#59; API #35;1')
    const db = await run(SEQ_FIXTURES.config, ops.renameParticipant, { id: 'DB', label: 'Store' })
    expect(db).toContain('participant DB@{ "type": "database" } as Store')
  })
  it('rejects empty names', () => {
    expect(
      ops.renameParticipant(buildSeqModel(SEQ_FIXTURES.declared), { id: 'A', label: '  ' }).ok
    ).toBe(false)
  })
})

describe('message text, arrows, direction', () => {
  it('edits text incl. entities and line breaks', async () => {
    const i = stmtIndex(SEQ_FIXTURES.declared, 'Hello Bob')
    const out = await run(SEQ_FIXTURES.declared, ops.setMessageText, {
      index: i,
      text: 'a; b # c\nd'
    })
    expect(out).toContain('A->>B: a#59; b #35; c<br/>d')
  })
  it('edits text inside nested blocks and notes', async () => {
    const i = stmtIndex(SEQ_FIXTURES.nested, 'two')
    const out = await run(SEQ_FIXTURES.nested, ops.setMessageText, { index: i, text: 'second' })
    expect(out).toContain('                A->>B: second\n')
    const n = stmtIndex(SEQ_FIXTURES.nested, 'backoff')
    const out2 = await run(SEQ_FIXTURES.nested, ops.setMessageText, { index: n, text: 'later' })
    expect(out2).toContain('Note over A: later')
  })
  it('keeps a trailing comment', async () => {
    const i = stmtIndex(SEQ_FIXTURES.comments, 'hi #')
    const out = await run(SEQ_FIXTURES.comments, ops.setMessageText, { index: i, text: 'hey' })
    expect(out).toContain('A->>B: hey # trailing comment')
  })
  it('switches between every arrow type', async () => {
    const m = buildSeqModel(SEQ_FIXTURES.arrows)
    const first = m.stmts.findIndex((s) => s.kind === 'message')
    for (const arrow of ['->>', '-->>', '->', '-->', '-x', '--x', '-)', '--)', '<<->>', '<<-->>']) {
      const out = await run(SEQ_FIXTURES.arrows, ops.setArrow, { index: first, arrow })
      expect(out).toContain(`A${arrow}B: open solid`)
    }
  })
  it('swaps direction (also with activation suffix)', async () => {
    const i = stmtIndex(SEQ_FIXTURES.declared, 'Hello Bob')
    const out = await run(SEQ_FIXTURES.declared, ops.swapDirection, { index: i })
    expect(out).toContain('B->>A: Hello Bob')
    expect(ops.swapDirection(buildSeqModel(SEQ_FIXTURES.activations), { index: 99 }).ok).toBe(false)
  })
})

describe('addMessage / addNote', () => {
  it('adds between messages with the default arrow', async () => {
    const b = stmtIndex(SEQ_FIXTURES.declared, 'Hi Alice')
    const out = await run(SEQ_FIXTURES.declared, ops.addMessage, {
      from: 'A',
      to: 'C',
      boundary: b,
      bias: 'after'
    })
    expect(out).toContain('A->>B: Hello Bob\n    A->>C: Message\n    B-->>A: Hi Alice')
  })
  it('adds to itself, at the end and at the start', async () => {
    const m = buildSeqModel(SEQ_FIXTURES.declared)
    const end = await run(SEQ_FIXTURES.declared, ops.addMessage, {
      from: 'A',
      to: 'A',
      boundary: m.stmts.length
    })
    expect(end.endsWith('B->>C: Forward\n    A->>A: Message\n')).toBe(true)
    const start = await run(SEQ_FIXTURES.declared, ops.addMessage, {
      from: 'B',
      to: 'A',
      boundary: stmtIndex(SEQ_FIXTURES.declared, 'Hello Bob'),
      arrow: '-->>'
    })
    expect(start).toContain('participant C\n    B-->>A: Message\n    A->>B: Hello Bob')
  })
  it('adds inside nested blocks with the right indentation', async () => {
    const t = SEQ_FIXTURES.nested
    const inPar = await run(t, ops.addMessage, {
      from: 'B',
      to: 'A',
      boundary: stmtIndex(t, 'and right')
    })
    expect(inPar).toContain(
      '                A->>B: one\n                B->>A: Message\n            and right'
    )
    const afterEnd = await run(t, ops.addMessage, {
      from: 'A',
      to: 'B',
      boundary: stmtIndex(t, 'critical')
    })
    expect(afterEnd).toContain(
      '        B-->>A: done\n    end\n    A->>B: Message\n    critical connect'
    )
    const inElse = await run(t, ops.addMessage, {
      from: 'A',
      to: 'B',
      boundary: stmtIndex(t, 'Note over A: backoff') + 1
    })
    expect(inElse).toContain(
      '            Note over A: backoff\n            A->>B: Message\n        end'
    )
  })
  it('adds a note for a participant after its last message', async () => {
    const out = await run(SEQ_FIXTURES.declared, ops.addNote, { actor: 'A', placement: 'right of' })
    expect(out).toContain('B-->>A: Hi Alice\n    Note right of A: Note\n    B->>C: Forward')
    const over = await run(SEQ_FIXTURES.declared, ops.addNote, {
      actor: 'C',
      placement: 'over',
      text: 'x'
    })
    expect(over.endsWith('B->>C: Forward\n    Note over C: x\n')).toBe(true)
  })
})

describe('delete', () => {
  it('deletes a message and keeps everything else', async () => {
    const i = stmtIndex(SEQ_FIXTURES.declared, 'Hi Alice')
    const out = await run(SEQ_FIXTURES.declared, ops.deleteStatement, { index: i })
    expect(out).toBe(SEQ_FIXTURES.declared.replace('    B-->>A: Hi Alice\n', ''))
  })
  it('deletes the unterminated last line without leaving an EOL behind', async () => {
    const t = 'sequenceDiagram\n  A->>B: one\n  B->>A: two'
    const out = await run(t, ops.deleteStatement, { index: 2 })
    expect(out).toBe('sequenceDiagram\n  A->>B: one')
  })
  it('deletes notes inside nested blocks', async () => {
    const i = stmtIndex(SEQ_FIXTURES.nested, 'backoff')
    const out = await run(SEQ_FIXTURES.nested, ops.deleteStatement, { index: i })
    expect(out).not.toContain('backoff')
  })
  it('deletes a participant with its messages, notes and activations', async () => {
    const out = await run(SEQ_FIXTURES.notes, ops.deleteParticipant, { id: 'John' })
    expect(out).toBe('sequenceDiagram\n    participant Alice\n    Note left of Alice: Left note\n')
    const act = await run(SEQ_FIXTURES.declared, ops.deleteParticipant, { id: 'C' })
    expect(act).not.toContain('Forward')
  })
  it('removes an emptied box together with its participant', async () => {
    const out = await run(SEQ_FIXTURES.boxes, ops.deleteParticipant, { id: 'Bob' })
    expect(out).not.toContain('Team')
    expect(out).toContain('box Purple Alice & John')
  })
  it('handles create/destroy participants', async () => {
    const out = await run(SEQ_FIXTURES.createDestroy, ops.deleteParticipant, { id: 'C' })
    expect(out).not.toContain('create participant C')
    expect(out).not.toContain('destroy C')
  })
  it('keeps statements that share a line with a deleted one', async () => {
    const t = SEQ_FIXTURES.semicolons
    const i = stmtIndex(t, 'one')
    const out = await run(t, ops.deleteStatement, { index: i })
    expect(out).toContain('B->>A: two')
    expect(out).not.toContain('one')
  })
})

describe('moveStatement', () => {
  it('moves a message within its block', async () => {
    const t = SEQ_FIXTURES.blocks
    const i = stmtIndex(t, 'pong')
    const out = await run(t, ops.moveStatement, { index: i, boundary: stmtIndex(t, 'ping') })
    expect(out).toContain('loop Every minute\n        B-->>A: pong\n        A->>B: ping\n    end')
  })
  it('moves to the end of the document', async () => {
    const t = SEQ_FIXTURES.declared
    const i = stmtIndex(t, 'Hello Bob')
    const out = await run(t, ops.moveStatement, {
      index: i,
      boundary: buildSeqModel(t).stmts.length
    })
    expect(out.endsWith('B->>C: Forward\n    A->>B: Hello Bob\n')).toBe(true)
  })
  it('moves the unterminated last line up', async () => {
    const t = 'sequenceDiagram\n  A->>B: one\n  B->>A: two'
    const out = await run(t, ops.moveStatement, { index: 2, boundary: 1 })
    expect(out).toBe(
      'sequenceDiagram\n  participant A\n  participant B\n  B->>A: two\n  A->>B: one'
    )
  })
  it('rejects moving across blocks and reports no-ops', () => {
    const t = SEQ_FIXTURES.nested
    const m = buildSeqModel(t)
    const inner = stmtIndex(t, 'one')
    expect(ops.moveStatement(m, { index: inner, boundary: m.stmts.length }).ok).toBe(false)
    const same = ops.moveStatement(m, { index: inner, boundary: inner })
    expect(same.ok && same.patches.length === 0).toBe(true)
  })
})

describe('toggleAutonumber', () => {
  it('turns numbering on and off', async () => {
    const on = await run(SEQ_FIXTURES.declared, ops.toggleAutonumber, undefined as never)
    expect(on).toContain('sequenceDiagram\n    autonumber\n    participant A as Alice')
    expect(ops.isAutonumberOn(buildSeqModel(on))).toBe(true)
    const off = await run(on, ops.toggleAutonumber, undefined as never)
    expect(off).toBe(SEQ_FIXTURES.declared)
  })
  it('works with frontmatter/directives', async () => {
    const on = await run(SEQ_FIXTURES.frontmatter, ops.toggleAutonumber, undefined as never)
    expect(on).toContain('sequenceDiagram\n    autonumber\n    title: Sequence title')
  })
})

describe('gate', () => {
  it('rejects an edit that leaves an unbalanced activation', async () => {
    const t = SEQ_FIXTURES.activations
    const out = await runSeqOp(t, ops.deleteStatement, { index: stmtIndex(t, 'Hello John') })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.error).toMatch(/inactive|activation|not active/i)
  })
  it('rejects text Mermaid cannot parse', async () => {
    const t = SEQ_FIXTURES.basic
    const out = await runSeqOp(
      t,
      () => ({
        ok: true,
        patches: [{ from: t.length, to: t.length, insert: '    loop broken\n' }]
      }),
      {}
    )
    expect(out.ok).toBe(false)
  })
  it('rejects an edit whose result differs from the expectation', async () => {
    const t = SEQ_FIXTURES.declared
    const out = await runSeqOp(
      t,
      (m) => {
        const r = ops.setArrow(m, { index: stmtIndex(t, 'Hello Bob'), arrow: '-x' })
        return r.ok
          ? {
              ...r,
              expect: (b) => ({ messages: b.messages.map((x) => ({ ...x, type: 'SOLID' })) })
            }
          : r
      },
      {}
    )
    expect(out.ok).toBe(false)
  })
  it('rejects an edit that changes participants unexpectedly', async () => {
    const t = SEQ_FIXTURES.declared
    const out = await runSeqOp(
      t,
      () => ({
        ok: true,
        patches: [{ from: t.length, to: t.length, insert: '    participant Extra\n' }]
      }),
      {}
    )
    expect(out.ok).toBe(true) // no expectation -> only parse + model agreement
    const out2 = await runSeqOp(
      t,
      () => ({
        ok: true,
        patches: [{ from: t.length, to: t.length, insert: '    participant Extra\n' }],
        expect: (b) => ({ actors: b.actors, messages: b.messages })
      }),
      {}
    )
    expect(out2.ok).toBe(false)
  })
})

describe('place', () => {
  const t = SEQ_FIXTURES.nested
  const m = buildSeqModel(t)
  // Fake rendered rows: one every 50px, tokens estimated.
  const ys = new Map<number, number>()
  let y = 100
  for (const s of m.stmts) if (s.kind === 'message' || s.kind === 'note') ys.set(s.index, (y += 50))

  it('puts a drop between two rows after the upper one', () => {
    const one = stmtIndex(t, 'one')
    const slot = slotForY(m, ys, (ys.get(one) as number) + 10)
    expect(slot.bias).toBe('after')
    expect(m.stmts[slot.boundary - 1].index).toBeLessThanOrEqual(slot.boundary)
    expect(m.stmts[slot.boundary].kind === 'branch' || m.stmts[slot.boundary].kind === 'end').toBe(
      true
    )
  })
  it('puts a drop above everything before the first row', () => {
    const slot = slotForY(m, ys, 0)
    expect(m.stmts[slot.boundary].kind).toBe('block')
  })
  it('keeps moves in the same block', () => {
    const wait = stmtIndex(t, 'A->>A: wait')
    // Drop at the very top: stays inside the `else` section's block parent.
    const slot = moveSlot(m, ys, 0, wait)
    expect(m.stmts[wait].parent).toBe(m.stmts[slot.boundary]?.parent ?? -1)
    const down = moveSlot(m, ys, 10_000, wait)
    expect(down.boundary).toBe(
      m.stmts[m.stmts[wait].parent].kind === 'block'
        ? (m.stmts[m.stmts[wait].parent] as { endIndex: number }).endIndex
        : -1
    )
  })
})
