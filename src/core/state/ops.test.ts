// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { FIXTURES } from './fixtures'
import { snapshotFromText, verifyStateOp } from './gate'
import { parseStateDiagram } from './model'
import { stateOps as o } from './ops'
import { runStateOp, type StateOpFn } from './run'

async function apply<A>(text: string, op: StateOpFn<A>, args: A): Promise<string> {
  const r = await runStateOp(text, op, args)
  if (!r.ok) throw new Error(r.error)
  return r.nextText
}

const BASE = `stateDiagram-v2
    [*] --> Still
    Still --> Moving : go
    Moving --> [*]
`

const COMP = `stateDiagram-v2
    [*] --> Idle
    state Active {
        [*] --> a
        a --> b : step
        b --> [*]
    }
    Idle --> Active
    Active --> [*]
`

describe('rename / labels', () => {
  it('adds a description line after the first mention', async () => {
    expect(await apply(BASE, o.renameState, { id: 'Still', label: 'Waiting' })).toBe(
      BASE.replace('[*] --> Still\n', '[*] --> Still\n    Still : Waiting\n')
    )
  })

  it('edits an existing `S : desc` and `state "D" as S`', async () => {
    const t = 'stateDiagram-v2\n    A : old\n    state "Old B" as B\n    A --> B\n'
    expect(await apply(t, o.renameState, { id: 'A', label: 'New A' })).toBe(
      t.replace('old', 'New A')
    )
    expect(await apply(t, o.renameState, { id: 'B', label: 'New B' })).toBe(
      t.replace('Old B', 'New B')
    )
  })

  it('clears a description back to the id', async () => {
    const t = 'stateDiagram-v2\n    A : old\n    A --> B\n'
    expect(await apply(t, o.renameState, { id: 'A', label: '' })).toBe(
      'stateDiagram-v2\n    A --> B\n'
    )
    const q = 'stateDiagram-v2\n    state "Only" as Solo\n'
    expect(await apply(q, o.renameState, { id: 'Solo', label: '' })).toBe(
      'stateDiagram-v2\n    Solo\n'
    )
  })

  it('titles composites with `state "T" as C {` and renames inside composites', async () => {
    const out = await apply(COMP, o.renameState, { id: 'Active', label: 'Running' })
    expect(out).toContain('state "Running" as Active {')
    const inner = await apply(COMP, o.renameState, { id: 'a', label: 'Alpha' })
    expect(inner).toContain('        [*] --> a\n        a : Alpha\n')
    expect(parseStateDiagram(inner).states.get('a')!.label).toBe('Alpha')
  })

  it('writes multi-line labels as <br/>', async () => {
    const out = await apply(BASE, o.renameState, { id: 'Still', label: 'one\ntwo' })
    expect(out).toContain('Still : one<br/>two')
  })

  it('replaces and clears all rendered descriptions without duplicating them', async () => {
    const text = 'stateDiagram-v2\n    A : first\n    A : second\n'
    const renamed = await apply(text, o.renameState, { id: 'A', label: 'new\nlabel' })
    expect((await snapshotFromText(renamed)).states.A.label).toBe('new<br>label')
    expect(renamed).not.toContain('second')
    const cleared = await apply(text, o.renameState, { id: 'A', label: '' })
    expect((await snapshotFromText(cleared)).states.A.label).toBe('A')
  })

  it('sets, replaces and clears transition labels (also inside composites)', async () => {
    expect(await apply(BASE, o.setTransitionLabel, { index: 0, label: 'boot' })).toBe(
      BASE.replace('[*] --> Still', '[*] --> Still : boot')
    )
    expect(await apply(BASE, o.setTransitionLabel, { index: 1, label: 'stop' })).toBe(
      BASE.replace(': go', ': stop')
    )
    expect(await apply(BASE, o.setTransitionLabel, { index: 1, label: null })).toBe(
      BASE.replace(' : go', '')
    )
    const inComp = await apply(COMP, o.setTransitionLabel, { index: 2, label: 'next' })
    expect(inComp).toContain('a --> b : next')
  })
})

