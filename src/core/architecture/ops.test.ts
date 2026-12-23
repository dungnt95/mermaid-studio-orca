import { describe, expect, it } from 'vitest'
import {
  addService,
  addGroup,
  addJunction,
  connect,
  deleteEdge,
  deleteItems,
  moveToGroup,
  renameItem,
  setEdgeArrow,
  setEdgeGroups,
  setEdgeSides,
  setIcon,
  setItemKind
} from './ops'
import { runArchOp } from './run'

const source =
  'architecture\r\ngroup g(cloud)[Group]\r\ngroup nested in g\r\nservice a(server)[Old] in nested %% keep\r\nservice b\r\na:R -[hello]-> L:b %% edge\r\n'

describe('architecture operations', () => {
  it('adds nodes and connections with CRLF and unique ids', async () => {
    const a = await runArchOp(source, addService, {
      title: 'API',
      icon: 'logos:aws-lambda',
      inGroup: 'g',
      connectFrom: { id: 'a', fromSide: 'B', toSide: 'T' }
    })
    expect(a.ok && a.nextText).toContain(
      'service S1(logos:aws-lambda)[API] in g\r\n    a:B --> T:S1\r\n'
    )
    expect((await runArchOp(source, addGroup, { inGroup: 'g' })).ok).toBe(true)
    expect((await runArchOp(source, addJunction, { inGroup: 'g' })).ok).toBe(true)
  })
  it('renames, changes icons and preserves inline comments', async () => {
    const a = await runArchOp(source, renameItem, { id: 'a', title: 'New' })
    expect(a.ok && a.nextText).toContain('service a(server)[New] in nested %% keep')
    const b = await runArchOp(source, setIcon, { id: 'a', icon: 'logos:aws-lambda' })
    expect(b.ok && b.nextText).toContain('a(logos:aws-lambda)[Old] in nested %% keep')
  })
  it('moves and ungroups without losing children, rejecting cycles', async () => {
    const moved = await runArchOp(source, moveToGroup, { ids: ['a'], groupId: null })
    expect(moved.ok && moved.nextText).toContain('service a(server)[Old] %% keep')
    expect((await runArchOp(source, moveToGroup, { ids: ['g'], groupId: 'nested' })).ok).toBe(false)
    const removed = await runArchOp(source, deleteItems, { ids: ['nested'] })
    expect(removed.ok && removed.nextText).toContain('service a(server)[Old] in g %% keep')
  })
  it('changes sides and arrowheads without disturbing labels or comments', async () => {
    const a = await runArchOp(source, setEdgeArrow, { index: 0, arrow: '<-->' })
    expect(a.ok && a.nextText).toContain('a:R <-[hello]-> L:b %% edge')
    const b = await runArchOp(source, setEdgeSides, { index: 0, fromSide: 'T', toSide: 'B' })
    expect(b.ok && b.nextText).toContain('a:T -[hello]-> B:b %% edge')
    expect((await runArchOp(source, deleteEdge, { index: 0 })).ok).toBe(true)
  })
  it('edits the second parallel edge without rewriting its spaced label or the first edge', async () => {
    const text = `${source}a:T - [next hop] - B:b %% second\r\n`
    const result = await runArchOp(text, setEdgeArrow, { index: 1, arrow: '<-->' })
    expect(result.ok && result.nextText).toBe(`${source}a:T <- [next hop] -> B:b %% second\r\n`)
  })
  it('cleans invalid group markers when moving nodes into the same group', async () => {
    const text =
      'architecture\ngroup g\ngroup h\nservice a in g\nservice b in h\na{group}:R --> L:b{group} %% edge\n'
    const result = await runArchOp(text, moveToGroup, { ids: ['b'], groupId: 'g' })
    expect(result.ok && result.nextText).toContain('a:R --> L:b %% edge')
  })
  it('removes only the obsolete endpoint marker when ungrouping', async () => {
    const text =
      'architecture\ngroup g\ngroup h\nservice a in g\nservice b in h\na{group}:R --> L:b{group}\n'
    const result = await runArchOp(text, deleteItems, { ids: ['g'] })
    expect(result.ok && result.nextText).toContain('a:R --> L:b{group}')
  })
  it('retains remaining members in alignment when deleting an item', async () => {
    const text = 'architecture\nservice a\nservice b\nservice c\nalign row a b c %% align\n'
    const result = await runArchOp(text, deleteItems, { ids: ['b'] })
    expect(result.ok && result.nextText).toContain('align row a  c %% align')
  })
  it('accepts connection arguments independent of property order', async () => {
    const result = await runArchOp(source, connect, {
      from: 'a',
      fromSide: 'L',
      to: 'b',
      toSide: 'R',
      arrow: '-->'
    })
    expect(result.ok).toBe(true)
  })
  it('handles document frontmatter', async () => {
    const result = await runArchOp(
      '---\nconfig:\n  theme: dark\n---\narchitecture\nservice a\n',
      addService,
      {}
    )
    expect(result.ok).toBe(true)
  })
  it('connects and toggles group endpoints', async () => {
    const a = await runArchOp(source, connect, {
      from: 'a',
      to: 'b',
      fromSide: 'L',
      toSide: 'R',
      arrow: '--'
    })
    expect(a.ok && a.nextText).toContain('a:L -- R:b')
    const b = await runArchOp(source, setEdgeGroups, { index: 0, fromGroup: true, toGroup: true })
    expect(b.ok && b.nextText).toContain('a{group}:R -[hello]-> L:b{group}')
  })
  it('switches between service and junction while keeping group, edges and comments', async () => {
    const toJunction = await runArchOp(source, setItemKind, { id: 'a', kind: 'junction' })
    expect(toJunction.ok).toBe(true)
    if (!toJunction.ok) return
    expect(toJunction.nextText).toContain('junction a in nested %% keep')
    expect(toJunction.nextText).toContain('a:R -[hello]-> L:b %% edge')

    const backToService = await runArchOp(toJunction.nextText, setItemKind, {
      id: 'a',
      kind: 'service'
    })
    expect(backToService.ok).toBe(true)
    if (!backToService.ok) return
    expect(backToService.nextText).toContain('service a(server)[a] in nested %% keep')
    expect(backToService.nextText).toContain('a:R -[hello]-> L:b %% edge')

    const groupAttempt = await runArchOp(source, setItemKind, { id: 'g', kind: 'junction' })
    expect(groupAttempt.ok).toBe(false)
  })
})
