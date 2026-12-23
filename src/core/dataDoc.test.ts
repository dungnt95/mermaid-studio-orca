import { describe, expect, it } from 'vitest'
import { dataEntryAtOffset, mapDataAst, wrapDataDocument } from './dataDoc'
import { prepareMermaid } from './mermaidPrepare'

describe('data document offsets', () => {
  it('keeps raw UTF-16 offsets for keys, values and nested array entries', async () => {
    const raw = '{"😀":"hi","nested":{"x":[10,20]}}'
    const wrapped = wrapDataDocument(raw, 'json')
    expect(wrapped).toEqual({ mermaidSource: `json\n${raw}`, lineOffset: 1, charOffset: 5 })
    const prepared = await prepareMermaid(wrapped.mermaidSource)
    const entries = mapDataAst(prepared.parse.ast, wrapped.charOffset, raw.length)
    const emoji = entries.find((entry) => entry.id === '["😀"]')!
    expect(raw.slice(emoji.keyRange!.from, emoji.keyRange!.to)).toBe('"😀"')
    expect(raw.slice(emoji.valueRange!.from, emoji.valueRange!.to)).toBe('"hi"')
    expect(dataEntryAtOffset(entries, raw.indexOf('20'))?.id).toBe('nested.x[1]')
    expect(dataEntryAtOffset(entries, raw.indexOf('"nested"'))?.id).toBe('nested')
    expect(dataEntryAtOffset(entries, raw.indexOf('"nested"') + '"nested"'.length)?.id).toBe(
      'nested'
    )
    expect(dataEntryAtOffset(entries, raw.indexOf('20') + 2)?.id).toBe('nested.x[1]')
    expect(entries.find((entry) => entry.id === 'nested.x[1]')?.parentId).toBe('nested.x')
  })

  it('maps repeated keys and nested array items to their own exact spans', async () => {
    const raw = '{"a":1,"a":[{"b":"x"}]}'
    const { mermaidSource, charOffset } = wrapDataDocument(raw, 'json')
    const prepared = await prepareMermaid(mermaidSource)
    const entries = mapDataAst(prepared.parse.ast, charOffset, raw.length)
    const duplicate = entries.find((entry) => entry.id === 'a@2')!
    const child = entries.find((entry) => entry.id === 'a@2[0].b')!
    expect(raw.slice(duplicate.keyRange!.from, duplicate.keyRange!.to)).toBe('"a"')
    expect(raw.slice(duplicate.valueRange!.from, duplicate.valueRange!.to)).toBe('[{"b":"x"}]')
    expect(raw.slice(child.keyRange!.from, child.keyRange!.to)).toBe('"b"')
    expect(raw.slice(child.valueRange!.from, child.valueRange!.to)).toBe('"x"')
    expect(dataEntryAtOffset(entries, raw.indexOf('"x"') + 3)?.id).toBe('a@2[0].b')
    expect(child.parentId).toBe('a@2[0]')
  })

  it('maps YAML aliases without resolving them to their anchor', async () => {
    const raw = 'a: &base\n  x: 😀\nb: *base\n'
    const { mermaidSource, charOffset } = wrapDataDocument(raw, 'yaml')
    const parsed = await prepareMermaid(mermaidSource)
    const entries = mapDataAst(parsed.parse.ast, charOffset, raw.length)
    const alias = entries.find((entry) => entry.id === 'b')!
    expect(raw.slice(alias.valueRange!.from, alias.valueRange!.to)).toBe('*base')
    expect(dataEntryAtOffset(entries, raw.indexOf('*base'))?.id).toBe('b')
  })

  it('does not shift diagram source, including alias headers', async () => {
    for (const source of ['json-beta\n{"a":1}', 'yaml-beta\na: 1']) {
      const prepared = await prepareMermaid(source)
      const entry = mapDataAst(prepared.parse.ast, 0, source.length).find(
        (item) => item.id === 'a'
      )!
      expect(source.slice(entry.keyRange!.from, entry.keyRange!.to)).toMatch(/a/)
      expect(source.slice(entry.valueRange!.from, entry.valueRange!.to)).toBe('1')
    }
  })

  it('preserves parser errors without altering the raw document', async () => {
    for (const [raw, kind] of [
      ['{"a":', 'json'],
      ['!custom value', 'yaml']
    ] as const) {
      const wrapped = wrapDataDocument(raw, kind)
      await expect(prepareMermaid(wrapped.mermaidSource)).rejects.toMatchObject({ line: 2 })
      expect(wrapped.mermaidSource.slice(wrapped.charOffset)).toBe(raw)
    }
  })
})
