// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { buildModel, splitStatements, verifyOp } from '../flow'
import { applyPatches } from '../patch'
import { countCustomColourNodes, resetColors } from './resetColors'
import type { OpContext } from './types'

function makeCtx(text: string): OpContext {
  const statements = splitStatements(text)
  return { text, statements, model: buildModel(statements) }
}

async function run(before: string): Promise<string> {
  const res = resetColors(makeCtx(before))
  if (!res.ok) throw new Error(res.reason)
  const after = applyPatches(before, res.patches)
  const check = await verifyOp(before, after, res.expectation)
  expect(check.diffs).toEqual([])
  expect(check.ok).toBe(true)
  return after
}

describe('ops/resetColors', () => {
  it('removes colour-only style statements', async () => {
    const before = 'flowchart TD\n  A --> B\n  style A fill:#f9f,stroke:#333,color:#fff\n'
    expect(await run(before)).toBe('flowchart TD\n  A --> B\n')
  })

  it('removes colour-only classDef together with its usages', async () => {
    const before = [
      'flowchart TD',
      '  A:::hot --> B',
      '  C',
      '  class B,C hot',
      '  classDef hot fill:#f00,stroke:#900',
      ''
    ].join('\n')
    expect(await run(before)).toBe('flowchart TD\n  A --> B\n  C\n')
  })

  it('keeps non-colour keys and classDef usages when the classDef survives', async () => {
    const before = [
      'flowchart TD',
      '  A:::box --> B',
      '  style B fill:#eee,stroke-width:4px,stroke-dasharray:5 5',
      '  classDef box fill:#fff,stroke:#000,font-weight:bold',
      ''
    ].join('\n')
    expect(await run(before)).toBe(
      [
        'flowchart TD',
        '  A:::box --> B',
        '  style B stroke-width:4px,stroke-dasharray:5 5',
        '  classDef box font-weight:bold',
        ''
      ].join('\n')
    )
  })

  it('handles CRLF', async () => {
    const before =
      'flowchart TD\r\n  A --> B\r\n  style A fill:#f9f\r\n  style B stroke:#333,stroke-width:2px\r\n'
    expect(await run(before)).toBe('flowchart TD\r\n  A --> B\r\n  style B stroke-width:2px\r\n')
  })

  it('handles styles inside subgraphs and colour-only subgraph styles', async () => {
    const before = [
      'flowchart TD',
      '  subgraph S[Group]',
      '    A --> B',
      '    style A fill:#abc',
      '  end',
      '  style S fill:#eee,stroke:#999',
      ''
    ].join('\n')
    expect(await run(before)).toBe(
      ['flowchart TD', '  subgraph S[Group]', '    A --> B', '  end', ''].join('\n')
    )
  })

  it('leaves subgraph styles with other keys and linkStyle alone', async () => {
    const before = [
      'flowchart TD',
      '  subgraph S[Group]',
      '    A --> B',
      '  end',
      '  style S fill:#eee,stroke-width:3px',
      '  linkStyle 0 stroke:#f00',
      ''
    ].join('\n')
    expect(await run(before)).toBe(before)
  })

  it('is a no-op without custom colours, and counts affected nodes', () => {
    const plain = 'flowchart TD\n  A --> B\n'
    const res = resetColors(makeCtx(plain))
    expect(res.ok && res.patches).toEqual([])
    expect(countCustomColourNodes(makeCtx(plain))).toBe(0)
    const coloured = [
      'flowchart TD',
      '  A:::c --> B --> C',
      '  style B stroke:#333',
      '  style C stroke-width:2px',
      '  classDef c fill:#f00',
      ''
    ].join('\n')
    expect(countCustomColourNodes(makeCtx(coloured))).toBe(2)
  })
})
