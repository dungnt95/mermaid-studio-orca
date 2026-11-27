import { describe, expect, it } from 'vitest'
import {
  buildModel,
  effectiveNodeDirection,
  isSubgraphDirectionIgnored,
  splitStatements
} from './index'

const model = (src: string): ReturnType<typeof buildModel> => buildModel(splitStatements(src))

describe('subgraph direction', () => {
  it('is honoured when the subgraph only links inside (or to itself)', () => {
    const m = model(
      [
        'flowchart TD',
        '  X --> Y',
        '  subgraph S1',
        '    direction LR',
        '    A --> B',
        '  end',
        '  Y --> S1'
      ].join('\n')
    )
    expect(isSubgraphDirectionIgnored(m, 'S1')).toBe(false)
    expect(effectiveNodeDirection(m, 'A')).toBe('LR')
    expect(effectiveNodeDirection(m, 'X')).toBe('TB')
  })

  it('is ignored when a node inside links to a node outside, in either direction', () => {
    for (const link of ['X --> A', 'B --> X']) {
      const m = model(
        [
          'flowchart TD',
          '  subgraph S1',
          '    direction LR',
          '    A --> B',
          '  end',
          `  ${link}`
        ].join('\n')
      )
      expect(isSubgraphDirectionIgnored(m, 'S1')).toBe(true)
      expect(effectiveNodeDirection(m, 'A')).toBe('TB')
    }
  })

  it('evaluates each nested subgraph separately and inherits through outer subgraphs', () => {
    const m = model(
      [
        'flowchart TD',
        '  subgraph O',
        '    direction RL',
        '    subgraph I',
        '      direction BT',
        '      A --> B',
        '    end',
        '    I --> C',
        '    B --> C',
        '  end'
      ].join('\n')
    )
    // B -> C leaves I (C is outside I) so I is ignored; O stays valid (C inside O).
    expect(isSubgraphDirectionIgnored(m, 'I')).toBe(true)
    expect(isSubgraphDirectionIgnored(m, 'O')).toBe(false)
    expect(effectiveNodeDirection(m, 'A')).toBe('RL')
    expect(effectiveNodeDirection(m, 'C')).toBe('RL')
  })
})
