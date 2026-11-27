// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { buildModel, splitStatements } from '../flow'
import { applyPatches } from '../patch'
import {
  buildDeleteStatementPatch,
  buildInsertAfterPatch,
  buildInsertBeforePatch,
  connectorToStandaloneOp,
  detectIndent,
  detectLineEnding,
  findEdgeInsertionPoint,
  formatEdgeLabel,
  formatNodeLabel,
  getEdgeKindSpec,
  isReservedKeyword,
  isValidNodeId,
  needsQuoting,
  nextNodeId,
  reindexLinkStyles,
  splitChainAt
} from './shared'
import type { OpContext } from './types'

function makeCtx(text: string): OpContext {
  const statements = splitStatements(text)
  const model = buildModel(statements)
  return { text, statements, model }
}

describe('ops/shared.ts', () => {
  it('generates N1.. node IDs avoiding existing nodes, subgraphs, edge IDs, and reserved keywords', () => {
    const ctx = makeCtx(
      ['flowchart LR', '  subgraph N2', '    N1[First]', '  end', '  N1 e1@--> N3'].join('\n')
    )
    expect(nextNodeId(ctx)).toBe('N4')
    expect(isReservedKeyword('end')).toBe(true)
    expect(isReservedKeyword('END')).toBe(true)
    expect(isReservedKeyword('classDef')).toBe(true)
    expect(isReservedKeyword('linkStyle')).toBe(true)
    expect(isReservedKeyword('N1')).toBe(false)
    expect(isValidNodeId('end')).toBe(false)
    expect(isValidNodeId('N1')).toBe(true)
  })

  it('detects CRLF vs LF and copies indentation from neighboring statements', () => {
    const crlf = makeCtx('flowchart LR\r\n    A --> B\r\n    B --> C\r\n')
    expect(detectLineEnding(crlf.text)).toBe('\r\n')
    expect(detectIndent(crlf, 1)).toBe('    ')
    expect(detectIndent(crlf, 0)).toBe('    ')

    const tabIndent = makeCtx('flowchart TD\n\tA --> B\n')
    expect(detectLineEnding(tabIndent.text)).toBe('\n')
    expect(detectIndent(tabIndent, 1)).toBe('\t')
  })

  it('quotes labels only when needed and escapes double quotes safely', () => {
    expect(needsQuoting('Alpha 1_.,-')).toBe(false)
    expect(needsQuoting('Tiếng Việt 123')).toBe(false)
    expect(needsQuoting('A (1)')).toBe(true)
    expect(needsQuoting('A|B')).toBe(true)
    expect(needsQuoting(' leading')).toBe(true)
    expect(needsQuoting('')).toBe(true)

    expect(formatNodeLabel('Simple Label')).toBe('Simple Label')
    expect(formatNodeLabel('50% (est)')).toBe('"50% (est)"')
    expect(formatNodeLabel('say "hi"')).toBe('"say &quot;hi&quot;"')
    expect(formatEdgeLabel('a--x', 'inline')).toBe('"a--x"')
    expect(formatEdgeLabel('yes', 'pipe')).toBe('yes')
    expect(formatEdgeLabel('a|b', 'pipe')).toBe('"a|b"')
  })

  it('inserts and deletes statements cleanly across EOF, CRLF, and semicolon separators', () => {
    const noEol = makeCtx('flowchart LR\n  A --> B')
    expect(applyPatches(noEol.text, [buildInsertAfterPatch(noEol, 1, 'B --> C')])).toBe(
      'flowchart LR\n  A --> B\n  B --> C'
    )

    const withClassDef = makeCtx('flowchart LR\n  A --> B\n  classDef hot fill:#f00\n')
    expect(
      applyPatches(withClassDef.text, [buildInsertBeforePatch(withClassDef, 2, 'B --> C')])
    ).toBe('flowchart LR\n  A --> B\n  B --> C\n  classDef hot fill:#f00\n')

    const semi = makeCtx('flowchart LR\n  A[1]; B[2]\n  C\n')
    expect(applyPatches(semi.text, [buildDeleteStatementPatch(semi, 1)])).toBe(
      'flowchart LR\n  B[2]\n  C\n'
    )
    expect(applyPatches(semi.text, [buildDeleteStatementPatch(semi, 2)])).toBe(
      'flowchart LR\n  A[1]; \n  C\n'
    )
  })

  it('finds edge insertion point at end of edge region outside unrelated subgraphs', () => {
    const sgCtx = makeCtx(
      [
        'flowchart LR',
        '  subgraph S1',
        '    A --> B',
        '  end',
        '  C',
        '  classDef hot fill:#f00'
      ].join('\n')
    )
    const insidePt = findEdgeInsertionPoint(sgCtx, 'A', 'B')
    expect(insidePt.stmtIndex).toBe(2)
    expect(insidePt.indent).toBe('    ')

    const crossPt = findEdgeInsertionPoint(sgCtx, 'A', 'C')
    expect(crossPt.stmtIndex).toBe(3) // after `end`
    expect(crossPt.indent).toBe('  ')
  })

  it('reindexes linkStyle statements and drops removed indices without touching default', () => {
    const ctx = makeCtx(
      [
        'flowchart LR',
        '  A --> B',
        '  B --> C',
        '  C --> D',
        '  D --> E',
        '  linkStyle default stroke:#999',
        '  linkStyle 1,3 stroke:#f00',
        '  linkStyle 2 stroke:#00f'
      ].join('\n')
    )
    // Remove edge 2 only
    const map1 = new Map<number, number | null>([
      [0, 0],
      [1, 1],
      [2, null],
      [3, 2]
    ])
    const res1 = reindexLinkStyles(ctx, map1)
    expect(applyPatches(ctx.text, res1.patches)).toBe(
      [
        'flowchart LR',
        '  A --> B',
        '  B --> C',
        '  C --> D',
        '  D --> E',
        '  linkStyle default stroke:#999',
        '  linkStyle 1,2 stroke:#f00',
        ''
      ].join('\n')
    )
  })

  it('splits edgeChain statements at a segment or & pair while keeping decorated nodes', () => {
    const ctx = makeCtx('flowchart LR\n  A[Alpha] & B -->|lbl| C[Cat] & D --> E\n')
    const stmt = ctx.statements[1]
    if (stmt.kind !== 'edgeChain') throw new Error('expected edgeChain')

    const lines = splitChainAt(ctx, stmt, 1, 0, { fromIndex: 0, toIndex: 0 })
    expect(lines).toEqual(['A[Alpha] -->|lbl| D', 'B -->|lbl| C[Cat] & D', 'C & D --> E'])
  })

  it('maps all EdgeKinds and reconstructs standalone ops', () => {
    expect(getEdgeKindSpec('dotted-arrow').op).toBe('-.->')
    expect(getEdgeKindSpec('bidirectional').op).toBe('<-->')
    expect(getEdgeKindSpec('invisible').inlineStart).toBeNull()

    const ctx = makeCtx('flowchart LR\n  A -- hi --> B\n')
    const edge = ctx.model.edges[0]
    expect(connectorToStandaloneOp(edge.connector)).toBe('-->')
  })
})
