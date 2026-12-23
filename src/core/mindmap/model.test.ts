// @vitest-environment jsdom
import mermaid from 'mermaid'
import { beforeAll, describe, expect, it } from 'vitest'
import { compareModelToTree, extractMindmapTree } from './gate'
import { parseMindmap } from './model'

export const CORPUS: Record<string, string> = {
  minimal: 'mindmap\n  root\n    a\n    b\n',
  shapes: [
    'mindmap',
    '  root((Root))',
    '    A[Square one]',
    '      A1',
    '      A2(round)',
    '    B))bang((',
    '    C)cloud(',
    '    D{{hex}}',
    '    E(rounded text)',
    ''
  ].join('\n'),
  idless: 'mindmap\n  [Square root]\n    (rounded kid)\n    ((circle kid))\n',
  icons: [
    'mindmap',
    '  root',
    '    A',
    '    ::icon(fa fa-book)',
    '    B[Bee]',
    '      ::icon(mdi mdi-bee)',
    '      :::urgent large',
    '    C(See)',
    '    :::cls',
    ''
  ].join('\n'),
  comments: [
    '%% leading comment',
    'mindmap',
    '  %% inside',
    '  root',
    '',
    '    a',
    '    %% between',
    '',
    '    b',
    '  %% trailing',
    ''
  ].join('\n'),
  tabs: 'mindmap\n\troot\n\t\ta\n\t\t\ta1\n\t\tb\n',
  mixed: 'mindmap\n  root\n\t\t\ta\n\t\t\t\t\ta1\n   b\n',
  crlf: 'mindmap\r\n  root\r\n    a[One]\r\n    ::icon(fa fa-x)\r\n    b\r\n',
  noTrailingNewline: 'mindmap\n  root\n    a\n    b',
  frontmatter: '---\ntitle: T\n---\nmindmap\n  root\n    a\n',
  directive: '%%{init: {"theme": "forest"}}%%\nmindmap\n  root\n    a\n',
  multiDirective: '%%{init: {\n  "theme": "forest"\n}}%%\nmindmap\n  root\n    a\n',
  markdown: 'mindmap\n  root\n    a["`**bold** and *it*`"]\n    b["`multi\nline`"]\n    c\n',
  quoted: 'mindmap\n  root\n    a["text (with) parens"]\n    b("another ] one")\n',
  deepMixedDedent: 'mindmap\n  root\n      a\n        a1\n    b\n   c\n',
  wideRoot: 'mindmap\n      root\n        a\n          b\n        c\n',
  trailingComment: 'mindmap\n  root\n    a %% c\n    b[x] %% d\n',
  trailingSpaces: 'mindmap\n  root  \n    a   \n    b[x]   \n'
}

describe('parseMindmap', () => {
  beforeAll(() => mermaid.initialize({ startOnLoad: false }))

  for (const [name, src] of Object.entries(CORPUS)) {
    it(`corpus "${name}" agrees with Mermaid's own tree`, async () => {
      const parsed = parseMindmap(src)
      expect(parsed.ok, parsed.ok ? '' : parsed.reason).toBe(true)
      if (!parsed.ok) return
      const tree = await extractMindmapTree(src)
      expect(compareModelToTree(parsed.model, tree)).toEqual([])
    })
  }

  it('reports shapes, ids, decorations and offsets', () => {
    const r = parseMindmap(CORPUS.icons)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const [root, a, bee, c] = r.model.nodes
    expect(root.shape).toBe('default')
    expect(a.decos.map((d) => [d.kind, d.value, d.ownLine])).toEqual([['icon', 'fa fa-book', true]])
    expect(bee.id).toBe('B')
    expect(bee.index).toBe(2)
    expect(c.parent).toBe(bee.parent)
    expect(bee.decos.map((d) => d.kind)).toEqual(['icon', 'class'])
    expect(c.decos.map((d) => [d.kind, d.value, d.ownLine])).toEqual([['class', 'cls', true]])
    expect(r.model.text.slice(a.headFrom, a.contentEnd)).toBe('A\n    ::icon(fa fa-book)')
  })

  it('detects eol and the indent unit', () => {
    const crlf = parseMindmap(CORPUS.crlf)
    const tabs = parseMindmap(CORPUS.tabs)
    expect(crlf.ok && crlf.model.eol).toBe('\r\n')
    expect(tabs.ok && tabs.model.unit).toBe('\t')
    const wide = parseMindmap(CORPUS.wideRoot)
    expect(wide.ok && wide.model.unit).toBe('  ')
  })

  it('is lossless: every node range slices back to its own text', () => {
    for (const src of Object.values(CORPUS)) {
      const r = parseMindmap(src)
      if (!r.ok) continue
      for (const n of r.model.nodes) {
        expect(src.slice(n.textFrom, n.textTo)).toBe(n.text)
        expect(src.slice(n.lineStart, n.headFrom)).toBe(n.indent)
        expect(n.subtreeEnd).toBeGreaterThanOrEqual(n.endOffset)
      }
    }
  })

  it('parses empty mindmaps with headerEnd preserved', () => {
    for (const [src, headerEnd, eol] of [
      ['mindmap\n', 8, '\n'],
      ['mindmap', 7, '\n'],
      ['mindmap\r\n', 9, '\r\n'],
      ['%% comment\nmindmap\n', 19, '\n'],
      ['---\ntitle: T\n---\nmindmap\n', 25, '\n']
    ] as const) {
      const r = parseMindmap(src)
      expect(r.ok, r.ok ? '' : r.reason).toBe(true)
      if (!r.ok) continue
      expect(r.model.nodes).toEqual([])
      expect(r.model.unit).toBe('  ')
      expect(r.model.headerEnd).toBe(headerEnd)
      expect(r.model.eol).toBe(eol)
    }
  })

  it('refuses constructs it cannot place', () => {
    expect(parseMindmap('flowchart TD\n A-->B').ok).toBe(false)
    expect(parseMindmap('mindmap\n  root\n  other\n').ok).toBe(false)
    expect(parseMindmap('mindmap\n  root\n    a[unterminated\n').ok).toBe(false)
    expect(parseMindmap('mindmap\n  root\n    a[x] trailing\n').ok).toBe(false)
    // Valid for Mermaid, but not placeable by the lossless scanner: stays read-only.
    expect(parseMindmap('mindmap root\n  a\n').ok).toBe(false)
    expect(parseMindmap('mindmap\n  root\n    -)exploding(-\n').ok).toBe(false)
  })
})
