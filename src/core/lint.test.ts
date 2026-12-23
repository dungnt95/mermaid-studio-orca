// @vitest-environment jsdom
import { Text } from '@codemirror/state'
import mermaid from 'mermaid'
import { beforeAll, describe, expect, it } from 'vitest'
import { detectDiagramKind, mermaidErrorToDiagnostics, mermaidWarningsToDiagnostics } from './lint'
import { prepareMermaid } from './mermaidPrepare'

const BROKEN_SAMPLES: Array<{ name: string; code: string; expectedSlice?: string }> = [
  { name: '1_bad_arrow_single_dash', code: 'flowchart LR\n  A -> B', expectedSlice: '-' },
  { name: '2_unclosed_bracket', code: 'flowchart LR\n  A[Start --> B[End]' },
  { name: '3_unclosed_quote', code: 'flowchart LR\n  A["Unclosed label] --> B' },
  {
    name: '4_unknown_diagram_header',
    code: 'flowchar LR\n  A --> B'
  },
  { name: '5_unclosed_subgraph', code: 'flowchart LR\n  subgraph S1\n    A --> B' },
  { name: '6_stray_end', code: 'flowchart LR\n  A --> B\n  end', expectedSlice: 'end' },
  { name: '7_unclosed_v12_attr_brace', code: 'flowchart LR\n  A@{ shape: rect\n  A --> B' },
  {
    name: '8_unknown_v12_shape',
    code: 'flowchart LR\n  A@{ shape: totally_fake_shape }',
    expectedSlice: '@{ shape: totally_fake_shape }'
  },
  { name: '9_unclosed_pipe_edge_label', code: 'flowchart LR\n  A -->|missing close B' },
  {
    name: '10_broken_frontmatter_yaml',
    code: '---\ntitle: [unclosed\n---\nflowchart LR\n  A --> B'
  },
  {
    name: '11_incomplete_classDef',
    code: 'flowchart LR\n  A --> B\n  classDef'
  },
  {
    name: '12_invalid_linkStyle_index',
    code: 'flowchart LR\n  A --> B\n  linkStyle abc stroke:red',
    expectedSlice: 'abc'
  },
  { name: '13_trailing_arrow_eof', code: 'flowchart LR\n  A -->' }
]

describe('lint.ts', () => {
  beforeAll(() => {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
  })

  it('normalizes all 13 broken spike samples from real mermaid.parse() into valid Diagnostic[]', async () => {
    for (const sample of BROKEN_SAMPLES) {
      let caught: unknown = null
      try {
        await mermaid.parse(sample.code)
      } catch (err) {
        caught = err
      }
      expect(caught, `${sample.name} should fail mermaid.parse`).not.toBeNull()

      const doc = Text.of(sample.code.split('\n'))
      const diags = mermaidErrorToDiagnostics(caught, doc)
      expect(diags, sample.name).toHaveLength(1)
      const [d] = diags
      expect(d.severity).toBe('error')
      expect(d.from).toBeGreaterThanOrEqual(0)
      expect(d.to).toBeGreaterThan(d.from)
      expect(d.to).toBeLessThanOrEqual(doc.length)
      expect(d.message.length).toBeGreaterThan(0)
      if (sample.expectedSlice) {
        expect(doc.sliceString(d.from, d.to), sample.name).toBe(sample.expectedSlice)
      }
    }
  })

  it('handles synthetic error shapes cleanly (hash.line, YAMLException, UnknownDiagramError, semantic)', () => {
    const doc = Text.of(['---', 'title: ok', '---', 'flowchart LR', '  A --> B'])
    expect(mermaidErrorToDiagnostics(null, doc)).toEqual([])
    expect(mermaidErrorToDiagnostics(new Error('x'), Text.of(['']))).toEqual([])

    const hashLineDiag = mermaidErrorToDiagnostics(
      { hash: { line: 3 }, message: 'bad line 4' },
      doc
    )
    expect(hashLineDiag[0].from).toBe(doc.line(4).from)
    expect(hashLineDiag[0].to).toBe(doc.line(4).to)

    const yamlDiag = mermaidErrorToDiagnostics(
      { mark: { line: 0, column: 2 }, message: 'yaml' },
      doc
    )
    expect(yamlDiag[0].from).toBe(doc.line(2).from + 2)

    const unknownDiag = mermaidErrorToDiagnostics(
      { name: 'UnknownDiagramError', message: 'No diagram type detected' },
      Text.of(['', '---', 'badHeader', '  A --> B'])
    )
    expect(unknownDiag[0].from).toBe(5)
  })

  it('maps v13 UTF-16 offsets and warning ranges back to raw data', async () => {
    const raw = '{\n  "🍀": }\n'
    const source = `json\n${raw}`
    let error: unknown
    try {
      await prepareMermaid(source)
    } catch (caught) {
      error = caught
    }
    const [diagnostic] = mermaidErrorToDiagnostics(error, Text.of(source.split('\n')))
    expect(source.slice(diagnostic.from, diagnostic.to)).toBe('}')
    const rawDoc = Text.of(raw.split('\n'))
    const [warning] = mermaidWarningsToDiagnostics(
      [
        {
          message: 'duplicate key',
          range: { start: source.indexOf('"'), end: source.indexOf(':') }
        }
      ],
      rawDoc,
      5
    )
    expect(rawDoc.sliceString(warning.from, warning.to)).toBe('"🍀"')
    expect(warning.severity).toBe('warning')
  })

  it('recognizes data, architecture and new v13 diagram headers', () => {
    for (const kind of [
      'json',
      'json-beta',
      'yaml',
      'yaml-beta',
      'architecture',
      'treeview-beta'
    ]) {
      expect(detectDiagramKind(`${kind}\n`)).toBe(kind)
    }
  })

  it('detects diagram kind across frontmatter and directives', () => {
    expect(
      detectDiagramKind(
        '---\ntitle: Test\n---\n%% comment\n%%{init:{}}%%\nsequenceDiagram\nA->>B: hi'
      )
    ).toBe('sequenceDiagram')
    expect(detectDiagramKind('flowchart TD\n  A --> B')).toBe('flowchart')
    expect(detectDiagramKind('not a diagram')).toBe('unknown')
  })
})
