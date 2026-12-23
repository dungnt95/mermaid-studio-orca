import { describe, expect, it } from 'vitest'
import { compareModel, verifyArchOp } from './gate'
import { parseArchitecture } from './model'

describe('architecture gate', () => {
  it('compares production parsing before and after', async () => {
    expect((await compareModel(parseArchitecture('architecture\nservice a\n'))).ok).toBe(true)
    expect((await compareModel(parseArchitecture('architecture\nservice a in missing\n'))).ok).toBe(
      false
    )
  })
  it('rejects a stale model even when the text is valid', async () => {
    const model = parseArchitecture('architecture\nservice a\n')
    model.items.clear()
    expect((await compareModel(model)).ok).toBe(false)
  })
  it('rejects changes to document metadata', async () => {
    const before = 'architecture\ntitle First\nservice a\n'
    const after = 'architecture\ntitle Second\nservice a\n'
    expect((await verifyArchOp(parseArchitecture(before), after, () => {})).ok).toBe(false)
  })
  it('rejects an incidental change to the layout in frontmatter', async () => {
    const source = '---\nconfig:\n  layout: elk\n---\narchitecture\nservice a\n'
    const result = await verifyArchOp(
      parseArchitecture(source),
      source.replace('elk', 'compass'),
      () => {}
    )
    expect(result.ok).toBe(false)
  })
  it('rejects unintended structural changes', async () => {
    const result = await verifyArchOp(
      parseArchitecture('architecture\nservice a\n'),
      'architecture\nservice a\nservice b\n',
      () => {}
    )
    expect(result.ok).toBe(false)
  })
})
