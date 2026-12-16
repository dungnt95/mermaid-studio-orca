import type { EdgeConnectorToken, NodeToken, Statement, TextRange } from './splitter'

export interface NodeShapeToken {
  shape: string
  range: TextRange
  openBracketRange?: TextRange
  closeBracketRange?: TextRange
  source: 'bracket' | 'metadata'
}

export interface NodeDeclarationRef {
  stmtIndex: number
  token: NodeToken
  idRange: TextRange
  labelRange?: TextRange
  shapeToken?: NodeShapeToken
  classRange?: TextRange
  metadataRange?: TextRange
}

export interface NodeModel {
  id: string
  declarations: NodeDeclarationRef[]
  label: string
  shape: string
  classes: string[]
}

export interface EdgeModel {
  index: number
  from: string
  to: string
  stmtIndex: number
  segmentIndex: number
  connector: EdgeConnectorToken
  label?: string
  labelRange?: TextRange
  id?: string
  animate?: boolean
  animation?: 'fast' | 'slow'
  curve?: string
  metaStmtIndex?: number
  metaRange?: TextRange
  metaEntries?: Record<string, string>
}

export interface SubgraphModel {
  id: string
  title: string
  titleRange?: TextRange
  idRange?: TextRange
  memberIds: string[]
  startStmtIndex: number
  endStmtIndex?: number
  direction?: string
}

export interface ClassDefModel {
  name: string
  styles: string
  stmtIndex: number
  nameRange?: TextRange
  stylesRange: TextRange
}

export interface ClassAssignmentModel {
  stmtIndex: number
  nodeIds: string[]
  nodeIdRanges: TextRange[]
  className: string
  classNameRange: TextRange
}

export interface StyleModel {
  stmtIndex: number
  targetId: string
  targetIdRange: TextRange
  styles: string
  stylesRange: TextRange
}

export interface LinkStyleModel {
  stmtIndex: number
  isDefault: boolean
  indices: number[]
  targetRange: TextRange
  interpolate?: string
  interpolateRange?: TextRange
  styles?: string
  stylesRange?: TextRange
}

export interface FlowModel {
  direction?: string
  headerRange?: TextRange
  headerDirectionRange?: TextRange
  headerStmtIndex?: number
  nodes: Map<string, NodeModel>
  edges: EdgeModel[]
  subgraphs: SubgraphModel[]
  classDefs: Map<string, ClassDefModel>
  classAssignments: ClassAssignmentModel[]
  styles: StyleModel[]
  linkStyles: LinkStyleModel[]
}

interface PendingSubgraph {
  id?: string
  title: string
  titleRange?: TextRange
  idRange?: TextRange
  memberIds: string[]
  memberSet: Set<string>
  startStmtIndex: number
  direction?: string
}

function buildShapeToken(token: NodeToken): NodeShapeToken | undefined {
  if (token.metadata?.shape !== undefined) {
    return {
      shape: token.metadata.shape,
      range: token.metadata.shapeRange ?? token.metadata.range,
      source: 'metadata'
    }
  }
  if (token.shape !== undefined && token.shapeRange !== undefined) {
    return {
      shape: token.shape,
      range: token.shapeRange,
      openBracketRange: token.openBracketRange,
      closeBracketRange: token.closeBracketRange,
      source: 'bracket'
    }
  }
  return undefined
}

