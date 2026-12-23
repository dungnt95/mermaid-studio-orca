import { describe, expect, it } from 'vitest'
import { readConfigLayoutFrontmatter, readDiagramStyle, writeDiagramStyle } from './frontmatter'

describe('writeDiagramStyle', () => {
  it('prepends frontmatter when missing', () => {
    expect(
      writeDiagramStyle('flowchart LR\n  A-->B\n', { theme: 'forest', look: 'handDrawn' })
    ).toBe('---\nconfig:\n  theme: forest\n  handDrawn: true\n---\nflowchart LR\n  A-->B\n')
  })

  it('adds a config block and preserves other keys', () => {
    expect(writeDiagramStyle('---\ntitle: Demo\n---\nflowchart LR\n', { theme: 'forest' })).toBe(
      '---\ntitle: Demo\nconfig:\n  theme: forest\n---\nflowchart LR\n'
    )
  })

  it('updates keys in place and keeps unknown nested settings', () => {
    const src =
      '---\nconfig:\n  theme: dark\n  flowchart:\n    curve: basis\n  layout: dagre\ntitle: X\n---\nflowchart LR\n'
    expect(writeDiagramStyle(src, { theme: 'forest', look: 'handDrawn' })).toBe(
      '---\nconfig:\n  theme: forest\n  flowchart:\n    curve: basis\n  layout: dagre\n  handDrawn: true\ntitle: X\n---\nflowchart LR\n'
    )
  })

  it('writes and replaces themeVariables as quoted strings', () => {
    const once = writeDiagramStyle('flowchart LR\n', {
      theme: 'base',
      themeVariables: { primaryColor: '#ff0000', fontFamily: 'ui-serif, "Times New Roman", serif' }
    }) as string
    expect(once).toBe(
      '---\nconfig:\n  theme: base\n  themeVariables:\n    primaryColor: "#ff0000"\n    fontFamily: "ui-serif, \\"Times New Roman\\", serif"\n---\nflowchart LR\n'
    )
    expect(readDiagramStyle(once)).toEqual({
      theme: 'base',
      look: null,
      themeVariables: { primaryColor: '#ff0000', fontFamily: 'ui-serif, "Times New Roman", serif' }
    })
    const twice = writeDiagramStyle(once, { themeVariables: { lineColor: '#111' } }) as string
    expect(readDiagramStyle(twice).themeVariables).toEqual({ lineColor: '#111' })
    expect(twice).toContain('  theme: base\n')
  })

  it('removes keys on reset and drops empty config / frontmatter', () => {
    const styled = writeDiagramStyle('flowchart LR\n', {
      theme: 'base',
      look: 'handDrawn',
      themeVariables: { primaryColor: '#fff' }
    }) as string
    expect(writeDiagramStyle(styled, { theme: null, look: null, themeVariables: null })).toBe(
      'flowchart LR\n'
    )
    const withTitle = '---\ntitle: T\nconfig:\n  theme: dark\n  layout: elk\n---\nflowchart LR\n'
    expect(writeDiagramStyle(withTitle, { theme: null })).toBe(
      '---\ntitle: T\nconfig:\n  layout: elk\n---\nflowchart LR\n'
    )
    expect(
      writeDiagramStyle('---\nconfig:\n  theme: dark\n---\nflowchart LR\n', { theme: null })
    ).toBe('flowchart LR\n')
  })

  it('leaves untouched keys when patch omits them', () => {
    const src = '---\nconfig:\n  theme: dark\n  look: handDrawn\n---\nflowchart LR\n'
    expect(writeDiagramStyle(src, { look: 'classic' })).toBe(
      '---\nconfig:\n  theme: dark\n  look: classic\n---\nflowchart LR\n'
    )
  })

  it('migrates the legacy look when changing style and honors explicit handDrawn', () => {
    const legacy =
      '---\nconfig:\n  look: handDrawn\n  flowchart:\n    curve: basis\n---\nflowchart LR\n'
    expect(readDiagramStyle(legacy).look).toBe('handDrawn')
    expect(writeDiagramStyle(legacy, { look: 'handDrawn' })).toBe(
      '---\nconfig:\n  flowchart:\n    curve: basis\n  handDrawn: true\n---\nflowchart LR\n'
    )
    expect(writeDiagramStyle(legacy, { look: null })).toBe(
      '---\nconfig:\n  flowchart:\n    curve: basis\n---\nflowchart LR\n'
    )
    expect(
      readDiagramStyle('---\nconfig:\n  handDrawn: false\n  look: handDrawn\n---\nflowchart LR\n')
        .look
    ).toBeNull()
    expect(readDiagramStyle('---\nconfig:\n  handDrawn: true\n---\nflowchart LR\n').look).toBe(
      'handDrawn'
    )
  })

  it('is idempotent', () => {
    const patch = { theme: 'forest', themeVariables: { fontFamily: 'serif' } }
    const once = writeDiagramStyle('flowchart LR\n', patch) as string
    expect(writeDiagramStyle(once, patch)).toBe(once)
  })

  it('works on the frontmatter of a markdown mermaid block body', () => {
    const block = '---\ntitle: Block\n---\nflowchart TD\n  A-->B'
    const next = writeDiagramStyle(block, { theme: 'neutral' }) as string
    expect(next).toBe('---\ntitle: Block\nconfig:\n  theme: neutral\n---\nflowchart TD\n  A-->B')
    expect(readDiagramStyle(next).theme).toBe('neutral')
  })

  it('refuses inline config it cannot merge', () => {
    expect(
      writeDiagramStyle('---\nconfig: { theme: dark }\n---\nflowchart LR\n', { theme: 'forest' })
    ).toBeNull()
  })

  it('preserves CRLF line endings', () => {
    expect(writeDiagramStyle('flowchart LR\r\n', { theme: 'forest' })).toBe(
      '---\r\nconfig:\r\n  theme: forest\r\n---\r\nflowchart LR\r\n'
    )
  })
})

