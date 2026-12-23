// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { compareModel } from './gate'
import { FIXTURES } from './fixtures'
import { labelToPlain, parseStateDiagram, plainToLabel } from './model'

describe('state model', () => {
  for (const [name, text] of Object.entries(FIXTURES)) {
    it(`fixture "${name}" parses and agrees with Mermaid`, async () => {
      const m = parseStateDiagram(text)
      expect(m.error).toBeNull()
      expect(m.text).toBe(text)
      const res = await compareModel(m)
      expect(res.diffs).toEqual([])
      // Statement spans must reconstruct the line content verbatim.
      for (const s of m.stmts) {
        const first = m.lines[s.lineFirst]
        expect(first.start).toBeLessThanOrEqual(s.from === 0 ? 0 : s.from)
        expect(m.text.slice(first.start, first.end)).toContain(
          m.text.slice(s.from, Math.min(s.to, first.end))
        )
      }
    })
  }

  it('models states, scopes and transitions', () => {
    const m = parseStateDiagram(FIXTURES.compositeNested)
    expect([...m.states.keys()].sort()).toEqual(['First', 'Inner', 'Last', 'deep', 'second'])
    expect(m.states.get('deep')!.parentScope).not.toBe('')
    expect(m.states.get('First')!.parentScope).toBe('')
    expect(m.states.get('First')!.openStmt).toBeDefined()
    expect(
      m.transitions.map((t) => [
        t.src.kind === 'state' ? t.src.id : '[*]',
        t.dst.kind === 'state' ? t.dst.id : '[*]'
      ])
    ).toEqual([
      ['[*]', 'First'],
      ['[*]', 'second'],
      ['second', '[*]'],
      ['[*]', 'deep'],
      ['deep', '[*]'],
      ['second', 'Inner'],
      ['First', 'Last'],
      ['Last', '[*]']
    ])
    expect(m.transitions[1].scope).toBe(m.states.get('second')!.parentScope)
  })

  it('tracks descriptions, types, notes and direction', () => {
    const d = parseStateDiagram(FIXTURES.descriptions)
    expect(d.states.get('Long')!.label).toBe('Long description here')
    expect(d.states.get('Short')!.descStmts).toHaveLength(2)
    expect(d.states.get('Short')!.label).toBe('first line<br/>second line')
    expect(parseStateDiagram(FIXTURES.pseudoStates).states.get('if_state')!.type).toBe('choice')
    const n = parseStateDiagram(FIXTURES.notes)
    expect(n.notes.map((x) => [x.target, x.position, x.text])).toEqual([
      ['State1', 'right of', 'Important information!'],
      ['State2', 'left of', 'Multi line\nnote text']
    ])
    expect(parseStateDiagram(FIXTURES.direction).direction).toBe('LR')
  })

  it('keeps concurrency sections apart', () => {
    const m = parseStateDiagram(FIXTURES.concurrency)
    const comp = m.scopes.get(
      m.states.get('Active')!.openStmt !== undefined
        ? m.stmts[m.states.get('Active')!.openStmt!].scopeKey!
        : ''
    )!
    expect(comp.sections).toBe(2)
    expect(m.states.get('CapsLockOff')!.parentSection).toBe(1)
  })

  it('flags broken structure instead of guessing', () => {
    expect(parseStateDiagram('stateDiagram-v2\n  state A {\n  B --> C\n').error).toMatch(/Unclosed/)
    expect(parseStateDiagram('stateDiagram-v2\n  }\n').error).toMatch(/Unbalanced/)
    expect(parseStateDiagram('flowchart TD\n A-->B').error).toMatch(/header/)
  })

  it('converts labels to and from plain editor text', () => {
    expect(labelToPlain('a<br/>b<br>c')).toBe('a\nb\nc')
    expect(plainToLabel('  a \n b ')).toBe('a<br/>b')
  })
})
