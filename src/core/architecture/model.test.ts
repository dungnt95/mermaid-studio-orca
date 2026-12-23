import { describe, expect, it } from 'vitest'
import { parseArchitecture } from './model'

describe('architecture model', () => {
  it('tracks exact ranges and semantic fields through CRLF and comments', () => {
    const text =
      'architecture-beta\r\ngroup g(cloud)[Group]\r\ngroup h\r\nservice a(logos:aws-lambda)[API] in g %% comment\r\njunction j in h\r\na{group}:R <-[hello]-> L:j{group}\r\n'
    const model = parseArchitecture(text)
    expect(model.error).toBeFalsy()
    const item = model.items.get('a')!
    expect(item).toMatchObject({
      kind: 'service',
      icon: 'logos:aws-lambda',
      title: 'API',
      parent: 'g'
    })
    expect(text.slice(item.stmtRange.from, item.stmtRange.to)).toBe(
      'service a(logos:aws-lambda)[API] in g'
    )
    expect(text.slice(item.iconRange!.from, item.iconRange!.to)).toBe('(logos:aws-lambda)')
    expect(model.edges[0]).toMatchObject({
      from: 'a',
      to: 'j',
      arrow: '<-->',
      fromGroup: true,
      toGroup: true,
      label: 'hello'
    })
    expect(text.slice(model.edges[0].arrowRange.from, model.edges[0].arrowRange.to)).toBe(
      ' <-[hello]-> '
    )
  })
  it('reports semantic errors rather than inventing missing nodes', () => {
    expect(parseArchitecture('architecture\nservice a in missing\n').error).toBeTruthy()
  })
})
