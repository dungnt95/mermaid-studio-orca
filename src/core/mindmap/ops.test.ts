// @vitest-environment jsdom
import mermaid from 'mermaid'
import { beforeAll, describe, expect, it } from 'vitest'
import { applyPatches } from '../patch'
import { extractMindmapTree } from './gate'
import { MINDMAP_SHAPES, parseMindmap, type MindmapShape } from './model'
import {
  addChild,
  addRoot,
  addSibling,
  deleteNode,
  moveNode,
  moveSibling,
  setShape,
  setText
} from './ops'
import type { MindmapModel } from './model'
import type { MindmapOpResult } from './ops'
import { runMindmapOp } from './run'

beforeAll(() => mermaid.initialize({ startOnLoad: false }))

type Op = (m: MindmapModel) => MindmapOpResult

async function apply(src: string, op: Op): Promise<string> {
  const out = await runMindmapOp(src, op)
  if (!out.ok) throw new Error(`op rejected: ${out.error}`)
  return out.nextText
}

async function selectedText(src: string, op: Op): Promise<string> {
  const out = await runMindmapOp(src, op)
  if (!out.ok) throw new Error(out.error)
  const parsed = parseMindmap(out.nextText)
  if (!parsed.ok || out.select === undefined) throw new Error('no selection')
  return parsed.model.nodes[out.select].text
}

const BASE = ['mindmap', '  root', '    a', '      a1', '      a2', '    b', '    c', ''].join('\n')

describe('setText', () => {
  it('edits default, shaped, quoted and markdown text in place', async () => {
    expect(await apply(BASE, (m) => setText(m, { index: 1, text: 'Alpha' }))).toBe(
      BASE.replace('    a\n', '    Alpha\n')
    )
    const shaped = 'mindmap\n  root((R))\n    A[One]\n'
    expect(await apply(shaped, (m) => setText(m, { index: 1, text: 'Two' }))).toBe(
      'mindmap\n  root((R))\n    A[Two]\n'
    )
    const md = 'mindmap\n  root\n    a["`**x**`"]\n'
    expect(await apply(md, (m) => setText(m, { index: 1, text: '*y*\nz' }))).toBe(
      'mindmap\n  root\n    a["`*y*\nz`"]\n'
    )
  })

  it('keeps icon, class, id and comments', async () => {
    const src = 'mindmap\n  %% c\n  root\n    A[One]\n    ::icon(fa fa-x)\n    :::big\n'
    expect(await apply(src, (m) => setText(m, { index: 1, text: 'Two' }))).toBe(
      src.replace('One', 'Two')
    )
  })

  it('quotes text that needs it and rejects what cannot be written', async () => {
    const src = 'mindmap\n  root\n    A[One]\n    B\n'
    expect(await apply(src, (m) => setText(m, { index: 1, text: 'f(x) = 1' }))).toBe(
      'mindmap\n  root\n    A["f(x) = 1"]\n    B\n'
    )
    expect(setText(parse(src), { index: 2, text: 'f(x)' }).ok).toBe(false)
    expect(setText(parse(src), { index: 2, text: '   ' }).ok).toBe(false)
    expect(setText(parse(src), { index: 1, text: 'say "(hi)"' }).ok).toBe(false)
    const same = setText(parse(src), { index: 1, text: 'One' })
    expect(same.ok === false && same.noop).toBe(true)
  })

  it('preserves CRLF and tabs', async () => {
    const src = 'mindmap\r\n\troot\r\n\t\ta\r\n'
    expect(await apply(src, (m) => setText(m, { index: 1, text: 'b' }))).toBe(
      'mindmap\r\n\troot\r\n\t\tb\r\n'
    )
  })
})

function parse(src: string): MindmapModel {
  const r = parseMindmap(src)
  if (!r.ok) throw new Error(r.reason)
  return r.model
}

