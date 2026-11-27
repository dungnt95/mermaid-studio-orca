import { describe, expect, it } from 'vitest'
import { splitStatements } from './splitter'

function sliceRange(text: string, range: { start: number; end: number } | undefined): string {
  if (!range) throw new Error('Expected range to be defined')
  return text.slice(range.start, range.end)
}

describe('splitter.ts', () => {
  it('handles empty, whitespace-only, and CRLF inputs with 100% no-op invariant', () => {
    expect(splitStatements('')).toEqual([])

    const blankOnly = '   \r\n  ;\t\n  '
    const blankStmts = splitStatements(blankOnly)
    expect(blankStmts.every((s) => s.kind === 'blank')).toBe(true)
    expect(blankStmts.map((s) => s.text).join('')).toBe(blankOnly)

    const crlf = 'flowchart LR\r\n  A[Alpha] --> B(Beta)\r\n\r\n  %% note\r\n'
    const stmts = splitStatements(crlf)
    expect(stmts.map((s) => s.kind)).toEqual(['header', 'edgeChain', 'blank', 'comment'])
    expect(stmts.map((s) => s.text).join('')).toBe(crlf)
    if (stmts[0].kind === 'header') {
      expect(stmts[0].direction).toBe('LR')
    }
    expect(stmts[1].kind).toBe('edgeChain')
  })

  it('splits semicolon-separated statements while ignoring semicolons inside quotes/brackets', () => {
    const src = 'flowchart TD;A["a;b"]-->B[c;d];B-->C;;;'
    const stmts = splitStatements(src)
    expect(stmts.map((s) => s.text).join('')).toBe(src)
    expect(stmts.map((s) => s.kind)).toEqual(['header', 'edgeChain', 'edgeChain'])
    if (stmts[1].kind === 'edgeChain') {
      expect(stmts[1].segments[0].fromGroup[0].label).toBe('a;b')
      expect(stmts[1].segments[0].toGroup[0].label).toBe('c;d')
    }
  })

  it('exposes exact ranges on chained edges A-->B-->C and pipe labels -->|t|', () => {
    const src = 'flowchart LR\n  A[Start] -->|go| B((Mid)) -.->|"step 2"| C{End}\n'
    const stmts = splitStatements(src)
    const chain = stmts[1]
    expect(chain.kind).toBe('edgeChain')
    if (chain.kind !== 'edgeChain') return

    expect(chain.segments).toHaveLength(2)

    const s0 = chain.segments[0]
    expect(sliceRange(src, s0.fromRange)).toBe('A[Start]')
    expect(sliceRange(src, s0.connector.range)).toBe('-->')
    expect(s0.connector.kind).toBe('arrow')
    expect(s0.label).toBe('go')
    expect(sliceRange(src, s0.labelRange)).toBe('go')
    expect(sliceRange(src, s0.labelTokenRange)).toBe('|go|')
    expect(sliceRange(src, s0.toRange)).toBe('B((Mid))')

    const s1 = chain.segments[1]
    expect(sliceRange(src, s1.fromRange)).toBe('B((Mid))')
    expect(sliceRange(src, s1.connector.range)).toBe('-.->')
    expect(s1.connector.kind).toBe('dotted_arrow')
    expect(s1.label).toBe('step 2')
    expect(sliceRange(src, s1.labelRange)).toBe('step 2')
    expect(sliceRange(src, s1.labelTokenRange)).toBe('|"step 2"|')
    expect(sliceRange(src, s1.toRange)).toBe('C{End}')
  })

  it('exposes & groups and inline edge labels -- text -->', () => {
    const src = 'flowchart TB\n  A[One] & B[Two] -- "both" --> C & D\n'
    const stmts = splitStatements(src)
    const chain = stmts[1]
    expect(chain.kind).toBe('edgeChain')
    if (chain.kind !== 'edgeChain') return

    expect(chain.segments).toHaveLength(1)
    const seg = chain.segments[0]
    expect(seg.fromGroup.map((n) => n.id)).toEqual(['A', 'B'])
    expect(seg.toGroup.map((n) => n.id)).toEqual(['C', 'D'])
    expect(sliceRange(src, seg.fromRange)).toBe('A[One] & B[Two]')
    expect(sliceRange(src, seg.toRange)).toBe('C & D')
    expect(seg.fromAmpersands.map((r) => sliceRange(src, r))).toEqual(['&'])
    expect(seg.toAmpersands.map((r) => sliceRange(src, r))).toEqual(['&'])
    expect(sliceRange(src, seg.connector.range)).toBe('-- "both" -->')
    expect(sliceRange(src, seg.connector.startOpRange)).toBe('--')
    expect(sliceRange(src, seg.connector.endOpRange)).toBe('-->')
    expect(seg.label).toBe('both')
    expect(sliceRange(src, seg.labelRange)).toBe('both')
  })

  it('exposes node token id, shape bracket, label, :::cls, and multi-line @{...} ranges', () => {
    const src = [
      'flowchart LR',
      '  N1["Alpha"]:::primary',
      '  N2@{',
      '    shape: rect',
      '    label: "Beta"',
      '  }',
      '  N3[Gamma]:::secondary@{ shape: rounded } --> N4@{shape:circle}'
    ].join('\n')

    const stmts = splitStatements(src)
    expect(stmts.map((s) => s.text).join('')).toBe(src)

    const s1 = stmts[1]
    expect(s1.kind).toBe('nodeDecl')
    if (s1.kind === 'nodeDecl') {
      const tok = s1.node
      expect(sliceRange(src, tok.idRange)).toBe('N1')
      expect(sliceRange(src, tok.shapeRange)).toBe('["Alpha"]')
      expect(sliceRange(src, tok.openBracketRange)).toBe('[')
      expect(sliceRange(src, tok.closeBracketRange)).toBe(']')
      expect(tok.label).toBe('Alpha')
      expect(sliceRange(src, tok.labelRange)).toBe('Alpha')
      expect(tok.className).toBe('primary')
      expect(sliceRange(src, tok.classRange)).toBe(':::primary')
      expect(sliceRange(src, tok.classNameRange)).toBe('primary')
    }

    const s2 = stmts[2]
    expect(s2.kind).toBe('nodeDecl')
    if (s2.kind === 'nodeDecl') {
      const tok = s2.node
      expect(tok.id).toBe('N2')
      expect(tok.shape).toBe('rect')
      expect(tok.label).toBe('Beta')
      expect(sliceRange(src, tok.metadataRange)).toBe('@{\n    shape: rect\n    label: "Beta"\n  }')
      expect(sliceRange(src, tok.metadata?.shapeRange)).toBe('rect')
      expect(sliceRange(src, tok.metadata?.labelRange)).toBe('Beta')
    }

    const s3 = stmts[3]
    expect(s3.kind).toBe('edgeChain')
    if (s3.kind === 'edgeChain') {
      const n3 = s3.segments[0].fromGroup[0]
      expect(n3.className).toBe('secondary')
      expect(sliceRange(src, n3.classRange)).toBe(':::secondary')
      expect(n3.shape).toBe('rounded')
      expect(sliceRange(src, n3.metadataRange)).toBe('@{ shape: rounded }')

      // YAML without space after colon (`shape:circle`) is not a mapping entry
      const n4 = s3.segments[0].toGroup[0]
      expect(n4.shape).toBeUndefined()
    }
  })

  it('distinguishes subgraphEnd from end-like node IDs', () => {
    const src = [
      'flowchart LR',
      '  subgraph S1 [My Subgraph]',
      '    end1[First] --> End[Second]',
      '    end[Third]',
      '  end',
      '  end --> finish'
    ].join('\n')

    const stmts = splitStatements(src)
    expect(stmts.map((s) => s.kind)).toEqual([
      'header',
      'subgraphStart',
      'edgeChain',
      'nodeDecl',
      'subgraphEnd',
      'edgeChain'
    ])
    if (stmts[1].kind === 'subgraphStart') {
      expect(stmts[1].id).toBe('S1')
      expect(stmts[1].title).toBe('My Subgraph')
      expect(sliceRange(src, stmts[1].idRange)).toBe('S1')
      expect(sliceRange(src, stmts[1].titleRange)).toBe('My Subgraph')
    }
    if (stmts[3].kind === 'nodeDecl') {
      expect(stmts[3].node.id).toBe('end')
      expect(stmts[3].node.label).toBe('Third')
    }
    if (stmts[5].kind === 'edgeChain') {
      expect(stmts[5].segments[0].fromGroup[0].id).toBe('end')
      expect(stmts[5].segments[0].toGroup[0].id).toBe('finish')
    }
  })

  it('classifies frontmatter, directive, comment, classDef, class, style, linkStyle, click, direction, opaque', () => {
    const src = [
      '---',
      'title: Demo',
      '---',
      '%%{init: {"theme": "base"}}%%',
      '%% a comment',
      'flowchart TD',
      '  accTitle: Sample Title',
      '  accDescr {',
      '    Multi line',
      '  }',
      '  subgraph sub1',
      '    direction LR',
      '    A --> B --> C',
      '  end',
      '  classDef hot fill:#f00,stroke:#000',
      '  class A,B hot',
      '  style C fill:#0f0',
      '  linkStyle default interpolate basis stroke:#999',
      '  linkStyle 0,1 stroke:#00f,stroke-width:2px',
      '  click A "https://example.com"'
    ].join('\n')

    const stmts = splitStatements(src)
    expect(stmts.map((s) => s.text).join('')).toBe(src)
    expect(stmts.map((s) => s.kind)).toEqual([
      'frontmatter',
      'directive',
      'comment',
      'header',
      'opaque',
      'opaque',
      'subgraphStart',
      'direction',
      'edgeChain',
      'subgraphEnd',
      'classDef',
      'class',
      'style',
      'linkStyle',
      'linkStyle',
      'click'
    ])

    const lsDefault = stmts[13]
    expect(lsDefault.kind).toBe('linkStyle')
    if (lsDefault.kind === 'linkStyle') {
      expect(lsDefault.isDefault).toBe(true)
      expect(lsDefault.interpolate).toBe('basis')
      expect(lsDefault.styles).toBe('stroke:#999')
    }

    const lsList = stmts[14]
    expect(lsList.kind).toBe('linkStyle')
    if (lsList.kind === 'linkStyle') {
      expect(lsList.isDefault).toBe(false)
      expect(lsList.indices).toEqual([0, 1])
      expect(lsList.styles).toBe('stroke:#00f,stroke-width:2px')
    }
  })

  it('handles escaped double quotes inside @{ label: "..." } YAML metadata', () => {
    const src = 'flowchart LR\n  A@{ shape: rect, label: "say \\"hi\\" {ok}" }\n'
    const stmts = splitStatements(src)
    expect(stmts).toHaveLength(2)
    const s1 = stmts[1]
    expect(s1.kind).toBe('nodeDecl')
    if (s1.kind === 'nodeDecl') {
      expect(s1.node.label).toBe('say "hi" {ok}')
      expect(sliceRange(src, s1.node.metadata?.labelRange)).toBe('say \\"hi\\" {ok}')
    }
  })
})
