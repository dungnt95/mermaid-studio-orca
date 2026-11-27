import { describe, expect, it } from 'vitest'
import { findBlocks } from '../../core/fence'
import { composeBlockView, openBlockView } from './blockView'

describe('blockView', () => {
  it('does not duplicate text when a lone fence line is typed inside the block', () => {
    const md = '# T\n\n```mermaid\nflowchart TD\n```\n\ntail\n'
    const [block] = findBlocks(md)
    const view = openBlockView(md, block)
    const edits = [
      'flowchart TD\n```\n  A --> B',
      'flowchart TD\n```\n  A --> Bx',
      'flowchart TD\n```\n  A --> Bxy'
    ]
    let out = md
    for (const e of edits) out = composeBlockView(view, e)
    expect(out).toBe('# T\n\n```mermaid\nflowchart TD\n```\n  A --> Bxy\n```\n\ntail\n')
    expect(out.match(/A --> B/g)).toHaveLength(1)
  })

  it('round-trips blockquote-nested fences', () => {
    const md = 'x\n\n> ```mermaid\n> flowchart TD\n>   A --> B\n> ```\n\nend\n'
    const [block] = findBlocks(md)
    expect(block.prefix).toBe('> ')
    const view = openBlockView(md, block)
    expect(composeBlockView(view, block.content)).toBe(md)
    expect(composeBlockView(view, 'flowchart TD\n\n  A --> C\n')).toBe(
      'x\n\n> ```mermaid\n> flowchart TD\n>\n>   A --> C\n>\n> ```\n\nend\n'
    )
  })

  it('round-trips list-nested fences', () => {
    const md = '- item\n\n  ```mermaid\n  flowchart TD\n    A --> B\n  ```\n\nend\n'
    const [block] = findBlocks(md)
    expect(block.prefix).toBe('  ')
    const view = openBlockView(md, block)
    expect(composeBlockView(view, block.content)).toBe(md)
    expect(composeBlockView(view, 'flowchart TD\n  A --> Z')).toBe(
      '- item\n\n  ```mermaid\n  flowchart TD\n    A --> Z\n  ```\n\nend\n'
    )
  })
})
