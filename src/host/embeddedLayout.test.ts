import { describe, expect, it, vi } from 'vitest'
import * as fence from '../core/fence'
import { hashContent } from '../core/fence'
import { createLayoutBlock, serializeSidecar, type LayoutSidecar } from '../core/layout/sidecar'
import { joinEmbeddedLayout, splitEmbeddedLayout } from './embeddedLayout'
import { mergeDocValues } from './merge'

vi.mock('../core/fence', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../core/fence')>()
  return {
    ...actual,
    findBlocks: vi.fn(actual.findBlocks),
    hashContent: vi.fn(actual.hashContent)
  }
})

const FLOW = 'flowchart TD\n  A --> B\n'

function layoutFor(
  blocks: {
    index: number
    text: string
    pos: Record<string, { x: number; y: number; w?: number; h?: number }>
  }[],
  mode: 'manual' | 'auto' = 'manual'
): LayoutSidecar {
  return {
    version: 1,
    blocks: blocks.map((b) => {
      const block = createLayoutBlock({ index: b.index, hash: hashContent(b.text) }, mode)
      block.nodes = b.pos
      return block
    })
  }
}

describe.each(['json', 'yaml'] as const)('raw %s documents', (kind) => {
  it('preserves layout-like content and ignores layout on write', () => {
    const text =
      '---\r\nmermaid-studio-layout: {"version":1,"blocks":[]}\r\n---\r\n```mermaid\r\nflowchart TD\r\nA --> B\r\n%% studio-layout: v2;n=A:1,2\r\n```\r\n'
    const layout = layoutFor([{ index: 0, text: FLOW, pos: { A: { x: 1, y: 2 } } }])
    expect(splitEmbeddedLayout(text, kind)).toEqual({ text, layout: null })
    expect(joinEmbeddedLayout({ text, layout }, kind)).toBe(text)
  })
})

describe('.mmd', () => {
  it('passes through text without layout', () => {
    expect(splitEmbeddedLayout(FLOW, 'mermaid')).toEqual({ text: FLOW, layout: null })
    expect(joinEmbeddedLayout({ text: FLOW, layout: null }, 'mermaid')).toBe(FLOW)
    expect(joinEmbeddedLayout({ text: FLOW, layout: { version: 1, blocks: [] } }, 'mermaid')).toBe(
      FLOW
    )
  })

  it('writes one trailing comment, leaves frontmatter alone, and round-trips', () => {
    const text = `---\nconfig:\n  theme: dark\n---\n${FLOW}`
    const layout = layoutFor([
      { index: 0, text, pos: { A: { x: 10, y: 20 }, B: { x: 30, y: 40, w: 90, h: 50 } } }
    ])
    const file = joinEmbeddedLayout({ text, layout }, 'mermaid')
    expect(file).toBe(`${text}%% studio-layout: v2;n=A:10,20;B:30,40,90x50\n`)
    expect(file).not.toContain('mermaid-studio-layout')
    expect(splitEmbeddedLayout(file, 'mermaid')).toEqual({ text, layout })
    expect(joinEmbeddedLayout(splitEmbeddedLayout(file, 'mermaid'), 'mermaid')).toBe(file)
  })

  it('keeps user %% comments and a missing trailing newline', () => {
    const text = 'flowchart TD\n%% note\n  A --> B'
    const layout = layoutFor([{ index: 0, text, pos: { A: { x: 1, y: 2 } } }])
    const file = joinEmbeddedLayout({ text, layout }, 'mermaid')
    expect(file).toBe(`${text}\n%% studio-layout: v2;n=A:1,2`)
    expect(splitEmbeddedLayout(file, 'mermaid').text).toBe(text)
  })

  it('does not duplicate an existing comment when joining again', () => {
    const layout = layoutFor([{ index: 0, text: FLOW, pos: { A: { x: 1, y: 2 } } }])
    const once = joinEmbeddedLayout({ text: FLOW, layout }, 'mermaid')
    const twice = joinEmbeddedLayout({ text: once, layout }, 'mermaid')
    expect(twice.match(/studio-layout/g)).toHaveLength(1)
  })

  it('records auto mode with kept positions', () => {
    const layout = layoutFor([{ index: 0, text: FLOW, pos: { A: { x: 1, y: 2 } } }], 'auto')
    const file = joinEmbeddedLayout({ text: FLOW, layout }, 'mermaid')
    expect(file).toBe(`${FLOW}%% studio-layout: v2;m=auto;n=A:1,2\n`)
    expect(splitEmbeddedLayout(file, 'mermaid').layout?.blocks[0].mode).toBe('auto')
  })

  it('writes nothing for auto mode without positions and for non-flowcharts', () => {
    const empty = layoutFor([{ index: 0, text: FLOW, pos: {} }], 'auto')
    expect(joinEmbeddedLayout({ text: FLOW, layout: empty }, 'mermaid')).toBe(FLOW)
    const seq = 'sequenceDiagram\n  A->>B: hi\n'
    const l = layoutFor([{ index: 0, text: seq, pos: { A: { x: 1, y: 2 } } }])
    expect(joinEmbeddedLayout({ text: seq, layout: l }, 'mermaid')).toBe(seq)
  })

  it('keeps an undecodable comment in the text', () => {
    const file = `${FLOW}%% studio-layout: v9;whatever\n`
    expect(splitEmbeddedLayout(file, 'mermaid')).toEqual({ text: file, layout: null })
  })

  it('follows edited text by node overlap (renderer keys may be stale)', () => {
    const layout = layoutFor([
      { index: 0, text: FLOW, pos: { A: { x: 1, y: 2 }, B: { x: 3, y: 4 } } }
    ])
    const edited = 'flowchart TD\n  A --> B\n  B --> C\n'
    expect(joinEmbeddedLayout({ text: edited, layout }, 'mermaid')).toBe(
      `${edited}%% studio-layout: v2;n=A:1,2;B:3,4\n`
    )
  })
})