describe('addRoot', () => {
  it('inserts a root on bare mindmap with trailing newline', async () => {
    const out = await runMindmapOp('mindmap\n', (m) => addRoot(m))
    expect(out.ok, out.ok ? '' : out.error).toBe(true)
    if (!out.ok) return
    expect(out.nextText).toBe('mindmap\n  Central Topic\n')
    expect(out.select).toBe(0)
  })

  it('handles bare mindmap without trailing newline and CRLF', async () => {
    expect(await apply('mindmap', (m) => addRoot(m))).toBe('mindmap\n  Central Topic')
    expect(await apply('mindmap\r\n', (m) => addRoot(m))).toBe('mindmap\r\n  Central Topic\r\n')
  })

  it('preserves comments and supports custom text/shape', async () => {
    expect(await apply('%% header\nmindmap\n', (m) => addRoot(m))).toBe(
      '%% header\nmindmap\n  Central Topic\n'
    )
    expect(await apply('mindmap\n%% note\n', (m) => addRoot(m))).toBe(
      'mindmap\n  Central Topic\n%% note\n'
    )
    expect(await apply('mindmap\n', (m) => addRoot(m, { text: 'Roadmap', shape: 'rounded' }))).toBe(
      'mindmap\n  (Roadmap)\n'
    )
  })

  it('rejects when a root already exists and allows adding a child after addRoot', async () => {
    expect(addRoot(parse(BASE)).ok).toBe(false)
    const rootRes = await runMindmapOp('mindmap\n', (m) => addRoot(m, { text: 'Plan' }))
    expect(rootRes.ok, rootRes.ok ? '' : rootRes.error).toBe(true)
    if (!rootRes.ok) return
    const childRes = await runMindmapOp(rootRes.nextText, (m) =>
      addChild(m, { index: rootRes.select ?? 0, text: 'Phase 1' })
    )
    expect(childRes.ok, childRes.ok ? '' : childRes.error).toBe(true)
    if (!childRes.ok) return
    expect(childRes.nextText).toBe('mindmap\n  Plan\n    Phase 1\n')
  })
})

describe('addChild / addSibling', () => {
  it('appends after the last descendant using the file indentation', async () => {
    expect(await apply(BASE, (m) => addChild(m, { index: 1 }))).toBe(
      BASE.replace('      a2\n', '      a2\n      New node\n')
    )
    expect(await selectedText(BASE, (m) => addChild(m, { index: 1 }))).toBe('New node')
  })

  it('uses the unit of the file for childless nodes (tabs, 4-space)', async () => {
    const tabs = 'mindmap\n\troot\n\t\ta\n'
    expect(await apply(tabs, (m) => addChild(m, { index: 1 }))).toBe(
      'mindmap\n\troot\n\t\ta\n\t\t\tNew node\n'
    )
    const four = 'mindmap\n    root\n        a\n        b\n'
    expect(await apply(four, (m) => addChild(m, { index: 2 }))).toBe(
      'mindmap\n    root\n        a\n        b\n            New node\n'
    )
  })

  it('handles files without a trailing newline and CRLF', async () => {
    const noEol = 'mindmap\n  root\n    a'
    expect(await apply(noEol, (m) => addSibling(m, { index: 1 }))).toBe(
      'mindmap\n  root\n    a\n    New node'
    )
    const crlf = 'mindmap\r\n  root\r\n    a\r\n    ::icon(x)\r\n'
    expect(await apply(crlf, (m) => addChild(m, { index: 1, text: 'k' }))).toBe(
      'mindmap\r\n  root\r\n    a\r\n    ::icon(x)\r\n      k\r\n'
    )
  })

  it('addSibling inserts after the whole subtree; on the root it adds a child', async () => {
    expect(await apply(BASE, (m) => addSibling(m, { index: 1, text: 'a-next' }))).toBe(
      BASE.replace('    b\n', '    a-next\n    b\n')
    )
    expect(await apply(BASE, (m) => addSibling(m, { index: 0, text: 'kid' }))).toBe(
      BASE.replace('    c\n', '    c\n    kid\n')
    )
  })

  it('leaves comments and blank lines after the subtree where they were', async () => {
    const src = 'mindmap\n  root\n    a\n\n    %% note\n    b\n'
    expect(await apply(src, (m) => addChild(m, { index: 1, text: 'x' }))).toBe(
      'mindmap\n  root\n    a\n      x\n\n    %% note\n    b\n'
    )
  })

  it('rejects text that would be read as syntax', () => {
    expect(addChild(parse(BASE), { index: 1, text: 'a(b)' }).ok).toBe(false)
    expect(addChild(parse(BASE), { index: 1, text: ':::x' }).ok).toBe(false)
  })
})

describe('deleteNode', () => {
  it('removes the node with its subtree and keeps surrounding comments', async () => {
    const src = 'mindmap\n  root\n    a\n      a1\n    %% keep\n    b\n'
    expect(await apply(src, (m) => deleteNode(m, { index: 1 }))).toBe(
      'mindmap\n  root\n    %% keep\n    b\n'
    )
  })

  it('removes own-line decorations and multi-line markdown with the node', async () => {
    const src = 'mindmap\n  root\n    a["`l1\nl2`"]\n    ::icon(x)\n    b\n'
    expect(await apply(src, (m) => deleteNode(m, { index: 1 }))).toBe('mindmap\n  root\n    b\n')
  })

  it('handles the last node without a trailing newline and CRLF', async () => {
    expect(await apply('mindmap\n  root\n    a\n    b', (m) => deleteNode(m, { index: 2 }))).toBe(
      'mindmap\n  root\n    a'
    )
    expect(
      await apply('mindmap\r\n  root\r\n    a\r\n    b\r\n', (m) => deleteNode(m, { index: 1 }))
    ).toBe('mindmap\r\n  root\r\n    b\r\n')
  })

  it('refuses to delete the root; selects the parent otherwise', async () => {
    expect(deleteNode(parse(BASE), { index: 0 }).ok).toBe(false)
    const out = await runMindmapOp(BASE, (m) => deleteNode(m, { index: 2 }))
    expect(out.ok && out.select).toBe(1)
  })
})

