export type { EdgeKind, NodeShape, OpContext, OpResult } from './types'

export {
  addNode,
  assignClass,
  renameLabel,
  setDirection,
  setShape,
  type FlowDirection
} from './node'

export { deleteNode } from './node-delete'

export { connect, deleteEdge, setEdgeKind, setEdgeLabel } from './edge'

export {
  deleteClassDef,
  setEdgeStyle,
  setNodeStyle,
  upsertClassDef,
  KNOWN_STYLE_KEYS,
  type KnownStyleKey,
  type NodeStyleProps,
  type StyleProps
} from './style'

export {
  createSubgraph,
  moveToSubgraph,
  renameSubgraph,
  setSubgraphDirection,
  ungroupSubgraph
} from './subgraph'

export { moveStatement, type MoveDirection } from './move'

export { duplicateNode } from './duplicate'

export {
  getNodeLink,
  LINK_TARGETS,
  nodeLinkBlockReason,
  removeNodeLink,
  setNodeLink,
  validateLinkUrl,
  type LinkTarget,
  type NodeLinkInfo,
  type UrlCheck
} from './link'

export {
  EDGE_CURVES,
  getEdgeAppearance,
  setEdgeArrow,
  setEdgeLine,
  setEdgeMeta,
  type EdgeAppearance,
  type EdgeCurve,
  type EdgeHead,
  type EdgeLine
} from './edge-style'

export { countCustomColourNodes, resetColors } from './resetColors'
