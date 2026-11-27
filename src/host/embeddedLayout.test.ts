import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { createLayoutBlock, type LayoutSidecar } from '../core/layout/sidecar'
import { joinEmbeddedLayout, LAYOUT_KEY, splitEmbeddedLayout } from './embeddedLayout'

function layoutOf(x = 10): LayoutSidecar {
  const block = createLayoutBlock({ index: 0, hash: 'abc' }, 'manual')
  block.nodes = { A: { x, y: 20 } }
  return { version: 1, blocks: [block] }
}

describe('embeddedLayout', () => {
  it('passes through text without frontmatter', () => {
    const text = 'flowchart TD\n  A --> B\n'
    expect(splitEmbeddedLayout(text)).toEqual({ text, layout: null })
    expect(joinEmbeddedLayout({ text, layout: null })).toBe(text)
    expect(joinEmbeddedLayout({ text, layout: { version: 1, blocks: [] } })).toBe(text)
  })

  it('prepends frontmatter when joining', () => {
    const out = joinEmbeddedLayout({ text: 'flowchart TD\n', layout: layoutOf() })
    expect(out.startsWith(`---\n${LAYOUT_KEY}: {`)).toBe(true)
    expect(out.endsWith('\n---\nflowchart TD\n')).toBe(true)
    expect(out.split('\n')[1]).not.toContain('\n')
  })

  it('appends to existing config frontmatter and restores it on split', () => {
    const text = '---\nconfig:\n  theme: dark\n---\nflowchart TD\n'
    const joined = joinEmbeddedLayout({ text, layout: layoutOf() })
    const lines = joined.split('\n')
    expect(lines[3]).toMatch(new RegExp(`^${LAYOUT_KEY}: `))
    expect(lines[4]).toBe('---')
    expect(splitEmbeddedLayout(joined)).toEqual({ text, layout: layoutOf() })
  })

  it('handles markdown files with frontmatter', () => {
    const text = '---\ntitle: Doc\n---\n# Hi\n\n```mermaid\nflowchart TD\n```\n'
    const joined = joinEmbeddedLayout({ text, layout: layoutOf() })
    expect(splitEmbeddedLayout(joined)).toEqual({ text, layout: layoutOf() })
  })

  it('preserves CRLF', () => {
    const text = '---\r\ntitle: x\r\n---\r\nflowchart TD\r\n'
    const joined = joinEmbeddedLayout({ text, layout: layoutOf() })
    expect(joined.replace(/\r\n/g, '')).not.toContain('\n')
    expect(splitEmbeddedLayout(joined)).toEqual({ text, layout: layoutOf() })
    const plain = 'flowchart TD\r\n  A --> B\r\n'
    const j2 = joinEmbeddedLayout({ text: plain, layout: layoutOf() })
    expect(j2.startsWith('---\r\n')).toBe(true)
    expect(splitEmbeddedLayout(j2)).toEqual({ text: plain, layout: layoutOf() })
  })

  it('keeps an invalid layout line untouched', () => {
    const file = `---\n${LAYOUT_KEY}: {not json\n---\nflowchart TD\n`
    expect(splitEmbeddedLayout(file)).toEqual({ text: file, layout: null })
    const wrong = `---\n${LAYOUT_KEY}: {"version":2,"blocks":[]}\n---\nx\n`
    expect(splitEmbeddedLayout(wrong)).toEqual({ text: wrong, layout: null })
  })

  it('drops the frontmatter when only the layout line was in it', () => {
    const file = joinEmbeddedLayout({ text: 'flowchart TD\n', layout: layoutOf() })
    expect(splitEmbeddedLayout(file).text).toBe('flowchart TD\n')
    expect(splitEmbeddedLayout(file).layout).toEqual(layoutOf())
  })

  it('roundtrips: split(join(v)) = v and join(split(f)) = f', () => {
    const line = fc
      .stringMatching(/^[a-zA-Z0-9 :#>_-]{0,20}$/)
      .filter((l) => !l.startsWith(LAYOUT_KEY))
    const body = fc.array(line, { maxLength: 6 }).map((ls) => ls.join('\n'))
    const front = fc
      .array(
        line.filter((l) => l.trim() !== '' && !l.startsWith('---')),
        { minLength: 1, maxLength: 3 }
      )
      .map((ls) => `---\n${ls.join('\n')}\n---\n`)
    const text = fc.oneof(
      body,
      fc.tuple(front, body).map(([f, b]) => f + b)
    )
    const layout = fc.oneof(
      fc.constant(null),
      fc.integer({ min: -1000, max: 1000 }).map((x) => layoutOf(x))
    )
    fc.assert(
      fc.property(text, layout, (t, l) => {
        const v = { text: t, layout: l }
        const file = joinEmbeddedLayout(v)
        expect(splitEmbeddedLayout(file)).toEqual(v)
        expect(joinEmbeddedLayout(splitEmbeddedLayout(file))).toBe(file)
      })
    )
  })
})