export function buildModel(statements: readonly Statement[]): FlowModel {
  const nodes = new Map<string, NodeModel>()
  const edges: EdgeModel[] = []
  const subgraphs: SubgraphModel[] = []
  const classDefs = new Map<string, ClassDefModel>()
  const classAssignments: ClassAssignmentModel[] = []
  const styles: StyleModel[] = []
  const linkStyles: LinkStyleModel[] = []

  const edgeIds = new Set<string>()
  const edgeById = new Map<string, EdgeModel>()
  const subgraphStack: PendingSubgraph[] = []
  // Tracks member IDs already owned by earlier closed subgraphs (matching Mermaid FlowDB.makeUniq)
  const claimedMembers = new Set<string>()
  let subCount = 0

  let direction: string | undefined
  let headerRange: TextRange | undefined
  let headerDirectionRange: TextRange | undefined
  let headerStmtIndex: number | undefined

  const addSubgraphMember = (memberId: string): void => {
    const active = subgraphStack[subgraphStack.length - 1]
    if (active && !active.memberSet.has(memberId)) {
      active.memberSet.add(memberId)
      active.memberIds.push(memberId)
    }
  }

  const claimUniqueMembers = (rawMembers: readonly string[], selfId: string): string[] => {
    const kept: string[] = []
    for (const m of rawMembers) {
      if (m === selfId || claimedMembers.has(m)) continue
      claimedMembers.add(m)
      kept.push(m)
    }
    return kept
  }

  const finalizeSubgraph = (closed: PendingSubgraph, endStmtIndex?: number): void => {
    const resolvedId = closed.id ?? `subGraph${subCount}`
    subCount++
    const resolvedTitle = closed.title || resolvedId
    // Do not add resolvedId itself to claimedMembers here so an enclosing parent can still claim it
    const filteredMembers = claimUniqueMembers(closed.memberIds, resolvedId)
    const existing = subgraphs.find((sg) => sg.id === resolvedId)
    if (existing) {
      for (const m of filteredMembers) {
        if (!existing.memberIds.includes(m)) {
          existing.memberIds.push(m)
        }
      }
      existing.endStmtIndex = endStmtIndex
      if (closed.direction !== undefined) {
        existing.direction = closed.direction
      }
    } else {
      subgraphs.push({
        id: resolvedId,
        title: resolvedTitle,
        titleRange: closed.titleRange,
        idRange: closed.idRange,
        memberIds: filteredMembers,
        startStmtIndex: closed.startStmtIndex,
        endStmtIndex,
        direction: closed.direction
      })
    }
    addSubgraphMember(resolvedId)
  }

  const ensureNode = (token: NodeToken, stmtIndex: number): void => {
    // In flowDb.ts, `if (edge)` returns early even without metadata, whereas `if (subGraph && doc)` only
    // guards the metadata step (after `vertex: idString` already created the vertex).
    if (edgeIds.has(token.id)) {
      return
    }

    let node = nodes.get(token.id)
    if (!node) {
      node = {
        id: token.id,
        declarations: [],
        label: token.id,
        shape: 'default',
        classes: []
      }
      nodes.set(token.id, node)
    }

    node.declarations.push({
      stmtIndex,
      token,
      idRange: token.idRange,
      labelRange: token.labelRange,
      shapeToken: buildShapeToken(token),
      classRange: token.classRange,
      metadataRange: token.metadataRange
    })

    if (token.label !== undefined) node.label = token.label
    if (token.shape !== undefined) node.shape = token.shape
    if (token.metadata?.shape !== undefined) node.shape = token.metadata.shape
    if (token.metadata?.label !== undefined) node.label = token.metadata.label
    if (token.className !== undefined) node.classes.push(token.className)

    addSubgraphMember(token.id)
  }

  for (let stmtIndex = 0; stmtIndex < statements.length; stmtIndex++) {
    const stmt = statements[stmtIndex]

    switch (stmt.kind) {
      case 'header': {
        if (headerStmtIndex === undefined) {
          headerStmtIndex = stmtIndex
          headerRange = { start: stmt.bodyStart, end: stmt.bodyEnd }
          headerDirectionRange = stmt.directionRange
          direction = stmt.direction ?? 'TB'
        }
        break
      }
      case 'subgraphStart': {
        subgraphStack.push({
          id: stmt.id,
          title: stmt.title ?? stmt.id ?? '',
          titleRange: stmt.titleRange,
          idRange: stmt.idRange,
          memberIds: [],
          memberSet: new Set(),
          startStmtIndex: stmtIndex
        })
        break
      }
      case 'subgraphEnd': {
        const closed = subgraphStack.pop()
        if (closed) {
          finalizeSubgraph(closed, stmtIndex)
        }
        break
      }
      case 'direction': {
        const active = subgraphStack[subgraphStack.length - 1]
        if (active) {
          active.direction = stmt.directionToken
        }
        break
      }
      case 'classDef': {
        for (let i = 0; i < stmt.names.length; i++) {
          const name = stmt.names[i]
          if (name) {
            classDefs.set(name, {
              name,
              styles: stmt.styles,
              stmtIndex,
              nameRange: stmt.nameRanges[i],
              stylesRange: stmt.stylesRange
            })
          }
        }
        break
      }
      case 'class': {
        if (stmt.nodeIds.length > 0 && stmt.className) {
          classAssignments.push({
            stmtIndex,
            nodeIds: stmt.nodeIds,
            nodeIdRanges: stmt.nodeIdRanges,
            className: stmt.className,
            classNameRange: stmt.classNameRange
          })
          for (const id of stmt.nodeIds) {
            const node = nodes.get(id)
            if (node) {
              node.classes.push(stmt.className)
            }
          }
        }
        break
      }
      case 'style': {
        if (stmt.targetId) {
          styles.push({
            stmtIndex,
            targetId: stmt.targetId,
            targetIdRange: stmt.targetIdRange,
            styles: stmt.styles,
            stylesRange: stmt.stylesRange
          })
          if (!nodes.has(stmt.targetId)) {
            nodes.set(stmt.targetId, {
              id: stmt.targetId,
              declarations: [],
              label: stmt.targetId,
              shape: 'default',
              classes: []
            })
          }
        }
        break
      }
      case 'linkStyle': {
        linkStyles.push({
          stmtIndex,
          isDefault: stmt.isDefault,
          indices: stmt.indices,
          targetRange: stmt.targetRange,
          interpolate: stmt.interpolate,
          interpolateRange: stmt.interpolateRange,
          styles: stmt.styles,
          stylesRange: stmt.stylesRange
        })
        break
      }
      case 'click': {
        for (const id of stmt.nodeIds) {
          const node = nodes.get(id)
          if (node) {
            node.classes.push('clickable')
          }
        }
        break
      }
      case 'nodeDecl': {
        for (const token of stmt.nodes) {
          if (edgeIds.has(token.id)) {
            const edge = edgeById.get(token.id)
            const md = token.metadata
            if (edge && md) {
              edge.metaStmtIndex = stmtIndex
              edge.metaRange = md.range
              edge.metaEntries = { ...(edge.metaEntries ?? {}), ...md.entries }
              if (md.entries.animate === 'true') edge.animate = true
              else if (md.entries.animate === 'false') edge.animate = false
              if (md.entries.animation === 'fast' || md.entries.animation === 'slow') {
                edge.animation = md.entries.animation
              }
              if (md.entries.curve !== undefined) {
                edge.curve = md.entries.curve
              }
            }
            continue
          }
          ensureNode(token, stmtIndex)
        }
        break
      }
      case 'edgeChain': {
        for (const group of stmt.groups) {
          for (const token of group) {
            ensureNode(token, stmtIndex)
          }
        }
        for (const seg of stmt.segments) {
          for (const fromToken of seg.fromGroup) {
            for (const toToken of seg.toGroup) {
              const isLastStart = fromToken === seg.fromGroup[seg.fromGroup.length - 1]
              const isFirstEnd = toToken === seg.toGroup[0]
              const edgeId =
                isLastStart && isFirstEnd && seg.connector.edgeId ? seg.connector.edgeId : undefined
              if (edgeId) edgeIds.add(edgeId)
              const edgeModel: EdgeModel = {
                index: edges.length,
                from: fromToken.id,
                to: toToken.id,
                stmtIndex,
                segmentIndex: seg.segmentIndex,
                connector: seg.connector,
                label: seg.label,
                labelRange: seg.labelRange,
                id: edgeId
              }
              if (edgeId) edgeById.set(edgeId, edgeModel)
              edges.push(edgeModel)
            }
          }
        }
        break
      }
      default:
        break
    }
  }

  // Flush any unclosed subgraphs at EOF
  while (subgraphStack.length > 0) {
    const unclosed = subgraphStack.pop()!
    finalizeSubgraph(unclosed, undefined)
  }

  return {
    direction,
    headerRange,
    headerDirectionRange,
    headerStmtIndex,
    nodes,
    edges,
    subgraphs,
    classDefs,
    classAssignments,
    styles,
    linkStyles
  }
}
