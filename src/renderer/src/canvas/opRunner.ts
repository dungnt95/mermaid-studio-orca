import { Transaction, type Annotation, type ChangeSpec, type StateEffect } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import {
  buildModel,
  splitStatements,
  verifyOp,
  type ExtractedFlowDb,
  type OpExpectation,
  type VerifyOpResult
} from '../../../core/flow'
import type {
  EdgeCurve,
  EdgeHead,
  EdgeLine,
  FlowDirection,
  LinkTarget,
  NodeStyleProps,
  StyleProps
} from '../../../core/ops'
import type { EdgeKind, OpContext, OpResult } from '../../../core/ops/types'
import { applyPatches, type Patch } from '../../../core/patch'

export type OpFn<TArgs> = (ctx: OpContext, args: TArgs) => OpResult

export interface CanvasSelectionTarget {
  nodes?: string[]
  edges?: number[]
}
export type { EdgeCurve, EdgeHead, EdgeLine }

export interface CanvasOps {
  renameLabel: OpFn<{ id: string; label: string }>
  addNode: OpFn<{ after?: string; shape?: string; label?: string }>
  deleteNode: OpFn<{ ids: string[] }>
  duplicateNode: OpFn<{ id: string }>
  setNodeLink: OpFn<{
    id: string
    url: string
    tooltip?: string | null
    target?: LinkTarget | null
  }>
  removeNodeLink: OpFn<{ id: string }>
  connect: OpFn<{ from: string; to: string; kind?: EdgeKind; label?: string }>
  deleteEdge: OpFn<{ index: number }>
  setEdgeKind: OpFn<{ index: number; kind: EdgeKind }>
  setEdgeLabel: OpFn<{ index: number; label: string | null }>
  setEdgeArrow: OpFn<{ index: number; head: EdgeHead; both: boolean }>
  setEdgeLine: OpFn<{ index: number; line: EdgeLine }>
  setEdgeMeta: OpFn<{
    index: number
    animate?: boolean | null
    animation?: 'fast' | 'slow' | null
    curve?: EdgeCurve | null
  }>
  setShape: OpFn<{ id: string; shape: string }>
  setDirection: OpFn<{ direction: FlowDirection }>
  assignClass: OpFn<{ ids: string[]; className: string | null }>
  upsertClassDef: OpFn<{ name: string; props: StyleProps }>
  deleteClassDef: OpFn<{ name: string }>
  setNodeStyle: OpFn<{ id: string; props: NodeStyleProps | null }>
  setEdgeStyle: OpFn<{ index: number; props: StyleProps | null }>
  createSubgraph: OpFn<{ ids: string[]; title?: string }>
  renameSubgraph: OpFn<{ id: string; title: string }>
  moveToSubgraph: OpFn<{ ids: string[]; subgraphId: string | null }>
  setSubgraphDirection: OpFn<{ id: string; direction: FlowDirection | null }>
  ungroupSubgraph: OpFn<{ id: string }>
  moveStatement?: OpFn<{ id: string; direction: 'up' | 'down' }>
  resetColors?: OpFn<void>
}

export interface RunOpOptions {
  /** Optional cached db snapshot of `text` to avoid parsing `before` twice. */
  beforeDb?: ExtractedFlowDb
  /** Optional verifier override (defaults to `verifyOp` from `core/flow`). */
  verify?: (
    before: string | ExtractedFlowDb,
    after: string | ExtractedFlowDb,
    expectation?: OpExpectation
  ) => Promise<VerifyOpResult>
}

export type RunOpOutcome =
  | {
      ok: true
      patches: Patch[]
      nextText: string
      selection?: CanvasSelectionTarget
    }
  | {
      ok: false
      error: string
    }

/** Builds a fresh `OpContext` from raw Mermaid diagram text. */
export function buildOpContext(text: string): OpContext {
  const statements = splitStatements(text)
  const model = buildModel(statements)
  return { text, statements, model }
}

/**
 * Executes a pure canvas op against `text`, applies its patches to an in-memory
 * copy, and runs the `verifyOp` db gate before returning `{ patches, selection }`
 * or `{ error }`.
 */
export async function runOp<TArgs>(
  text: string,
  opFn: OpFn<TArgs>,
  args: TArgs,
  options?: RunOpOptions
): Promise<RunOpOutcome> {
  let ctx: OpContext
  try {
    ctx = buildOpContext(text)
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }

  let opResult: OpResult
  try {
    opResult = opFn(ctx, args)
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }

  if (!opResult.ok) {
    return { ok: false, error: opResult.reason }
  }

  let nextText: string
  try {
    nextText = applyPatches(text, opResult.patches)
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }

  const verifier = options?.verify ?? verifyOp
  try {
    const check = await verifier(options?.beforeDb ?? text, nextText, opResult.expectation)
    if (!check.ok) {
      const detail = check.diffs.map((d) => d.detail).join('; ') || 'Verification gate rejected op'
      return { ok: false, error: detail }
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }

  return {
    ok: true,
    patches: opResult.patches,
    nextText,
    selection: opResult.selection
  }
}

/**
 * Dispatches non-overlapping `Patch[]` as ONE atomic CodeMirror transaction
 * tagged with `userEvent: 'canvas.op'` so undo/redo is shared with typing.
 */
export function dispatchPatches(
  view: EditorView,
  patches: readonly Patch[],
  options?: {
    scrollIntoView?: boolean
    expectedDoc?: string
    effects?: readonly StateEffect<unknown>[]
    annotations?: readonly Annotation<unknown>[]
  }
): boolean {
  if (options?.expectedDoc !== undefined && view.state.doc.toString() !== options.expectedDoc) {
    return false
  }
  const hasEffects = Boolean(options?.effects && options.effects.length > 0)
  if (patches.length === 0 && !hasEffects) return false

  const sorted = [...patches].sort((a, b) => a.from - b.from || a.to - b.to)
  const docLen = view.state.doc.length
  let cursor = 0
  const changes: ChangeSpec[] = []

  for (const p of sorted) {
    if (p.from < cursor || p.to < p.from || p.to > docLen) {
      return false
    }
    changes.push({ from: p.from, to: p.to, insert: p.insert })
    cursor = p.to
  }

  view.dispatch({
    changes,
    ...(hasEffects ? { effects: options!.effects } : {}),
    annotations: options?.annotations?.length
      ? [Transaction.userEvent.of('canvas.op'), ...options.annotations]
      : Transaction.userEvent.of('canvas.op'),
    scrollIntoView: options?.scrollIntoView ?? false
  })
  return true
}
