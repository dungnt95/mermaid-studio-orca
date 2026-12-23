import { highlightTree } from '@lezer/highlight'
import { describe, expect, it } from 'vitest'
import { mermaidHighlightStyle, mermaidLanguage, mermaidStreamLanguage } from './highlight'

interface TokenSpan {
  text: string
  cls: string
}

function tokenize(code: string, kind?: 'json' | 'yaml'): TokenSpan[] {
  const tree = (kind ? mermaidLanguage(kind).language : mermaidStreamLanguage).parser.parse(code)
  const out: TokenSpan[] = []
  highlightTree(tree, mermaidHighlightStyle, (from, to, cls) => {
    out.push({ text: code.slice(from, to), cls })
  })
  return out
}

function classFor(tokens: TokenSpan[], text: string): string | undefined {
  return tokens.find((t) => t.text === text)?.cls
}

describe('highlight.ts', () => {
  it('highlights embedded and raw data and architecture syntax', () => {
    for (const code of [
      'json\n{"name": "test", "enabled": true, "count": 42}',
      '{"name": "test", "enabled": true, "count": 42}'
    ]) {
      const tokens = tokenize(code, code.startsWith('json') ? undefined : 'json')
      expect(classFor(tokens, '"name"')).toBe('cm-mm-prop')
      expect(classFor(tokens, '"test"')).toBe('cm-mm-string')
      expect(classFor(tokens, 'true')).toBe('cm-mm-atom')
      expect(classFor(tokens, '42')).toBe('cm-mm-number')
    }
    const yaml = tokenize("name: 'test'\nenabled: false", 'yaml')
    expect(classFor(yaml, 'name')).toBe('cm-mm-prop')
    expect(classFor(yaml, "'test'")).toBe('cm-mm-string')
    expect(classFor(yaml, 'false')).toBe('cm-mm-atom')
    const arch = tokenize('architecture\nservice api in cloud\napi:R --> L:db{group}')
    expect(classFor(arch, 'architecture')).toBe('cm-mm-header')
    expect(classFor(arch, 'service')).toBe('cm-mm-keyword')
    expect(classFor(arch, ':R')).toBe('cm-mm-atom')
    expect(classFor(arch, '{group}')).toBe('cm-mm-atom')
  })

  it('highlights diagram headers and direction tokens', () => {
    const tokens = tokenize('flowchart LR\nsequenceDiagram\ngraph TB')
    expect(classFor(tokens, 'flowchart')).toBe('cm-mm-header')
    expect(classFor(tokens, 'LR')).toBe('cm-mm-atom')
    expect(classFor(tokens, 'sequenceDiagram')).toBe('cm-mm-header')
    expect(classFor(tokens, 'graph')).toBe('cm-mm-header')
    expect(classFor(tokens, 'TB')).toBe('cm-mm-atom')
  })

  it('highlights frontmatter without diagram-keyword collision', () => {
    const code = [
      '---',
      'title: My Diagram',
      'flowchart: false',
      'count: 3',
      '---',
      'flowchart LR'
    ].join('\n')
    const tokens = tokenize(code)
    expect(tokens[0]).toEqual({ text: '---', cls: 'cm-mm-meta' })
    expect(classFor(tokens, 'title')).toBe('cm-mm-prop')
    // Must be YAML propertyName, NOT diagram header!
    expect(tokens.find((t) => t.text === 'flowchart' && t.cls === 'cm-mm-prop')).toBeTruthy()
    expect(classFor(tokens, 'false')).toBe('cm-mm-atom')
    expect(classFor(tokens, '3')).toBe('cm-mm-number')
    expect(tokens.find((t) => t.text === 'flowchart' && t.cls === 'cm-mm-header')).toBeTruthy()
  })

  it('highlights comments and multi-line directives', () => {
    const code = [
      'flowchart LR',
      '  %% plain comment',
      '  %%{init: {',
      '    "theme": "dark"',
      '  }}%%',
      '  A --> B %% trailing'
    ].join('\n')
    const tokens = tokenize(code)
    expect(classFor(tokens, '%% plain comment')).toBe('cm-mm-comment')
    expect(classFor(tokens, '%% trailing')).toBe('cm-mm-comment')
    expect(tokens.some((t) => t.cls === 'cm-mm-meta' && t.text.includes('%%{init:'))).toBe(true)
    expect(tokens.some((t) => t.cls === 'cm-mm-meta' && t.text.includes('}}%%'))).toBe(true)
  })

  it('highlights :::cls, classDef, class, style, linkStyle, click, subgraph, end', () => {
    const code = [
      'flowchart LR',
      '  subgraph S1',
      '    A["Node A"]:::biz --> B:::chosen',
      '  end',
      '  classDef biz fill:#cfe8ff,stroke:#2b6cb0',
      '  class A,B biz',
      '  style A fill:#f9f,stroke-width:2px',
      '  linkStyle 0 stroke:#ff3',
      '  click A "https://example.com"'
    ].join('\n')
    const tokens = tokenize(code)
    expect(classFor(tokens, 'subgraph')).toBe('cm-mm-keyword')
    expect(classFor(tokens, 'end')).toBe('cm-mm-keyword')
    expect(classFor(tokens, ':::')).toBe('cm-mm-operator')
    expect(classFor(tokens, 'biz')).toBe('cm-mm-class')
    expect(classFor(tokens, 'chosen')).toBe('cm-mm-class')
    expect(classFor(tokens, 'classDef')).toBe('cm-mm-keyword')
    expect(classFor(tokens, 'class')).toBe('cm-mm-keyword')
    expect(classFor(tokens, 'style')).toBe('cm-mm-keyword')
    expect(classFor(tokens, 'linkStyle')).toBe('cm-mm-keyword')
    expect(classFor(tokens, 'click')).toBe('cm-mm-keyword')
    expect(classFor(tokens, 'fill')).toBe('cm-mm-prop')
    expect(classFor(tokens, '#cfe8ff')).toBe('cm-mm-color')
  })

  it('highlights arrows, inline edge labels, pipe labels, brackets, and v12 @{ }', () => {
    const code = [
      'flowchart LR',
      '  A[rect] -->|pipe label| B(round)',
      '  B -- inline text --> C{diamond}',
      '  C -.-> D ==> E --o F --x G <--> H ~~~ I',
      '  J@{ shape: cyl, label: "DB" }'
    ].join('\n')
    const tokens = tokenize(code)
    expect(classFor(tokens, '-->')).toBe('cm-mm-operator')
    expect(classFor(tokens, '-.->')).toBe('cm-mm-operator')
    expect(classFor(tokens, '==>')).toBe('cm-mm-operator')
    expect(classFor(tokens, '--o')).toBe('cm-mm-operator')
    expect(classFor(tokens, '--x')).toBe('cm-mm-operator')
    expect(classFor(tokens, '<-->')).toBe('cm-mm-operator')
    expect(classFor(tokens, '~~~')).toBe('cm-mm-operator')
    expect(classFor(tokens, 'pipe label')).toBe('cm-mm-edgeLabel')
    expect(tokens.some((t) => t.cls === 'cm-mm-edgeLabel' && t.text.includes('inline text'))).toBe(
      true
    )
    expect(classFor(tokens, '[')).toBe('cm-mm-bracket')
    expect(classFor(tokens, '@{')).toBe('cm-mm-bracket')
    expect(classFor(tokens, 'shape')).toBe('cm-mm-prop')
    expect(classFor(tokens, 'cyl')).toBe('cm-mm-atom')
    expect(classFor(tokens, '"DB"')).toBe('cm-mm-string')
  })
})