const D1 = 'flowchart LR\n  A --> B'
const D2 = 'flowchart TD\n  X --> Y'
const MD = (a = D1, b = D2): string =>
  `# Doc\n\n\`\`\`mermaid\n${a}\n\`\`\`\n\ntext\n\n\`\`\`mermaid\n${b}\n\`\`\`\n`

describe('.md', () => {
  const two = (): LayoutSidecar =>
    layoutFor([
      { index: 0, text: D1, pos: { A: { x: 1, y: 2 } } },
      { index: 1, text: D2, pos: { X: { x: 5, y: 6 } } }
    ])

  it('puts the comment inside each fence and round-trips', () => {
    const file = joinEmbeddedLayout({ text: MD(), layout: two() }, 'markdown')
    expect(file).toBe(
      MD(`${D1}\n%% studio-layout: v2;n=A:1,2`, `${D2}\n%% studio-layout: v2;n=X:5,6`)
    )
    expect(splitEmbeddedLayout(file, 'markdown')).toEqual({ text: MD(), layout: two() })
  })

  it('only the second block can carry a layout', () => {
    const layout = layoutFor([{ index: 1, text: D2, pos: { X: { x: 5, y: 6 } } }])
    const file = joinEmbeddedLayout({ text: MD(), layout }, 'markdown')
    expect(file).toBe(MD(D1, `${D2}\n%% studio-layout: v2;n=X:5,6`))
    expect(splitEmbeddedLayout(file, 'markdown').layout?.blocks.map((b) => b.key.index)).toEqual([
      1
    ])
  })

  it('preserves indented and blockquote fences', () => {
    const text = `> [!note]\n> \`\`\`mermaid\n> ${D1.replace('\n', '\n> ')}\n> \`\`\`\n\n- item\n  \`\`\`mermaid\n  ${D2.replace('\n', '\n  ')}\n  \`\`\`\n`
    const layout = layoutFor([
      { index: 0, text: D1, pos: { A: { x: 1, y: 2 } } },
      { index: 1, text: D2, pos: { X: { x: 5, y: 6 } } }
    ])
    const file = joinEmbeddedLayout({ text, layout }, 'markdown')
    expect(file).toContain('> %% studio-layout: v2;n=A:1,2\n> ```')
    expect(file).toContain('  %% studio-layout: v2;n=X:5,6\n  ```')
    expect(splitEmbeddedLayout(file, 'markdown')).toEqual({ text, layout })
  })

  it('preserves CRLF', () => {
    const text = MD().replace(/\n/g, '\r\n')
    const file = joinEmbeddedLayout({ text, layout: two() }, 'markdown')
    expect(file.replace(/\r\n/g, '')).not.toContain('\n')
    expect(splitEmbeddedLayout(file, 'markdown')).toEqual({ text, layout: two() })
  })

  it('handles a file that does not end with a newline and other fences', () => {
    const text = `\`\`\`js\n%% studio-layout: v2\n\`\`\`\n\n\`\`\`mermaid\n${D1}\n\`\`\``
    const layout = layoutFor([{ index: 0, text: D1, pos: { A: { x: 1, y: 2 } } }])
    const file = joinEmbeddedLayout({ text, layout }, 'markdown')
    expect(file.endsWith(`${D1}\n%% studio-layout: v2;n=A:1,2\n\`\`\``)).toBe(true)
    expect(splitEmbeddedLayout(file, 'markdown')).toEqual({ text, layout })
  })

  it('skips non-flowchart blocks without reading b.hash and uses b.hash for flowcharts', () => {
    const seq = 'sequenceDiagram\n  A->>B: hi'
    const mind = 'mindmap\n  root((Root))\n    Leaf'
    const mixed = (flow1 = D1, flow2 = D2): string =>
      [
        '# Mixed Doc',
        `\`\`\`mermaid\n${seq}\n\`\`\``,
        `\`\`\`mermaid\n${flow1}\n\`\`\``,
        `\`\`\`mermaid\n${mind}\n\`\`\``,
        `\`\`\`mermaid\n${flow2}\n\`\`\``
      ].join('\n\n') + '\n'

    const layout = layoutFor([
      { index: 1, text: D1, pos: { A: { x: 1, y: 2 } } },
      { index: 3, text: D2, pos: { X: { x: 5, y: 6 } } }
    ])

    const hashReads = [0, 0, 0, 0]
    const realFindBlocks = vi.mocked(fence.findBlocks).getMockImplementation()!
    vi.mocked(fence.findBlocks).mockImplementationOnce((md) =>
      realFindBlocks(md).map((block) => {
        const { hash, ...rest } = block
        const tracked: fence.Block = { ...rest, hash }
        Object.defineProperty(tracked, 'hash', {
          enumerable: true,
          get() {
            hashReads[block.index] += 1
            return hash
          }
        })
        return tracked
      })
    )
    vi.mocked(fence.hashContent).mockClear()

    const file = joinEmbeddedLayout({ text: mixed(), layout }, 'markdown')

    expect(hashReads).toEqual([0, 1, 0, 1])
    expect(vi.mocked(fence.hashContent)).not.toHaveBeenCalled()
    expect(file).toBe(
      mixed(`${D1}\n%% studio-layout: v2;n=A:1,2`, `${D2}\n%% studio-layout: v2;n=X:5,6`)
    )

    const split = splitEmbeddedLayout(file, 'markdown')
    expect(split).toEqual({ text: mixed(), layout })
    expect(split.layout?.blocks.map((b) => b.key.index)).toEqual([1, 3])
  })

  it('keeps %% studio-layout only on Block 1 when Block 0 has overlapping or identical nodes without layout', () => {
    const overlap0 = 'flowchart TD\n  Start --> Maker --> Checker --> Post --> Done'
    const overlap1 = 'flowchart TD\n  Start --> Maker --> Checker --> Post --> Done2'
    const overlapLayout = layoutFor([
      { index: 1, text: overlap1, pos: { Start: { x: 10, y: 20 }, Maker: { x: 30, y: 40 } } }
    ])
    const overlapFile = joinEmbeddedLayout(
      { text: MD(overlap0, overlap1), layout: overlapLayout },
      'markdown'
    )
    expect(overlapFile).toBe(
      MD(overlap0, `${overlap1}\n%% studio-layout: v2;n=Maker:30,40;Start:10,20`)
    )

    const identicalLayout = layoutFor([
      { index: 1, text: overlap0, pos: { Start: { x: 15, y: 25 } } }
    ])
    const identicalFile = joinEmbeddedLayout(
      { text: MD(overlap0, overlap0), layout: identicalLayout },
      'markdown'
    )
    expect(identicalFile).toBe(MD(overlap0, `${overlap0}\n%% studio-layout: v2;n=Start:15,25`))
    expect(
      splitEmbeddedLayout(identicalFile, 'markdown').layout?.blocks.map((b) => b.key.index)
    ).toEqual([1])
  })
})