describe('add / connect', () => {
  it('adds a connected state at the end of the source scope', async () => {
    const r = await runStateOp(BASE, o.addState, { after: 'Moving' })
    expect(r.ok && r.selection).toEqual({ states: ['State1'] })
    expect(r.ok && r.nextText).toBe(BASE + '    Moving --> State1\n')
  })

  it('adds inside a composite, right before the closing brace', async () => {
    const out = await apply(COMP, o.addState, { after: 'b' })
    expect(out).toContain('        b --> [*]\n        b --> State1\n    }\n')
    expect(parseStateDiagram(out).states.get('State1')!.parentScope).toBe(
      parseStateDiagram(out).states.get('a')!.parentScope
    )
  })

  it('adds after a file without a trailing newline', async () => {
    const out = await apply(FIXTURES.noTrailingNewline, o.addState, { after: 'C' })
    expect(out).toBe(FIXTURES.noTrailingNewline + '\n    C --> State1')
  })

  it('connects two states with an optional label, placed in the common scope', async () => {
    const t = COMP + '    state Other {\n        x\n    }\n'
    expect(await apply(BASE, o.connect, { from: 'Moving', to: 'Still', label: 'again' })).toBe(
      BASE + '    Moving --> Still : again\n'
    )
    const nested = await apply(COMP, o.connect, { from: 'a', to: 'b' })
    expect(nested).toContain('        b --> [*]\n        a --> b\n    }')
    const cross = await apply(t, o.connect, { from: 'a', to: 'Idle' })
    expect(cross).toContain('    a --> Idle\n')
    expect(cross.indexOf('a --> Idle')).toBeGreaterThan(cross.indexOf('state Other'))
  })

  it("adds start and end markers inside the state's own scope", async () => {
    expect(await apply(BASE, o.addStart, { id: 'Moving' })).toBe(BASE + '    [*] --> Moving\n')
    expect(await apply(BASE, o.addEnd, { id: 'Still' })).toBe(BASE + '    Still --> [*]\n')
    const inner = await apply(COMP, o.addEnd, { id: 'a' })
    expect(inner).toContain('        b --> [*]\n        a --> [*]\n    }')
  })
})

describe('transitions', () => {
  it('reverses a transition and keeps its label', async () => {
    expect(await apply(BASE, o.reverseTransition, { index: 1 })).toBe(
      BASE.replace('Still --> Moving', 'Moving --> Still')
    )
    expect(await apply(BASE, o.reverseTransition, { index: 0 })).toBe(
      BASE.replace('[*] --> Still', 'Still --> [*]')
    )
  })

  it('deletes a transition and keeps states that would vanish', async () => {
    const t = 'stateDiagram-v2\n    A --> B\n    C --> D : x\n'
    expect(await apply(t, o.deleteTransitions, { indexes: [1] })).toBe(
      'stateDiagram-v2\n    A --> B\n    C\n    D\n'
    )
    expect(await apply(BASE, o.deleteTransitions, { indexes: [1] })).toBe(
      BASE.replace('    Still --> Moving : go\n', '')
    )
  })

  it('deletes transitions inside composites', async () => {
    const out = await apply(COMP, o.deleteTransitions, { indexes: [2] })
    expect(out).toContain('        [*] --> a\n        b --> [*]\n')
    expect(out).not.toContain('a --> b')
  })
})

describe('delete states', () => {
  it('removes the state with its transitions, descriptions, notes and class refs', async () => {
    const t = `stateDiagram-v2
    A --> B
    B --> C
    B : desc
    note right of B : n
    classDef k fill:#f00
    class A,B k
`
    const out = await apply(t, o.deleteStates, { ids: ['B'] })
    expect(out).toBe(`stateDiagram-v2
    A
    C
    classDef k fill:#f00
    class A k
`)
  })

  it('deletes a composite with everything inside it', async () => {
    const out = await apply(COMP, o.deleteStates, { ids: ['Active'] })
    expect(out).toBe('stateDiagram-v2\n    [*] --> Idle\n')
  })

  it('deletes a state inside a composite', async () => {
    const out = await apply(COMP, o.deleteStates, { ids: ['a'] })
    expect(out).not.toContain('a -->')
    expect(out).toContain('        b --> [*]\n')
    expect(parseStateDiagram(out).states.has('a')).toBe(false)
  })

  it('deletes several states at once', async () => {
    const out = await apply(BASE, o.deleteStates, { ids: ['Still', 'Moving'] })
    expect(out).toBe('stateDiagram-v2\n')
  })
})