describe('readDiagramStyle', () => {
  it('returns empty style without frontmatter or config', () => {
    expect(readDiagramStyle('flowchart LR\n')).toEqual({
      theme: null,
      look: null,
      themeVariables: {}
    })
    expect(readDiagramStyle('---\ntitle: x\n---\nflowchart LR\n').theme).toBeNull()
  })

  it('reads plain and quoted values', () => {
    const src =
      "---\nconfig:\n  theme: 'forest' # c\n  look: handDrawn\n  themeVariables:\n    lineColor: '#abc'\n---\nflowchart LR\n"
    expect(readDiagramStyle(src)).toEqual({
      theme: 'forest',
      look: 'handDrawn',
      themeVariables: { lineColor: '#abc' }
    })
  })
})

describe('readConfigLayoutFrontmatter', () => {
  it('reads config.layout when present and returns null otherwise', () => {
    expect(readConfigLayoutFrontmatter('flowchart LR\n')).toBeNull()
    expect(readConfigLayoutFrontmatter('---\nconfig:\n  layout: elk\n---\nflowchart LR\n')).toBe(
      'elk'
    )
    expect(
      readConfigLayoutFrontmatter('---\ntitle: X\nconfig:\n  layout: dagre\n---\nflowchart LR\n')
    ).toBe('dagre')
    expect(
      readConfigLayoutFrontmatter('---\nconfig:\n  theme: dark\n---\nflowchart LR\n')
    ).toBeNull()
    expect(
      readConfigLayoutFrontmatter('---\nconfig:\n  layout: layered\n---\nflowchart LR\n')
    ).toBe('dagre')
    expect(
      readConfigLayoutFrontmatter('---\nconfig:\n  layout: compass\n---\narchitecture\n')
    ).toBe('dagre')
    expect(
      readConfigLayoutFrontmatter(
        '---\nconfig:\n  flowchart:\n    layout: elk\n---\nflowchart LR\n'
      )
    ).toBeNull()
  })
})
