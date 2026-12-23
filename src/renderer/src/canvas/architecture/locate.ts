import type { ArchModel } from '../../../../core/architecture'

export interface ArchitectureLocation {
  items: Map<string, Element>
  edges: Map<number, Element>
}

/** Match Mermaid v13's stable architecture AST ids without CSS-escaping user ids. */
export function locateArchitecture(svg: SVGSVGElement, model: ArchModel): ArchitectureLocation {
  const ast = new Map<string, Element[]>()
  for (const el of svg.querySelectorAll('[data-ast]')) {
    if (el.closest('defs')) continue
    const id = el.getAttribute('data-ast')
    if (!id) continue
    const entries = ast.get(id) ?? []
    entries.push(el)
    ast.set(id, entries)
  }
  const items = new Map<string, Element>()
  for (const item of model.items.values()) {
    const el = ast.get(`${item.kind}:${item.id}`)?.[0]
    if (el) items.set(item.id, el)
  }
  const edges = new Map<number, Element>()
  const counts = new Map<string, number>()
  model.edges.forEach((edge, index) => {
    const id = `edge:${edge.from}->${edge.to}`
    const count = counts.get(id) ?? 0
    counts.set(id, count + 1)
    const el = ast.get(count ? `${id}@${count + 1}` : id)?.[0]
    if (el) edges.set(index, el.matches('path') ? el : (el.querySelector('path') ?? el))
  })
  return { items, edges }
}