describe('moveNode (reparent)', () => {
  it('moves a subtree as last child with the target indentation', async () => {
    expect(await apply(BASE, (m) => moveNode(m, { index: 1, newParent: 4 }))).toBe(
      ['mindmap', '  root', '    b', '      a', '        a1', '        a2', '    c', ''].join('\n')
    )
  })

  it('re-indents shallower and deeper, with tabs and own-line decorations', async () => {
    const src = 'mindmap\n\troot\n\t\tp\n\t\t\tx\n\t\t\t::icon(i)\n\t\t\t\ty\n\t\tq\n'
    expect(await apply(src, (m) => moveNode(m, { index: 2, newParent: 0 }))).toBe(
      'mindmap\n\troot\n\t\tp\n\t\tq\n\t\tx\n\t\t::icon(i)\n\t\t\ty\n'
    )
    expect(await apply(src, (m) => moveNode(m, { index: 4, newParent: 3 }))).toBe(
      'mindmap\n\troot\n\t\tp\n\t\t\tx\n\t\t\t::icon(i)\n\t\t\t\ty\n\t\t\t\t\tq\n'
    )
  })

  it('does not re-indent continuation lines of multi-line markdown', async () => {
    const src = 'mindmap\n  root\n    a\n      m["`one\n  two`"]\n    b\n'
    expect(await apply(src, (m) => moveNode(m, { index: 2, newParent: 3 }))).toBe(
      'mindmap\n  root\n    a\n    b\n      m["`one\n  two`"]\n'
    )
  })

  it('works when the moved node is last in a file without trailing newline', async () => {
    const src = 'mindmap\n  root\n    a\n    b\n      b1'
    expect(await apply(src, (m) => moveNode(m, { index: 3, newParent: 1 }))).toBe(
      'mindmap\n  root\n    a\n      b1\n    b\n'
    )
  })

  it('selects the moved node', async () => {
    expect(await selectedText(BASE, (m) => moveNode(m, { index: 1, newParent: 4 }))).toBe('a')
  })

  it('rejects the root, itself, and its own descendants', () => {
    const m = parse(BASE)
    expect(moveNode(m, { index: 0, newParent: 1 }).ok).toBe(false)
    expect(moveNode(m, { index: 1, newParent: 1 }).ok).toBe(false)
    expect(moveNode(m, { index: 1, newParent: 2 }).ok).toBe(false)
    const already = moveNode(m, { index: 5, newParent: 0 })
    expect(already.ok === false && already.noop).toBe(true)
  })

  it('moves to the end of the same parent when it was not last', async () => {
    expect(await apply(BASE, (m) => moveNode(m, { index: 4, newParent: 0 }))).toBe(
      BASE.replace('    b\n    c\n', '    c\n    b\n')
    )
  })
})

describe('moveSibling', () => {
  it('swaps with the previous / next sibling keeping subtrees together', async () => {
    expect(await apply(BASE, (m) => moveSibling(m, { index: 4, dir: -1 }))).toBe(
      ['mindmap', '  root', '    b', '    a', '      a1', '      a2', '    c', ''].join('\n')
    )
    expect(await apply(BASE, (m) => moveSibling(m, { index: 1, dir: 1 }))).toBe(
      ['mindmap', '  root', '    b', '    a', '      a1', '      a2', '    c', ''].join('\n')
    )
    expect(await selectedText(BASE, (m) => moveSibling(m, { index: 1, dir: 1 }))).toBe('a')
    expect(await selectedText(BASE, (m) => moveSibling(m, { index: 4, dir: -1 }))).toBe('b')
  })

  it('keeps comments between siblings and handles a missing final newline', async () => {
    const src = 'mindmap\n  root\n    a\n    %% gap\n    b'
    expect(await apply(src, (m) => moveSibling(m, { index: 2, dir: -1 }))).toBe(
      'mindmap\n  root\n    b\n    %% gap\n    a'
    )
  })

  it('swaps siblings with different indentation without changing the structure', async () => {
    const src = 'mindmap\n  root\n    p\n          c1\n   q\n'
    expect(await apply(src, (m) => moveSibling(m, { index: 3, dir: -1 }))).toBe(
      'mindmap\n  root\n    q\n   p\n         c1\n'
    )
  })

  it('is a no-op at the ends and for the root', () => {
    const m = parse(BASE)
    for (const [index, dir] of [
      [1, -1],
      [5, 1],
      [0, 1]
    ] as const) {
      const r = moveSibling(m, { index, dir })
      expect(r.ok === false && r.noop).toBe(true)
    }
  })
})