describe('state type', () => {
  it('declares a pseudo-state before its first use', async () => {
    const out = await apply(BASE, o.setStateType, { id: 'Moving', type: 'choice' })
    expect(out).toBe(
      BASE.replace(
        '    Still --> Moving : go',
        '    state Moving <<choice>>\n    Still --> Moving : go'
      )
    )
  })

  it('changes and clears a type', async () => {
    const t = 'stateDiagram-v2\n    state f <<fork>>\n    A --> f\n'
    expect(await apply(t, o.setStateType, { id: 'f', type: 'join' })).toBe(
      t.replace('fork', 'join')
    )
    expect(await apply(t, o.setStateType, { id: 'f', type: 'default' })).toBe(
      'stateDiagram-v2\n    f\n    A --> f\n'
    )
  })

  it('refuses composites', () => {
    const r = o.setStateType(parseStateDiagram(COMP), { id: 'Active', type: 'fork' })
    expect(r.ok).toBe(false)
  })
})

describe('composites', () => {
  it('groups states into a new composite', async () => {
    const out = await apply(BASE, o.groupIntoComposite, { ids: ['Still', 'Moving'] })
    expect(out).toBe(BASE + '    state Group1 {\n        Still\n        Moving\n    }\n')
    const m = parseStateDiagram(out)
    expect(m.states.get('Still')!.parentScope).toBe(m.states.get('Moving')!.parentScope)
    expect(m.states.get('Group1')!.openStmt).toBeDefined()
  })

  it('groups states that already live in a composite (nested group)', async () => {
    const out = await apply(COMP, o.groupIntoComposite, { ids: ['a', 'b'] })
    expect(out).toContain('        state Group1 {\n            a\n            b\n        }\n    }')
  })

  it('moves a state into an existing composite and back out', async () => {
    const into = await apply(COMP, o.moveToComposite, { ids: ['Idle'], composite: 'Active' })
    expect(into).toContain('        b --> [*]\n        Idle\n    }')
    const out = await apply(into, o.moveOutOfComposite, { ids: ['Idle'] })
    expect(parseStateDiagram(out).states.get('Idle')!.parentScope).toBe('')
  })

  it('moves a connected state out, relocating its transitions', async () => {
    const t =
      'stateDiagram-v2\n    state Active {\n        a --> b\n        b --> c : x\n    }\n    Idle --> Active\n'
    const out = await apply(t, o.moveOutOfComposite, { ids: ['c'] })
    expect(out).toBe(
      'stateDiagram-v2\n    state Active {\n        a --> b\n    }\n    Idle --> Active\n    b --> c : x\n'
    )
    const m = parseStateDiagram(out)
    expect(m.states.get('c')!.parentScope).toBe('')
    expect(m.states.get('b')!.parentScope).not.toBe('')
  })

  it('refuses to move a state out when it touches the composite start/end marker', () => {
    const r = o.moveOutOfComposite(parseStateDiagram(COMP), { ids: ['a'] })
    expect(r.ok).toBe(false)
  })
})

describe('notes and direction', () => {
  it('adds, edits and deletes notes', async () => {
    const added = await apply(BASE, o.addNote, { id: 'Still' })
    expect(added).toContain('    [*] --> Still\n    note right of Still : Note\n')
    const edited = await apply(added, o.setNoteText, { index: 0, text: 'changed' })
    expect(edited).toContain('note right of Still : changed')
    const block = await apply(edited, o.setNoteText, { index: 0, text: 'l1\nl2' })
    expect(block).toContain('    note right of Still\n        l1\n        l2\n    end note\n')
    const again = await apply(block, o.setNoteText, { index: 0, text: 'x\ny\nz' })
    expect(again).toContain('        x\n        y\n        z\n    end note')
    expect(await apply(again, o.deleteNote, { index: 0 })).toBe(BASE)
  })

  it('sets and inserts direction', async () => {
    expect(await apply(FIXTURES.direction, o.setDirection, { direction: 'TB' })).toBe(
      FIXTURES.direction.replace('LR', 'TB')
    )
    expect(await apply(BASE, o.setDirection, { direction: 'LR' })).toBe(
      BASE.replace('stateDiagram-v2\n', 'stateDiagram-v2\n    direction LR\n')
    )
  })
})

describe('lossless editing', () => {
  it('leaves comments, blank lines, frontmatter and directives untouched', async () => {
    const t = FIXTURES.trivia
    const out = await apply(t, o.setTransitionLabel, { index: 0, label: 'hop' })
    expect(out).toBe(
      t.replace('    A --> B %% trailing comment', '    %% trailing comment\n    A --> B : hop')
    )
    const same = await apply(t, o.setTransitionLabel, { index: 1, label: 'went' })
    expect(same).toBe(t.replace('go %% another', 'went'))
  })

  it('preserves CRLF line endings for inserted lines', async () => {
    const out = await apply(FIXTURES.crlf, o.addState, { after: 'B' })
    expect(out).toBe(FIXTURES.crlf + '    B --> State1\r\n')
    expect(out.replace(/\r\n/g, '').includes('\n')).toBe(false)
    const del = await apply(FIXTURES.crlf, o.deleteTransitions, { indexes: [0] })
    expect(del.replace(/\r\n/g, '').includes('\n')).toBe(false)
  })

  it('keeps tab indentation', async () => {
    const out = await apply(FIXTURES.tabsAndUnits, o.addState, { after: 'D' })
    expect(out).toContain('\t\tD --> E\n\t\tD --> State1\n\t}')
  })
})

