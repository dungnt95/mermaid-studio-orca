import { describe, expect, it } from 'vitest'
import {
  findEngineSnapshot,
  MAX_ENGINE_SNAPSHOTS,
  minimalChange,
  pushEngineSnapshots,
  type EngineSnapshot
} from './engineLayout'
import { withFrontmatterLayout } from '../components/frontmatter'

describe('withFrontmatterLayout', () => {
  const doc = (engine: string): string =>
    `---\nconfig:\n  theme: dark\n  layout: ${engine}\n---\nflowchart TD\n  A --> B\n`

  it('rewrites an existing config.layout value', () => {
    expect(withFrontmatterLayout(doc('dagre'), 'elk')).toBe(doc('elk'))
    expect(withFrontmatterLayout(doc('elk'), 'dagre')).toBe(doc('dagre'))
    expect(withFrontmatterLayout(doc('layered'), 'elk')).toBe(doc('elk'))
    expect(withFrontmatterLayout(doc('compass'), 'dagre')).toBe(doc('dagre'))
    expect(withFrontmatterLayout(doc('elk'), 'compass')).toBe(doc('compass'))
  })

  it('leaves texts without a frontmatter layout untouched', () => {
    const plain = 'flowchart TD\n  A --> B\n'
    expect(withFrontmatterLayout(plain, 'elk')).toBe(plain)
    expect(withFrontmatterLayout(doc('elk'), 'elk')).toBe(doc('elk'))
  })

  it('changes only config.layout, not a nested layout earlier in the file', () => {
    const text =
      "---\r\nconfig:\r\n  flowchart:\r\n    layout: elk\r\n  layout: 'compass' # keep\r\n---\r\narchitecture\r\n"
    expect(withFrontmatterLayout(text, 'elk')).toBe(text.replace("'compass'", "'elk'"))
  })
  it('preserves CRLF line endings', () => {
    const crlf = doc('dagre').replace(/\n/g, '\r\n')
    expect(withFrontmatterLayout(crlf, 'elk')).toBe(doc('elk').replace(/\n/g, '\r\n'))
  })
})

describe('minimalChange', () => {
  it('returns null for equal texts and the smallest replacement otherwise', () => {
    expect(minimalChange('abc', 'abc')).toBeNull()
    const change = minimalChange('layout: dagre\nX', 'layout: elk\nX')!
    const applied =
      'layout: dagre\nX'.slice(0, change.from) + change.insert + 'layout: dagre\nX'.slice(change.to)
    expect(applied).toBe('layout: elk\nX')
  })
})

describe('engine snapshots (undo restores the engine)', () => {
  const at = (x: number): EngineSnapshot['positions'] => ({ A: { x, y: 0 } })

  it('finds the newest snapshot with equal positions', () => {
    const list: EngineSnapshot[] = []
    pushEngineSnapshots(
      list,
      { positions: at(1), engine: 'dagre' },
      { positions: at(2), engine: 'elk' }
    )
    expect(findEngineSnapshot(list, at(1))?.engine).toBe('dagre')
    expect(findEngineSnapshot(list, at(2))?.engine).toBe('elk')
    expect(findEngineSnapshot(list, at(3))).toBeUndefined()
    pushEngineSnapshots(list, { positions: at(2), engine: 'dagre' })
    expect(findEngineSnapshot(list, at(2))?.engine).toBe('dagre')
  })

  it('bounds the list', () => {
    const list: EngineSnapshot[] = []
    for (let i = 0; i < MAX_ENGINE_SNAPSHOTS + 5; i++) {
      pushEngineSnapshots(list, { positions: at(i), engine: 'dagre' })
    }
    expect(list).toHaveLength(MAX_ENGINE_SNAPSHOTS)
    expect(findEngineSnapshot(list, at(0))).toBeUndefined()
  })
})