describe('setShape', () => {
  it('writes the canonical delimiters for each shape and keeps the id', async () => {
    const src = 'mindmap\n  root\n    id1[Text]\n      kid\n'
    const expected: Record<MindmapShape, string> = {
      default: 'Text',
      square: 'id1[Text]',
      rounded: 'id1(Text)',
      circle: 'id1((Text))',
      bang: 'id1))Text((',
      cloud: 'id1)Text(',
      hexagon: 'id1{{Text}}'
    }
    for (const shape of MINDMAP_SHAPES) {
      if (shape === 'square') continue
      expect(await apply(src, (m) => setShape(m, { index: 1, shape }))).toBe(
        src.replace('id1[Text]', expected[shape])
      )
    }
  })

  it('goes through every shape pair for plain and quoted nodes (Mermaid agrees each time)', async () => {
    const sources = [
      'mindmap\n  root\n    Plain text\n      kid\n    z\n',
      'mindmap\n  root\n    a["with (parens)"]\n    z\n',
      'mindmap\n  root\n    a["`**md**`"]\n    z\n'
    ]
    for (const src of sources) {
      for (const shape of MINDMAP_SHAPES) {
        const first = await runMindmapOp(src, (m) => setShape(m, { index: 1, shape }))
        if (!first.ok) {
          if (!first.noop) expect(shape).toBe('default')
          continue
        }
        for (const back of MINDMAP_SHAPES) {
          const out = await runMindmapOp(first.nextText, (m) =>
            setShape(m, { index: 1, shape: back })
          )
          if (!out.ok && !out.noop) expect(back).toBe('default')
        }
      }
    }
  })

  it('keeps icon and class lines; unshaped needs plain-safe text', async () => {
    const src = 'mindmap\n  root\n    A\n    ::icon(fa fa-a)\n    :::hot\n'
    expect(await apply(src, (m) => setShape(m, { index: 1, shape: 'hexagon' }))).toBe(
      'mindmap\n  root\n    {{A}}\n    ::icon(fa fa-a)\n    :::hot\n'
    )
    expect(
      setShape(parse('mindmap\n  root\n    a["`x`"]\n'), { index: 1, shape: 'default' }).ok
    ).toBe(false)
    expect(
      setShape(parse('mindmap\n  root\n    a["x (y)"]\n'), { index: 1, shape: 'default' }).ok
    ).toBe(false)
    const same = setShape(parse(BASE), { index: 1, shape: 'default' })
    expect(same.ok === false && same.noop).toBe(true)
  })
})

describe('gate', () => {
  it('rejects patches that Mermaid cannot parse', async () => {
    const out = await runMindmapOp(BASE, (m) => ({
      ok: true,
      patches: [{ from: m.nodes[1].textFrom, to: m.nodes[1].textTo, insert: 'a[' }],
      expect: (t) => t!
    }))
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.error).toMatch(/Mermaid rejected|unexpectedly/)
  })

  it('rejects a valid edit whose tree differs from what the op promised', async () => {
    const out = await runMindmapOp(BASE, (m) => ({
      ok: true,
      // Promise a rename but actually re-parent `a2` under `b` by dedenting it.
      patches: [{ from: m.nodes[3].lineStart, to: m.nodes[3].headFrom, insert: '    ' }],
      expect: (t) => t!
    }))
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.error).toMatch(/unexpectedly/)
  })

  it('every op result matches Mermaid on a decorated, mixed-indent document', async () => {
    const src = [
      'mindmap',
      '  root((Root))',
      '    A[Alpha]',
      '    ::icon(fa fa-a)',
      '      A1',
      '    B))Bang((',
      '    :::hot',
      '    C{{Hex}}',
      ''
    ].join('\n')
    const ops: Op[] = [
      (m) => setText(m, { index: 1, text: 'A one' }),
      (m) => addChild(m, { index: 1 }),
      (m) => addSibling(m, { index: 2 }),
      (m) => deleteNode(m, { index: 1 }),
      (m) => moveNode(m, { index: 2, newParent: 3 }),
      (m) => moveSibling(m, { index: 1, dir: 1 }),
      (m) => setShape(m, { index: 4, shape: 'cloud' })
    ]
    for (const op of ops) {
      const out = await runMindmapOp(src, op)
      expect(out.ok, out.ok ? '' : out.error).toBe(true)
      if (out.ok) {
        await expect(extractMindmapTree(out.nextText)).resolves.toBeTruthy()
        expect(applyPatches(src, out.patches)).toBe(out.nextText)
      }
    }
  })
})
