import type { ArchitectureParseResult } from '@mermaid-js/diagram-architecture/language'
import { prepareMermaid } from '../mermaidPrepare'
import { parseArchitecture, type ArchModel } from './model'

export interface ArchSnapshot {
  items: Array<{ id: string; kind: string; title?: string; icon?: string; parent?: string }>
  edges: Array<{
    from: string
    to: string
    fromSide: string
    toSide: string
    arrow: string
    fromGroup: boolean
    toGroup: boolean
    label?: string
  }>
  alignments: Array<{ direction: string; members: string[] }>
  otherStatements: string[]
}
export type ArchExpectation = (snapshot: ArchSnapshot) => void
export function snapshot(model: ArchModel): ArchSnapshot {
  return {
    items: [...model.items.values()]
      .map(({ id, kind, title, icon, parent }) => ({ id, kind, title, icon, parent }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    edges: model.edges.map(({ from, to, fromSide, toSide, arrow, fromGroup, toGroup, label }) => ({
      from,
      to,
      fromSide,
      toSide,
      arrow,
      fromGroup: !!fromGroup,
      toGroup: !!toGroup,
      label
    })),
    alignments: model.alignments.map((a) => ({ direction: a.direction, members: a.members })),
    otherStatements: model.otherStatements
  }
}

/** Use the AST from the actual renderer pipeline, including frontmatter and directives. */
async function prepareSnapshot(text: string): Promise<ArchSnapshot> {
  const prepared = await prepareMermaid(text)
  if (prepared.diagramType !== 'architecture') throw new Error('Not an architecture diagram')
  const model = parseArchitecture(text, prepared.parse as ArchitectureParseResult)
  if (model.error) throw new Error(model.error)
  return snapshot(model)
}

export async function compareModel(model: ArchModel): Promise<{ ok: boolean; diffs: string[] }> {
  if (model.error) return { ok: false, diffs: [model.error] }
  try {
    const actual = await prepareSnapshot(model.text)
    if (JSON.stringify(snapshot(model)) !== JSON.stringify(actual))
      return { ok: false, diffs: ['Architecture model differs from Mermaid'] }
    return { ok: true, diffs: [] }
  } catch (error) {
    return { ok: false, diffs: [error instanceof Error ? error.message : String(error)] }
  }
}

export async function verifyArchOp(
  before: ArchModel,
  after: string,
  expect: ArchExpectation
): Promise<{ ok: boolean; diffs: string[] }> {
  const beforeCheck = await compareModel(before)
  if (!beforeCheck.ok) return beforeCheck
  let actual: ArchSnapshot
  try {
    actual = await prepareSnapshot(after)
  } catch (error) {
    return { ok: false, diffs: [error instanceof Error ? error.message : String(error)] }
  }
  const expected = snapshot(before)
  expect(expected)
  expected.items.sort((a, b) => a.id.localeCompare(b.id))
  const canonical = (value: ArchSnapshot): string =>
    JSON.stringify(value, (_key, v: unknown) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v
      return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
    })
  if (canonical(expected) !== canonical(actual))
    return { ok: false, diffs: ['Architecture operation changed unexpected structure'] }
  return { ok: true, diffs: [] }
}
