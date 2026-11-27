export {
  bbox,
  computeAnchorPanDelta,
  edgeMidpoint,
  locate,
  projectBoxWithPanzoom,
  sampleEdgePathPoints,
  unprojectBoxFromPanzoom,
  type Box,
  type FlowDbLike,
  type FlowEdgeLike,
  type FlowSubGraphLike,
  type FlowVertexLike,
  type LayoutEdgeLike,
  type LayoutNodeLike,
  type LocateResult,
  type PanzoomTransform,
  type UnlocatedItem
} from './adapter'

export {
  buildOpContext,
  dispatchPatches,
  runOp,
  type CanvasOps,
  type CanvasSelectionTarget,
  type OpFn,
  type RunOpOptions,
  type RunOpOutcome
} from './opRunner'

export { Overlay, type OverlayProps } from './Overlay'

export {
  EMPTY_SELECTION,
  canvasHighlightExtension,
  canvasHighlightField,
  dispatchCanvasHighlight,
  normalizeSelection,
  rangeToSelection,
  selectionToRanges,
  selectionsEqual,
  setCanvasHighlightedRanges,
  type CanvasSelection,
  type SourceRange
} from './selection'

export {
  DIRECTIONS,
  EDGE_KINDS,
  edgeConnectorToKind,
  normalizeNodeShape,
  parseClassDefColors,
  type ClassDefColors
} from './shapeMeta'

export { EdgeKindIcon } from './shapes'

export {
  MANUAL_GRID_SIZE,
  clonePositions,
  createPositionHistory,
  intersectBoxBoundary,
  positionsEqual,
  pushPositionSnapshot,
  redoPositionSnapshot,
  snapToGrid,
  undoPositionSnapshot,
  updateSidecarMode,
  updateSidecarPositions,
  updateSidecarRemovedNodes,
  updateSidecarRenamedNode,
  type PositionHistoryStack
} from './manualLayout'