describe('gate', () => {
  it('rejects an op whose result Mermaid reads differently', async () => {
    const r = await runStateOp(BASE, o.renameState, { id: 'Still', label: 'a;b' })
    expect(r.ok).toBe(false)
  })

  it('rejects text that is not valid Mermaid', async () => {
    const res = await verifyStateOp(BASE, BASE + '    A --> \n', undefined)
    expect(res.ok).toBe(false)
    expect(res.diffs[0]).toMatch(/not valid Mermaid/)
  })

  it('rejects an unexpected semantic change and accepts the expected one', async () => {
    const after = BASE + '    Moving --> Still\n'
    const bad = await verifyStateOp(BASE, after, undefined)
    expect(bad.ok).toBe(false)
    const good = await verifyStateOp(BASE, after, (s) => {
      s.transitions.push({ src: 'Moving', dst: 'Still', label: '' })
      return s
    })
    expect(good.ok).toBe(true)
  })

  it('snapshots states, parents and notes from Mermaid', async () => {
    const snap = await snapshotFromText(COMP)
    expect(snap.states.a.parent).toBe('Active')
    expect(snap.states.Active.composite).toBe(true)
    expect(snap.transitions[0]).toEqual({ src: '[*]start', dst: 'Idle', label: '' })
  })
})

describe('type vs description', () => {
  it('refuses a pseudo-state type on a described state', () => {
    const r = o.setStateType(parseStateDiagram('stateDiagram-v2\n    A : desc\n    A --> B\n'), {
      id: 'A',
      type: 'choice'
    })
    expect(r.ok).toBe(false)
  })
})

