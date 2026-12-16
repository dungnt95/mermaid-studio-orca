import { describe, expect, it } from 'vitest'
import { buildModel } from './model'
import { splitStatements } from './splitter'

describe('model.ts', () => {
  it('tracks declarations and applies last-declaration-wins for effective label and shape', () => {
    const src = [
      'flowchart LR',
      '  A[First]:::c1',
      '  A(Second):::c2 --> B',
      '  A --> C',
      '  A@{ shape: hexagon }'
    ].join('\n')

    const stmts = splitStatements(src)
    const model = buildModel(stmts)

    expect(model.direction).toBe('LR')
    expect(src.slice(model.headerRange!.start, model.headerRange!.end)).toBe('flowchart LR')
    expect(src.slice(model.headerDirectionRange!.start, model.headerDirectionRange!.end)).toBe('LR')

    const nodeA = model.nodes.get('A')!
    expect(nodeA.declarations).toHaveLength(4)
    // Last label was from A(Second), bare A and A@{shape:hexagon} do not erase label
    expect(nodeA.label).toBe('Second')
    // Last shape was from A@{ shape: hexagon }
    expect(nodeA.shape).toBe('hexagon')
    expect(nodeA.classes).toEqual(['c1', 'c2'])
    expect(
      src.slice(nodeA.declarations[0].labelRange!.start, nodeA.declarations[0].labelRange!.end)
    ).toBe('First')
    expect(
      src.slice(nodeA.declarations[0].classRange!.start, nodeA.declarations[0].classRange!.end)
    ).toBe(':::c1')
  })

  it('orders edges in mermaid Cartesian & chain order with exact stmt/segment refs', () => {
    const src = ['flowchart TD', '  A & B -->|x| C & D --> E'].join('\n')

    const model = buildModel(splitStatements(src))
    expect(model.edges.map((e) => [e.index, e.from, e.to, e.segmentIndex, e.label])).toEqual([
      [0, 'A', 'C', 0, 'x'],
      [1, 'A', 'D', 0, 'x'],
      [2, 'B', 'C', 0, 'x'],
      [3, 'B', 'D', 0, 'x'],
      [4, 'C', 'E', 1, undefined],
      [5, 'D', 'E', 1, undefined]
    ])
    expect(src.slice(model.edges[0].labelRange!.start, model.edges[0].labelRange!.end)).toBe('x')
    expect(model.edges[0].stmtIndex).toBe(1)
  })

  it('builds nested subgraphs, classDefs, classAssignments, styles, and linkStyles', () => {
    const src = [
      'flowchart LR',
      '  subgraph outer["Outer Title"]',
      '    direction TB',
      '    subgraph inner',
      '      A --> B',
      '    end',
      '    C',
      '  end',
      '  classDef cls1 fill:#f00,stroke:#000',
      '  class A,B cls1',
      '  style C fill:#0f0',
      '  linkStyle default stroke:#333',
      '  linkStyle 0 stroke:#00f'
    ].join('\n')

    const model = buildModel(splitStatements(src))
    expect(model.subgraphs).toHaveLength(2)

    const inner = model.subgraphs.find((s) => s.id === 'inner')!
    expect(inner.memberIds).toEqual(['A', 'B'])
    expect(inner.startStmtIndex).toBe(3)
    expect(inner.endStmtIndex).toBe(5)

    const outer = model.subgraphs.find((s) => s.id === 'outer')!
    expect(outer.title).toBe('Outer Title')
    expect(src.slice(outer.titleRange!.start, outer.titleRange!.end)).toBe('Outer Title')
    expect(outer.memberIds).toEqual(['inner', 'C'])
    expect(outer.direction).toBe('TB')
    expect(outer.startStmtIndex).toBe(1)
    expect(outer.endStmtIndex).toBe(7)

    expect(model.classDefs.get('cls1')?.styles).toBe('fill:#f00,stroke:#000')
    expect(model.classAssignments).toHaveLength(1)
    expect(model.classAssignments[0].nodeIds).toEqual(['A', 'B'])
    expect(model.styles).toHaveLength(1)
    expect(model.styles[0].targetId).toBe('C')
    expect(model.linkStyles).toHaveLength(2)
    expect(model.linkStyles[0].isDefault).toBe(true)
    expect(model.linkStyles[1].indices).toEqual([0])
  })

  it('deduplicates member IDs across sibling subgraphs matching FlowDB.makeUniq', () => {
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

    const model = buildModel(splitStatements(src))
    expect(model.subgraphs).toHaveLength(2)

    const client = model.subgraphs.find((s) => s.id === 'Client')!
    expect(client.memberIds).toEqual(['Web', 'GW', 'App'])

    const core = model.subgraphs.find((s) => s.id === 'Core')!
    expect(core.memberIds).toEqual(['Auth', 'Ledger', 'Audit'])
    expect(core.memberIds).not.toContain('GW')
  })

  it('excludes inner-owned nodes from enclosing outer subgraph while keeping inner id', () => {
    const src = [
      'flowchart LR',
      '  subgraph outer',
      '    subgraph inner',
      '      A --> B',
      '    end',
      '    A --> C',
      '  end'
    ].join('\n')

    const model = buildModel(splitStatements(src))
    expect(model.subgraphs).toHaveLength(2)

    const inner = model.subgraphs.find((s) => s.id === 'inner')!
    expect(inner.memberIds).toEqual(['A', 'B'])

    const outer = model.subgraphs.find((s) => s.id === 'outer')!
    expect(outer.memberIds).toEqual(['inner', 'C'])
  })

  it('merges reopened subgraph with repeated id without duplicate members', () => {
    const src = [
      'flowchart LR',
      '  subgraph S1',
      '    A --> B',
      '  end',
      '  subgraph S1',
      '    B --> C',
      '  end'
    ].join('\n')

    const model = buildModel(splitStatements(src))
    expect(model.subgraphs).toHaveLength(1)
    expect(model.subgraphs[0].id).toBe('S1')
    expect(model.subgraphs[0].memberIds).toEqual(['A', 'B', 'C'])
  })

  it('deduplicates and merges unclosed subgraphs flushed at EOF', () => {
    const src = [
      'flowchart LR',
      '  subgraph S1',
      '    A --> B',
      '  end',
      '  subgraph S1',
      '    B --> C'
    ].join('\n')

    const model = buildModel(splitStatements(src))
    expect(model.subgraphs).toHaveLength(1)
    expect(model.subgraphs[0].id).toBe('S1')
    expect(model.subgraphs[0].memberIds).toEqual(['A', 'B', 'C'])
    expect(model.subgraphs[0].endStmtIndex).toBeUndefined()
  })
})
