import type { FlowModel } from './model'

/** Every node id and nested subgraph id inside `subgraphId` (the subgraph itself excluded). */
function collectInside(
  model: FlowModel,
  subgraphId: string
): { nodes: Set<string>; subgraphs: Set<string> } {
  const byId = new Map(model.subgraphs.map((sg) => [sg.id, sg]))
  const nodes = new Set<string>()
  const subgraphs = new Set<string>()
  const visit = (id: string): void => {
    for (const member of byId.get(id)?.memberIds ?? []) {
      if (byId.has(member)) {
        if (subgraphs.has(member) || member === subgraphId) continue
        subgraphs.add(member)
        visit(member)
      } else {
        nodes.add(member)
      }
    }
  }
  visit(subgraphId)
  return { nodes, subgraphs }
}

/**
 * Mermaid ignores a subgraph's own `direction` as soon as any node inside it is linked to a node
 * outside it (the subgraph then inherits the parent direction). Edges that end on the subgraph
 * itself or on one of its nested subgraphs stay internal and do not trigger the rule.
 */
export function isSubgraphDirectionIgnored(model: FlowModel, subgraphId: string): boolean {
  const inside = collectInside(model, subgraphId)
  const isInside = (id: string): boolean =>
    id === subgraphId || inside.nodes.has(id) || inside.subgraphs.has(id)
  for (const edge of model.edges) {
    const fromIn = inside.nodes.has(edge.from)
    const toIn = inside.nodes.has(edge.to)
    if (fromIn === toIn) continue
    if (!isInside(fromIn ? edge.to : edge.from)) return true
  }
  return false
}

/** Subgraphs containing `nodeId`, innermost first. */
function enclosingSubgraphs(model: FlowModel, nodeId: string): FlowModel['subgraphs'] {
  const innermost = (
    memberId: string,
    exclude: Set<string>
  ): FlowModel['subgraphs'][number] | undefined =>
    model.subgraphs
      .filter((sg) => !exclude.has(sg.id) && sg.memberIds.includes(memberId))
      .sort((a, b) => b.startStmtIndex - a.startStmtIndex)[0]
  const chain: FlowModel['subgraphs'] = []
  const seen = new Set<string>()
  let current = innermost(nodeId, seen)
  while (current) {
    seen.add(current.id)
    chain.push(current)
    current = innermost(current.id, seen)
  }
  return chain
}

/**
 * Direction that actually governs `nodeId` in Mermaid's rendering: the innermost enclosing
 * subgraph whose `direction` is set and not ignored, else the diagram's direction.
 */
export function effectiveNodeDirection(model: FlowModel, nodeId: string): string | undefined {
  for (const sg of enclosingSubgraphs(model, nodeId)) {
    if (sg.direction && !isSubgraphDirectionIgnored(model, sg.id)) return sg.direction
  }
  return model.direction
}
