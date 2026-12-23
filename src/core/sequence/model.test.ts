// @vitest-environment jsdom
import mermaid from 'mermaid'
import { beforeAll, describe, expect, it } from 'vitest'
import { SEQ_FIXTURES } from './fixtures'
import { extractSeqSnapshot, verifySeqModel } from './gate'
import { buildSeqModel } from './model'
import { stmtMessages } from './snapshot'

beforeAll(() => {
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
})

describe('sequence model corpus', () => {
  for (const [name, text] of Object.entries(SEQ_FIXTURES)) {
    it(`${name}: model agrees with Mermaid's db`, async () => {
      const check = await verifySeqModel(text)
      expect(check).toEqual({ ok: true })
    })

    it(`${name}: token ranges are lossless`, () => {
      const model = buildSeqModel(text)
      expect(model.stmts.length).toBeGreaterThan(0)
      // Replacing every token range with its own text is a no-op and ranges never overlap.
      const patches: { from: number; to: number }[] = []
      for (const st of model.stmts) {
        expect(st.from).toBeGreaterThanOrEqual(st.lineFrom)
        expect(st.to).toBeLessThanOrEqual(st.lineTo)
        expect(text.slice(st.lineFrom, st.from).trim()).toBe(
          st.solo ? '' : text.slice(st.lineFrom, st.from).trim()
        )
        if (st.kind === 'message') {
          expect(text.slice(st.arrowRange.from, st.arrowRange.to)).toBe(st.arrow)
          expect(text.slice(st.fromRange.from, st.fromRange.to)).toBe(st.from_)
          expect(text.slice(st.toRange.from, st.toRange.to)).toBe(st.to_)
          expect(text.slice(st.textRange.from, st.textRange.to)).toBe(st.text)
        }
        patches.push(st)
      }
      for (let i = 1; i < patches.length; i++)
        expect(patches[i].from).toBeGreaterThanOrEqual(patches[i - 1].to)
    })
  }

  it('indexes the parsed sequence statements including activations', async () => {
    const text = SEQ_FIXTURES.activations
    const model = buildSeqModel(text)
    const snap = await extractSeqSnapshot(text)
    expect(snap.messages.length).toBe(model.dbCount)
    for (const st of model.stmts) {
      if (st.dbIndex >= 0) {
        expect(snap.messages.slice(st.dbIndex, st.dbIndex + st.dbCount)).toMatchObject(
          stmtMessages(model, st)
        )
      }
    }
  })

  it('parses message pieces', () => {
    const m = buildSeqModel('sequenceDiagram\n  Alice Smith-->>+Bob : hi there ; x\n')
    const st = m.stmts[1]
    expect(st).toMatchObject({
      kind: 'message',
      from_: 'Alice Smith',
      to_: 'Bob',
      arrow: '-->>',
      activation: '+',
      text: 'hi there'
    })
  })

  it('exposes actors in creation order', async () => {
    const snap = await extractSeqSnapshot(SEQ_FIXTURES.createDestroy)
    expect(snap.actors.map((a) => a.id)).toEqual(['A', 'B', 'C', 'D'])
  })
})
