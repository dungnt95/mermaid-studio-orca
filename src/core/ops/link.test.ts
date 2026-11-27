// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { buildModel, splitStatements, verifyOp } from '../flow'
import { applyPatches } from '../patch'
import { getNodeLink, removeNodeLink, setNodeLink, validateLinkUrl } from './link'
import type { OpContext, OpResult } from './types'

function makeCtx(text: string): OpContext {
  const statements = splitStatements(text)
  return { text, statements, model: buildModel(statements) }
}

async function run(before: string, op: (ctx: OpContext) => OpResult): Promise<string> {
  const res = op(makeCtx(before))
  if (!res.ok) throw new Error(`op failed: ${res.reason}`)
  const after = applyPatches(before, res.patches)
  const verified = await verifyOp(before, after, res.expectation)
  expect(verified.diffs).toEqual([])
  expect(verified.ok).toBe(true)
  return after
}

describe('validateLinkUrl', () => {
  it('accepts http(s) and mailto, rejects the rest', () => {
    expect(validateLinkUrl(' https://example.com/a?b=1 ')).toEqual({
      ok: true,
      url: 'https://example.com/a?b=1'
    })
    expect(validateLinkUrl('mailto:a@b.co').ok).toBe(true)
    expect(validateLinkUrl('javascript:alert(1)').ok).toBe(false)
    expect(validateLinkUrl('example.com').ok).toBe(false)
    expect(validateLinkUrl('https://a b.com').ok).toBe(false)
    expect(validateLinkUrl('https://a.com/"x').ok).toBe(false)
    expect(validateLinkUrl('').ok).toBe(false)
  })
})

describe('ops/link.ts', () => {
  const base = ['flowchart LR', '  A[Alpha] --> B[Beta]', '  style B fill:#f00', '  C'].join('\n')

  it('adds a click statement after the last related statement, losslessly', async () => {
    const after = await run(base, (ctx) =>
      setNodeLink(ctx, { id: 'A', url: 'https://example.com', target: '_blank' })
    )
    expect(after).toBe(
      [
        'flowchart LR',
        '  A[Alpha] --> B[Beta]',
        '  click A href "https://example.com" _blank',
        '  style B fill:#f00',
        '  C'
      ].join('\n')
    )
  })

  it('writes a tooltip and omits the target when none is given', async () => {
    const after = await run(base, (ctx) =>
      setNodeLink(ctx, { id: 'C', url: 'mailto:me@x.io', tooltip: 'Mail "me"' })
    )
    expect(after.endsWith('  C\n  click C href "mailto:me@x.io" "Mail \'me\'"')).toBe(true)
  })

  it('updates an existing href statement in place', async () => {
    const before = [
      'flowchart TD',
      '  A --> B',
      '  click A href "https://old.dev" "old tip" _self',
      '  B --> C'
    ].join('\n')
    expect(getNodeLink(makeCtx(before), 'A')).toEqual({
      url: 'https://old.dev',
      tooltip: 'old tip',
      target: '_self'
    })
    const after = await run(before, (ctx) =>
      setNodeLink(ctx, { id: 'A', url: 'https://new.dev', target: '_blank' })
    )
    expect(after).toBe(
      ['flowchart TD', '  A --> B', '  click A href "https://new.dev" _blank', '  B --> C'].join(
        '\n'
      )
    )
  })

  it('keeps the short form (no href keyword) when updating', async () => {
    const before = 'flowchart TD\n  A --> B\n  click A "https://old.dev"\n'
    const after = await run(before, (ctx) =>
      setNodeLink(ctx, { id: 'A', url: 'https://new.dev', tooltip: 'tip' })
    )
    expect(after).toBe('flowchart TD\n  A --> B\n  click A "https://new.dev" "tip"\n')
  })

  it('removes the link (and the implicit clickable class) losslessly', async () => {
    const before = [
      'flowchart TD',
      '  A --> B',
      '  click A href "https://x.dev" "tip" _blank',
      '  B --> C'
    ].join('\n')
    const after = await run(before, (ctx) => removeNodeLink(ctx, { id: 'A' }))
    expect(after).toBe(['flowchart TD', '  A --> B', '  B --> C'].join('\n'))
  })

  it('removes duplicate link statements of one node', async () => {
    const before = [
      'flowchart TD',
      '  A --> B',
      '  click A "https://one.dev" "t1"',
      '  click A href "https://two.dev"'
    ].join('\n')
    const after = await run(before, (ctx) => removeNodeLink(ctx, { id: 'A' }))
    expect(after).toBe('flowchart TD\n  A --> B\n')
  })

  it('collapses duplicates when updating so no stale tooltip survives', async () => {
    const before = [
      'flowchart TD',
      '  A --> B',
      '  click A "https://one.dev" "t1"',
      '  click A href "https://two.dev"'
    ].join('\n')
    const after = await run(before, (ctx) =>
      setNodeLink(ctx, { id: 'A', url: 'https://three.dev' })
    )
    expect(after).toBe('flowchart TD\n  A --> B\n  click A href "https://three.dev"')
  })

  it('refuses callback click statements and never touches them', () => {
    const before = ['flowchart TD', '  A --> B', '  click A call doIt("x")', '  click B cb'].join(
      '\n'
    )
    const ctx = makeCtx(before)
    for (const id of ['A', 'B']) {
      const set = setNodeLink(ctx, { id, url: 'https://x.dev' })
      expect(set.ok).toBe(false)
      if (!set.ok) expect(set.reason).toMatch(/callback/)
      const rem = removeNodeLink(ctx, { id })
      expect(rem.ok).toBe(false)
    }
  })

  it('refuses links shared by several nodes in one statement', () => {
    const ctx = makeCtx('flowchart TD\n  A --> B\n  click A,B href "https://x.dev"')
    const res = setNodeLink(ctx, { id: 'A', url: 'https://y.dev' })
    expect(res.ok).toBe(false)
  })

  it('rejects invalid urls, missing nodes and removal without a link', () => {
    const ctx = makeCtx(base)
    expect(setNodeLink(ctx, { id: 'A', url: 'ftp://x' }).ok).toBe(false)
    expect(setNodeLink(ctx, { id: 'Z', url: 'https://x.dev' }).ok).toBe(false)
    expect(removeNodeLink(ctx, { id: 'A' }).ok).toBe(false)
  })

  it('handles CRLF and subgraph indentation', async () => {
    const before = 'flowchart TD\r\n  subgraph S\r\n    A --> B\r\n  end\r\n'
    const after = await run(before, (ctx) => setNodeLink(ctx, { id: 'B', url: 'https://x.dev' }))
    expect(after).toBe(
      'flowchart TD\r\n  subgraph S\r\n    A --> B\r\n    click B href "https://x.dev"\r\n  end\r\n'
    )
  })
})
