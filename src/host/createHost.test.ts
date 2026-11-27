// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createLayoutBlock, type LayoutSidecar } from '../core/layout/sidecar'
import { createHost } from './createHost'
import { LAYOUT_KEY } from './embeddedLayout'

function layout(): LayoutSidecar {
  const block = createLayoutBlock({ index: 0, hash: 'h' }, 'manual')
  block.nodes = { A: { x: 1, y: 2 } }
  return { version: 1, blocks: [block] }
}

beforeEach(() => {
  delete window.orca
  delete window.__studioDev
  window.__studioDevInitial = 'a\nb\nc\nd\ne\n'
  vi.useFakeTimers()
})

describe('dev host', () => {
  it('uses defaults per file kind', async () => {
    delete window.__studioDevInitial
    expect((await createHost('mermaid')).initial.text).toContain('flowchart')
    const md = await createHost('markdown')
    expect(md.initial.text.match(/```mermaid/g)).toHaveLength(2)
    expect(document.documentElement.classList.contains('light')).toBe(true)
  })

  it('writes the layout line after flush', async () => {
    const host = await createHost('mermaid')
    expect(host.kind).toBe('dev')
    host.change({ text: 'x\n', layout: layout() })
    expect(window.__studioDev!.getFileText()).toBe('a\nb\nc\nd\ne\n')
    await host.flush()
    expect(window.__studioDev!.getFileText()).toContain(`${LAYOUT_KEY}: {`)
    host.change({ text: 'y\n', layout: layout() })
    vi.advanceTimersByTime(250)
    expect(window.__studioDev!.getFileText()).toMatch(/y\n$/)
  })

  it('merges an outside write with the pending draft', async () => {
    const host = await createHost('mermaid')
    const seen: unknown[] = []
    host.onReplace((v, info) => seen.push([v.text, info.conflicted]))
    host.change({ text: 'a\nb\nc\nd\nE\n', layout: null })
    window.__studioDev!.replaceFromOutside('A\nb\nc\nd\ne\n')
    expect(seen).toEqual([['A\nb\nc\nd\nE\n', false]])
    expect(window.__studioDev!.getFileText()).toBe('A\nb\nc\nd\nE\n')

    host.change({ text: 'A\nMINE\nc\nd\nE\n', layout: null })
    window.__studioDev!.replaceFromOutside('A\nOUT\nc\nd\nE\n')
    expect(seen[1]).toEqual(['A\nOUT\nc\nd\nE\n', true])
  })

  it('applies an outside write without a draft and records saves', async () => {
    const host = await createHost('mermaid')
    const seen: string[] = []
    host.onReplace((v) => seen.push(v.text))
    window.__studioDev!.replaceFromOutside('new\n')
    expect(seen).toEqual(['new\n'])
    expect(
      await host.saveAs({ suggestedName: 'a.svg', mimeType: 'image/svg+xml', data: '<svg/>' })
    ).toBe('saved')
    expect(window.__studioDev!.saved).toHaveLength(1)
  })
})
