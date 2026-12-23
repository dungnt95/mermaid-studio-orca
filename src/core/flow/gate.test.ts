import { describe, expect, it } from 'vitest'
import { buildModel, compareModel, extractDb, splitStatements, verifyOp } from './index'

describe('gate.ts', () => {
  it('extractDb extracts normalized vertices, edges, classes, subgraphs, and linkStyles', async () => {
    const src = [
      'flowchart LR',
      '  subgraph S1 [Group One]',
      '    direction TB',
      '    A[Alpha]:::hot -->|go| B((Beta))',
      '  end',
      '  B -.-> C',
      '  classDef hot fill:#f00',
      '  class B hot',
      '  linkStyle default stroke:#999',
      '  linkStyle 0,1 stroke:#00f,stroke-width:2px'
    ].join('\n')

    const db = await extractDb(src)
    expect(db.direction).toBe('LR')
    expect(db.vertexIds).toEqual(['A', 'B', 'C'])
    expect(db.edges.map((e) => [e.start, e.end, e.label, e.stroke])).toEqual([
      ['A', 'B', 'go', 'normal'],
      ['B', 'C', '', 'dotted']
    ])
    expect(db.classesByVertex.get('A')).toEqual(['hot'])
    expect(db.classesByVertex.get('B')).toEqual(['hot'])
    expect(db.subgraphs).toEqual([
      { id: 'S1', title: 'Group One', memberIds: ['B', 'A'], direction: 'TB' }
    ])
    expect(db.linkStyleByEdgeIndex.get(0)).toEqual(['stroke:#00f', 'stroke-width:2px', 'fill:none'])
    expect(db.linkStyleByEdgeIndex.get(1)).toEqual(['stroke:#00f', 'stroke-width:2px', 'fill:none'])
    expect(db.defaultLinkStyle).toEqual(['stroke:#999', 'fill:none'])

    const model = buildModel(splitStatements(src))
    expect(compareModel(model, db)).toEqual({ ok: true, diffs: [] })
  })

  it('preserves links, tooltips, edge metadata and default interpolation without a DOM', async () => {
    const db = await extractDb(
      [
        'flowchart LR',
        '  A e1@--> B',
        '  e1@{ animate: true, animation: fast }',
        '  click A "https://example.com" "Open" _blank',
        '  linkStyle default interpolate basis'
      ].join('\n')
    )

    expect(db.vertices.get('A')).toMatchObject({
      link: 'https://example.com',
      linkTarget: '_blank',
      tooltip: 'Open'
    })
    expect(db.edges[0]).toMatchObject({
      id: 'e1',
      isUserDefinedId: true,
      animate: true,
      animation: 'fast'
    })
    expect(db.defaultInterpolate).toBe('basis')
  })

  it('rejects non-flowchart diagrams', async () => {
    await expect(extractDb('sequenceDiagram\n Alice->>Bob: Hello')).rejects.toThrow(
      'Expected a flowchart'
    )
  })

  it('compareModel detects vertex, edge, class, and linkStyle mismatches', async () => {
    const a = 'flowchart LR\n  A --> B\n  linkStyle 0 stroke:#f00'
    const b = 'flowchart LR\n  A:::c1 --> C\n  linkStyle 0 stroke:#00f'
    const modelA = buildModel(splitStatements(a))
    const dbB = await extractDb(b)

    const res = compareModel(modelA, dbB)
    expect(res.ok).toBe(false)
    const kinds = new Set(res.diffs.map((d) => d.kind))
    expect(kinds.has('vertex_missing_in_model')).toBe(true)
    expect(kinds.has('vertex_extra_in_model')).toBe(true)
    expect(kinds.has('edge_mismatch')).toBe(true)
    expect(kinds.has('class_mismatch')).toBe(true)
    expect(kinds.has('link_style_mismatch')).toBe(true)
  })

  it('verifyOp validates added/removed nodes, edges, labels, shapes, classes, direction, and linkStyle renumbering', async () => {
    const base = [
      'flowchart LR',
      '  A[Alpha] --> B[Beta]',
      '  B --> C[Gamma]',
      '  linkStyle 1 stroke:#0f0'
    ].join('\n')

    // 1. Add node + edge
    const afterAdd = [
      'flowchart LR',
      '  A[Alpha] --> B[Beta]',
      '  B --> C[Gamma]',
      '  N1[New]',
      '  C --> N1',
      '  linkStyle 1 stroke:#0f0'
    ].join('\n')
    const rAdd = await verifyOp(base, afterAdd, {
      addedNodes: ['N1'],
      addedEdges: [{ from: 'C', to: 'N1', type: 'arrow_point', stroke: 'normal' }],
      labelChanges: { N1: 'New' },
      shapeChanges: { N1: 'rect' },
      linkStyleMapping: { indexMap: { 1: 1 } }
    })
    expect(rAdd.ok).toBe(true)

    // 2. Delete edge 0 + renumber linkStyle 1 -> 0
    const afterDelEdge = [
      'flowchart LR',
      '  A[Alpha]',
      '  B[Beta]',
      '  B --> C[Gamma]',
      '  linkStyle 0 stroke:#0f0'
    ].join('\n')
    const rDel = await verifyOp(base, afterDelEdge, {
      removedEdges: [{ index: 0, from: 'A', to: 'B' }],
      linkStyleMapping: { indexMap: { 1: 0 } }
    })
    expect(rDel.ok).toBe(true)

    // 3. Reject when linkStyle was NOT renumbered after edge 0 deletion (silently shifts style onto wrong edge)
    const base3 = [
      'flowchart LR',
      '  A[Alpha] --> B[Beta]',
      '  B --> C[Gamma]',
      '  C --> D[Delta]',
      '  linkStyle 1 stroke:#0f0'
    ].join('\n')
    const afterBadLinkStyle = [
      'flowchart LR',
      '  A[Alpha]',
      '  B[Beta]',
      '  B --> C[Gamma]',
      '  C --> D[Delta]',
      '  linkStyle 1 stroke:#0f0'
    ].join('\n')
    const rBadLs = await verifyOp(base3, afterBadLinkStyle, {
      removedEdges: [{ index: 0, from: 'A', to: 'B' }],
      linkStyleMapping: { indexMap: { 1: 0 } }
    })
    expect(rBadLs.ok).toBe(false)
    expect(rBadLs.diffs.some((d) => d.kind === 'link_style_mismatch')).toBe(true)
    // 4. Rename label + shape alias equivalence (@{ shape: rect } vs square) + class + direction
    const afterMutate = [
      'flowchart TD',
      '  A:::hot@{ shape: rect, label: "Alpha 2" } --> B[Beta]',
      '  B --> C[Gamma]',
      '  linkStyle 1 stroke:#0f0'
    ].join('\n')
    const rMut = await verifyOp(base, afterMutate, {
      direction: 'TB',
      labelChanges: { A: 'Alpha 2' },
      shapeChanges: { A: 'square' },
      classChanges: { A: { added: ['hot'] } }
    })
    expect(rMut.ok).toBe(true)

    // 5. Reject unexpected side-effect on another node
    const afterUnexpected = [
      'flowchart LR',
      '  A[Alpha 2] --> B[Beta Oops]',
      '  B --> C[Gamma]',
      '  linkStyle 1 stroke:#0f0'
    ].join('\n')
    const rDrift = await verifyOp(base, afterUnexpected, {
      labelChanges: { A: 'Alpha 2' }
    })
    expect(rDrift.ok).toBe(false)
    expect(rDrift.diffs.some((d) => d.kind === 'label_mismatch' && d.id === 'B')).toBe(true)
    // 6. Reject unexpected vertex style drift and accept expected styleChanges
    const withStyleBefore = 'flowchart LR\n  A[Alpha]\n  style A fill:#f00\n'
    const withStyleAfter = 'flowchart LR\n  A[Alpha]\n  style A fill:#0f0\n'
    const rStyleDrift = await verifyOp(withStyleBefore, withStyleAfter, {})
    expect(rStyleDrift.ok).toBe(false)
    expect(rStyleDrift.diffs.some((d) => d.kind === 'style_mismatch' && d.id === 'A')).toBe(true)

    const rStyleOk = await verifyOp(withStyleBefore, withStyleAfter, {
      styleChanges: { A: ['fill:#0f0'] }
    })
    expect(rStyleOk.ok).toBe(true)
  })

  it('matches Mermaid FlowDB when a node from an earlier subgraph is referenced inside a later subgraph', async () => {
    const src = [
      'flowchart LR',
      '  subgraph Client["Kênh khách hàng"]',
      '    Web["Web Banking"] --> GW["API Gateway"]',
      '    App["Mobile App"] --> GW',
      '  end',
      '  subgraph Core["Xử lý giao dịch"]',
      '    GW --> Auth{"Xác thực?"}',
      '    Auth -->|Hợp lệ| Ledger["Sổ cái cốt lõi"]',
      '    Auth -->|Từ chối| Audit["Nhật ký cảnh báo"]',
      '  end',
      '  Ledger --> Notify(["Đẩy thông báo"])'
    ].join('\n')

    const db = await extractDb(src)
    const model = buildModel(splitStatements(src))
    expect(compareModel(model, db)).toEqual({ ok: true, diffs: [] })
  })
})