describe('migration from frontmatter', () => {
  const old = (sidecar: LayoutSidecar): string =>
    `mermaid-studio-layout: ${JSON.stringify(JSON.parse(serializeSidecar(sidecar)))}`

  it('.mmd: reads the old line, hides it, and the next write emits only the comment', () => {
    const layout = layoutFor([{ index: 0, text: FLOW, pos: { A: { x: 1, y: 2 } } }])
    const file = `---\n${old(layout)}\n---\n${FLOW}`
    const v = splitEmbeddedLayout(file, 'mermaid')
    expect(v.text).toBe(FLOW)
    expect(v.layout).toEqual(layout)
    expect(joinEmbeddedLayout(v, 'mermaid')).toBe(`${FLOW}%% studio-layout: v2;n=A:1,2\n`)
  })

  it('.mmd: keeps other frontmatter keys', () => {
    const layout = layoutFor([{ index: 0, text: FLOW, pos: { A: { x: 1, y: 2 } } }])
    const file = `---\nconfig:\n  theme: dark\n${old(layout)}\n---\n${FLOW}`
    const v = splitEmbeddedLayout(file, 'mermaid')
    expect(v.text).toBe(`---\nconfig:\n  theme: dark\n---\n${FLOW}`)
    expect(joinEmbeddedLayout(v, 'mermaid')).toBe(`${v.text}%% studio-layout: v2;n=A:1,2\n`)
  })

  it('.md: migrates every block, even with stale hashes, and drops empty frontmatter', () => {
    const legacy = layoutFor([
      { index: 0, text: D1, pos: { A: { x: 1, y: 2 }, B: { x: 3, y: 4 } } },
      { index: 1, text: 'stale', pos: { X: { x: 5, y: 6 }, Y: { x: 7, y: 8, w: 40, h: 30 } } }
    ])
    const file = `---\n${old(legacy)}\n---\n${MD()}`
    const v = splitEmbeddedLayout(file, 'markdown')
    expect(v.text).toBe(MD())
    expect(joinEmbeddedLayout(v, 'markdown')).toBe(
      MD(
        `${D1}\n%% studio-layout: v2;n=A:1,2;B:3,4`,
        `${D2}\n%% studio-layout: v2;n=X:5,6;Y:7,8,40x30`
      )
    )
  })

  it('a comment wins over a stale legacy block for the same diagram', () => {
    const legacy = layoutFor([{ index: 0, text: FLOW, pos: { A: { x: 9, y: 9 } } }])
    const file = `---\n${old(legacy)}\n---\n${FLOW}%% studio-layout: v2;n=A:1,2\n`
    const v = splitEmbeddedLayout(file, 'mermaid')
    expect(v.layout?.blocks).toHaveLength(1)
    expect(v.layout?.blocks[0].nodes).toEqual({ A: { x: 1, y: 2 } })
  })
})

describe('merge with outside edits', () => {
  it('merges stripped text; local drag keeps its layout', () => {
    const L = (x: number): LayoutSidecar =>
      layoutFor([{ index: 0, text: 'x', pos: { A: { x, y: 0 } } }])
    const baseFile = joinEmbeddedLayout({ text: 'a\nb\nc\nd\ne\n', layout: L(1) }, 'mermaid')
    const base = splitEmbeddedLayout(baseFile, 'mermaid')
    const outside = splitEmbeddedLayout(
      joinEmbeddedLayout({ text: 'A\nb\nc\nd\ne\n', layout: L(2) }, 'mermaid'),
      'mermaid'
    )
    const mine = { text: 'a\nb\nc\nd\nE\n', layout: base.layout }
    const r = mergeDocValues(base, outside, mine)
    expect(r.value.text).toBe('A\nb\nc\nd\nE\n')
    expect(r.conflicted).toBe(false)
    expect(r.value.layout).toEqual(outside.layout)
    const dragged = mergeDocValues(base, outside, { ...mine, layout: L(7) })
    expect(dragged.value.layout).toEqual(L(7))
  })
})
