import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { findBlocks, hashContent, replaceBlock } from './fence'

describe('fence.ts', () => {
  it('finds basic backtick and tilde mermaid blocks', () => {
    const md = [
      '# Title',
      '',
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
      '~~~MERMAID theme="dark"',
      'sequenceDiagram',
      '  Alice->>Bob: Hi',
      '~~~',
      ''
    ].join('\n')

    const blocks = findBlocks(md)
    expect(blocks).toHaveLength(2)

    expect(blocks[0].index).toBe(0)
    expect(blocks[0].prefix).toBe('')
    expect(blocks[0].content).toBe('flowchart LR\n  A --> B')
    expect(blocks[0].hash).toBe(hashContent('flowchart LR\n  A --> B'))
    expect(md.slice(blocks[0].start, blocks[0].end)).toBe('flowchart LR\n  A --> B\n')

    expect(blocks[1].index).toBe(1)
    expect(blocks[1].prefix).toBe('')
    expect(blocks[1].content).toBe('sequenceDiagram\n  Alice->>Bob: Hi')
  })

  it('ignores non-mermaid blocks and info strings starting with mermaidjs', () => {
    const md = [
      '```ts',
      'const x = 1',
      '```',
      '',
      '```mermaidjs',
      'flowchart LR',
      '```',
      '',
      '```mermaid`inline',
      'flowchart LR',
      '```'
    ].join('\n')

    expect(findBlocks(md)).toEqual([])
  })

  it('handles 4-backtick fences containing ``` text and outer 4-backtick non-mermaid fences', () => {
    const md = [
      '````mermaid',
      'flowchart LR',
      '  A["```code```"] --> B',
      '```',
      '  B --> C',
      '````',
      '',
      '````markdown',
      '```mermaid',
      'flowchart TD',
      '  X --> Y',
      '```',
      '````'
    ].join('\n')

    const blocks = findBlocks(md)
    expect(blocks).toHaveLength(1)
    expect(blocks[0].content).toBe('flowchart LR\n  A["```code```"] --> B\n```\n  B --> C')

    const updated = replaceBlock(md, blocks[0], 'flowchart TD\n  A --> Z')
    expect(findBlocks(updated)).toHaveLength(1)
    expect(findBlocks(updated)[0].content).toBe('flowchart TD\n  A --> Z')
    expect(updated).toContain('````markdown\n```mermaid')
  })

  it('ignores unclosed fences without crashing', () => {
    const md = ['# Unclosed', '', '```mermaid', 'flowchart LR', '  A --> B'].join('\n')
    expect(findBlocks(md)).toEqual([])

    const unclosedInQuote = ['> ```mermaid', '> flowchart LR', '', 'Outside quote'].join('\n')
    expect(findBlocks(unclosedInQuote)).toEqual([])
  })

  it('handles callouts / nested blockquotes and strips/re-applies prefixes per line', () => {
    const md = [
      '> [!note] Architecture',
      '> ```mermaid',
      '> flowchart LR',
      '>   A --> B',
      '>',
      '>   B --> C',
      '> ```',
      '',
      '> > Nested quote',
      '> > ~~~mermaid',
      '> > graph TD',
      '> >   X --> Y',
      '> > ~~~'
    ].join('\n')

    const blocks = findBlocks(md)
    expect(blocks).toHaveLength(2)
    expect(blocks[0].prefix).toBe('> ')
    expect(blocks[0].content).toBe('flowchart LR\n  A --> B\n\n  B --> C')

    expect(blocks[1].prefix).toBe('> > ')
    expect(blocks[1].content).toBe('graph TD\n  X --> Y')

    const replaced = replaceBlock(md, blocks[0], 'flowchart TD\n  A --> D\n\n  D --> E')
    expect(replaced).toContain('> flowchart TD\n>   A --> D\n>\n>   D --> E\n> ```')
    expect(findBlocks(replaced)[0].content).toBe('flowchart TD\n  A --> D\n\n  D --> E')
    expect(findBlocks(replaced)[1].content).toBe('graph TD\n  X --> Y')
  })

  it('handles nested list indentation and preserves inner diagram indentation', () => {
    const md = [
      '- Top item',
      '  - Nested item',
      '    ```mermaid',
      '    flowchart LR',
      '      A --> B',
      '',
      '      B --> C',
      '    ```',
      '  - Next item'
    ].join('\n')

    const blocks = findBlocks(md)
    expect(blocks).toHaveLength(1)
    expect(blocks[0].prefix).toBe('    ')
    expect(blocks[0].content).toBe('flowchart LR\n  A --> B\n\n  B --> C')

    const updated = replaceBlock(md, blocks[0], 'flowchart LR\n  A --> Z')
    expect(updated).toBe(
      [
        '- Top item',
        '  - Nested item',
        '    ```mermaid',
        '    flowchart LR',
        '      A --> Z',
        '    ```',
        '  - Next item'
      ].join('\n')
    )
  })

  it('is CRLF safe on findBlocks and replaceBlock', () => {
    const md = ['# CRLF Doc', '> ```mermaid', '> flowchart LR', '>   A --> B', '> ```', 'End'].join(
      '\r\n'
    )

    const blocks = findBlocks(md)
    expect(blocks).toHaveLength(1)
    expect(blocks[0].content).toBe('flowchart LR\n  A --> B')

    const updated = replaceBlock(md, blocks[0], 'flowchart TD\n  C --> D')
    expect(updated).toBe(
      ['# CRLF Doc', '> ```mermaid', '> flowchart TD', '>   C --> D', '> ```', 'End'].join('\r\n')
    )
    expect(findBlocks(updated)[0].content).toBe('flowchart TD\n  C --> D')
  })

  it('handles empty mermaid blocks and replacing to empty content', () => {
    const md = ['```mermaid', '```'].join('\n')
    const blocks = findBlocks(md)
    expect(blocks).toHaveLength(1)
    expect(blocks[0].content).toBe('')
    expect(blocks[0].start).toBe(blocks[0].end)

    const filled = replaceBlock(md, blocks[0], 'flowchart LR\n  A --> B')
    expect(filled).toBe('```mermaid\nflowchart LR\n  A --> B\n```')

    const filledBlocks = findBlocks(filled)
    expect(replaceBlock(filled, filledBlocks[0], '')).toBe(md)
  })

  it('matches Node crypto SHA-256 across known vectors and UTF-8 Vietnamese + emoji text', () => {
    const vectors = [
      '',
      'abc',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(64),
      'Xin chào Việt Nam 🇻🇳 🚀✨ — sơ đồ Mermaid 𐐷'
    ]

    for (const input of vectors) {
      const expected = createHash('sha256').update(input, 'utf8').digest('hex')
      expect(hashContent(input)).toBe(expected)
    }
  })

  it('produces identical digests across scratch buffer reuse and >64 KiB allocations', () => {
    const expectedAbc = createHash('sha256').update('abc', 'utf8').digest('hex')
    expect(hashContent('abc')).toBe(expectedAbc)

    const medium = 'x'.repeat(5000)
    expect(hashContent(medium)).toBe(createHash('sha256').update(medium, 'utf8').digest('hex'))
    expect(hashContent('abc')).toBe(expectedAbc)

    const large = 'y'.repeat(80000)
    expect(hashContent(large)).toBe(createHash('sha256').update(large, 'utf8').digest('hex'))
    expect(hashContent('abc')).toBe(expectedAbc)
  })

  it('exposes a lazy enumerable hash getter on Block that preserves spread compatibility', () => {
    const md = ['```mermaid', 'graph TD', '  A --> B', '```'].join('\n')
    const [block] = findBlocks(md)

    const descriptor = Object.getOwnPropertyDescriptor(block, 'hash')
    expect(descriptor?.get).toBeTypeOf('function')
    expect(descriptor?.enumerable).toBe(true)

    const expected = hashContent(block.content)
    expect(block.hash).toBe(expected)
    expect(block.hash).toBe(expected)
    expect({ ...block }.hash).toBe(block.hash)
  })

  it('re-evaluates the line that exits an unclosed blockquote fence', () => {
    const md = ['> ```mermaid', '> graph TD', '```mermaid', 'graph LR', '```'].join('\n')
    const blocks = findBlocks(md)

    expect(blocks).toHaveLength(1)
    expect(blocks[0].prefix).toBe('')
    expect(blocks[0].content).toBe('graph LR')
  })

  it('round-trips list-item inline opening fences and ignores 4-space indented closing fences', () => {
    const listMd = '1. Step\n2. ```mermaid\n   graph TD\n     A --> B\n   ```\n3. Next\n'
    const listBlocks = findBlocks(listMd)

    expect(listBlocks).toHaveLength(1)
    expect(listBlocks[0].prefix).toBe('   ')
    expect(listBlocks[0].content).toBe('graph TD\n  A --> B')

    const updated = replaceBlock(listMd, listBlocks[0], 'flowchart LR\n  C --> D')
    expect(updated).toBe('1. Step\n2. ```mermaid\n   flowchart LR\n     C --> D\n   ```\n3. Next\n')
    expect(findBlocks(updated)[0].content).toBe('flowchart LR\n  C --> D')

    const indentedMd = ['```mermaid', 'graph TD', '    ```', '  A --> B', '```'].join('\n')
    const indentedBlocks = findBlocks(indentedMd)
    expect(indentedBlocks).toHaveLength(1)
    expect(indentedBlocks[0].content).toBe('graph TD\n    ```\n  A --> B')
  })
})