describe('addStandaloneState & addComposite (empty and non-empty)', () => {
  const EMPTY_NL = 'stateDiagram-v2\n'
  const EMPTY_NO_NL = 'stateDiagram-v2'

  it('adds default state on empty canvas (with and without trailing newline)', async () => {
    const r1 = await runStateOp(EMPTY_NL, o.addStandaloneState, { type: 'default' })
    expect(r1.ok).toBe(true)
    if (r1.ok) {
      expect(r1.selection).toEqual({ states: ['State1'] })
      expect(r1.nextText).toBe('stateDiagram-v2\n    State1\n')
    }

    const r2 = await runStateOp(EMPTY_NO_NL, o.addStandaloneState, {})
    expect(r2.ok).toBe(true)
    if (r2.ok) {
      expect(r2.selection).toEqual({ states: ['State1'] })
      expect(r2.nextText).toBe('stateDiagram-v2\n    State1')
    }

    const rLabel = await runStateOp(EMPTY_NL, o.addStandaloneState, { label: 'Waiting Room' })
    expect(rLabel.ok).toBe(true)
    if (rLabel.ok) {
      expect(rLabel.selection).toEqual({ states: ['State1'] })
      expect(rLabel.nextText).toBe('stateDiagram-v2\n    state "Waiting Room" as State1\n')
    }
  })

  it('adds state with start marker on empty and non-empty canvases', async () => {
    const r1 = await runStateOp(EMPTY_NL, o.addStandaloneState, { withStart: true })
    expect(r1.ok).toBe(true)
    if (r1.ok) {
      expect(r1.selection).toEqual({ states: ['State1'] })
      expect(r1.nextText).toBe('stateDiagram-v2\n    [*] --> State1\n')
    }

    const r2 = await runStateOp(EMPTY_NO_NL, o.addStandaloneState, { withStart: true })
    expect(r2.ok).toBe(true)
    if (r2.ok) {
      expect(r2.selection).toEqual({ states: ['State1'] })
      expect(r2.nextText).toBe('stateDiagram-v2\n    [*] --> State1')
    }

    const r3 = await runStateOp(EMPTY_NL, o.addStandaloneState, {
      withStart: true,
      label: 'Init'
    })
    expect(r3.ok).toBe(true)
    if (r3.ok) {
      expect(r3.selection).toEqual({ states: ['State1'] })
      expect(r3.nextText).toBe('stateDiagram-v2\n    [*] --> State1\n    State1 : Init\n')
    }

    const rBase = await runStateOp(BASE, o.addStandaloneState, { withStart: true })
    expect(rBase.ok).toBe(true)
    if (rBase.ok) {
      expect(rBase.selection).toEqual({ states: ['State1'] })
      expect(rBase.nextText).toBe(BASE + '    [*] --> State1\n')
    }
  })

  it('adds choice, fork, and join pseudo-states on empty and non-empty canvases', async () => {
    for (const [type, prefix] of [
      ['choice', 'Choice'],
      ['fork', 'Fork'],
      ['join', 'Join']
    ] as const) {
      const rEmpty = await runStateOp(EMPTY_NL, o.addStandaloneState, { type })
      expect(rEmpty.ok).toBe(true)
      if (rEmpty.ok) {
        expect(rEmpty.selection).toEqual({ states: [`${prefix}1`] })
        expect(rEmpty.nextText).toBe(`stateDiagram-v2\n    state ${prefix}1 <<${type}>>\n`)
      }

      const rNoNl = await runStateOp(EMPTY_NO_NL, o.addStandaloneState, { type })
      expect(rNoNl.ok).toBe(true)
      if (rNoNl.ok) {
        expect(rNoNl.selection).toEqual({ states: [`${prefix}1`] })
        expect(rNoNl.nextText).toBe(`stateDiagram-v2\n    state ${prefix}1 <<${type}>>`)
      }

      const rBase = await runStateOp(BASE, o.addStandaloneState, { type })
      expect(rBase.ok).toBe(true)
      if (rBase.ok) {
        expect(rBase.selection).toEqual({ states: [`${prefix}1`] })
        expect(rBase.nextText).toBe(BASE + `    state ${prefix}1 <<${type}>>\n`)
      }
    }
  })

  it('adds composite with child state on empty and non-empty canvases', async () => {
    const rEmpty = await runStateOp(EMPTY_NL, o.addComposite, {})
    expect(rEmpty.ok).toBe(true)
    if (rEmpty.ok) {
      expect(rEmpty.selection).toEqual({ states: ['Group1'] })
      expect(rEmpty.nextText).toBe('stateDiagram-v2\n    state Group1 {\n        State1\n    }\n')
      const m = parseStateDiagram(rEmpty.nextText)
      expect(m.states.get('Group1')?.openStmt).toBeDefined()
      expect(m.states.get('State1')?.parentScope).toBe(
        m.stmts[m.states.get('Group1')!.openStmt!].scopeKey
      )
    }

    const rNoNl = await runStateOp(EMPTY_NO_NL, o.addComposite, {})
    expect(rNoNl.ok).toBe(true)
    if (rNoNl.ok) {
      expect(rNoNl.selection).toEqual({ states: ['Group1'] })
      expect(rNoNl.nextText).toBe('stateDiagram-v2\n    state Group1 {\n        State1\n    }')
    }

    const rTitled = await runStateOp(EMPTY_NL, o.addComposite, { title: 'Auth Flow' })
    expect(rTitled.ok).toBe(true)
    if (rTitled.ok) {
      expect(rTitled.selection).toEqual({ states: ['Group1'] })
      expect(rTitled.nextText).toBe(
        'stateDiagram-v2\n    state "Auth Flow" as Group1 {\n        State1\n    }\n'
      )
    }

    const rBase = await runStateOp(BASE, o.addComposite, {})
    expect(rBase.ok).toBe(true)
    if (rBase.ok) {
      expect(rBase.selection).toEqual({ states: ['Group1'] })
      expect(rBase.nextText).toBe(BASE + '    state Group1 {\n        State1\n    }\n')
      const rSecond = await runStateOp(rBase.nextText, o.addComposite, {})
      expect(rSecond.ok).toBe(true)
      if (rSecond.ok) {
        expect(rSecond.selection).toEqual({ states: ['Group2'] })
        expect(rSecond.nextText).toContain('state Group2 {\n        State2\n    }')
      }
    }
  })

  it('increments standalone state ids on non-empty canvases', async () => {
    const first = await apply(BASE, o.addStandaloneState, { type: 'default' })
    expect(first).toBe(BASE + '    State1\n')
    const second = await apply(first, o.addStandaloneState, { type: 'default' })
    expect(second).toBe(first + '    State2\n')
  })
})
