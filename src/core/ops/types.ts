import type { FlowModel, OpExpectation, Statement } from '../flow'
import type { Patch } from '../patch'

/** Parsed view of one diagram text, shared by every op. */
export interface OpContext {
  text: string
  statements: Statement[]
  model: FlowModel
}

/**
 * Every op is a pure function `(ctx, args) => OpResult`.
 * - `patches` are non-overlapping, relative to `ctx.text`, minimal (untouched
 *   statements stay byte-identical); dispatched as ONE CodeMirror transaction.
 * - `expectation` is the declarative db delta checked by `verifyOp` (the gate);
 *   the caller rejects the op when verification fails.
 * - `selection` tells the canvas which source ids to select afterwards.
 */
export type OpResult =
  | {
      ok: true
      patches: Patch[]
      expectation: OpExpectation
      selection?: { nodes?: string[]; edges?: number[] }
    }
  | { ok: false; reason: string }

export type EdgeKind =
  | 'arrow' // -->
  | 'open' // ---
  | 'dotted-arrow' // -.->
  | 'dotted' // -.-
  | 'thick-arrow' // ==>
  | 'thick' // ===
  | 'circle' // --o
  | 'cross' // --x
  | 'bidirectional' // <-->
  | 'invisible' // ~~~

export type NodeShape =
  | 'rect' // A[..]
  | 'round' // A(..)
  | 'stadium' // A([..])
  | 'subroutine' // A[[..]]
  | 'cylinder' // A[(..)]
  | 'circle' // A((..))
  | 'double-circle' // A(((..)))
  | 'diamond' // A{..}
  | 'hexagon' // A{{..}}
  | 'parallelogram' // A[/../]
  | 'parallelogram-alt' // A[\..\]
  | 'trapezoid' // A[/..\]
  | 'trapezoid-alt' // A[\../]
  | 'asymmetric' // A>..]
