import type { Patch } from '../patch'
import { applyPatches } from '../patch'
import { verifySeqOp } from './gate'
import { buildSeqModel, type SeqModel } from './model'
import type { SeqOpResult, SeqSelection } from './ops'

export type RunSeqOutcome =
  | { ok: true; patches: Patch[]; nextText: string; selection?: SeqSelection }
  | { ok: false; error: string }

/**
 * Builds the model, runs the pure op, applies its patches in memory and verifies the result
 * with Mermaid before anything is dispatched to the editor.
 */
export async function runSeqOp<A>(
  text: string,
  op: (model: SeqModel, args: A) => SeqOpResult,
  args: A
): Promise<RunSeqOutcome> {
  let result: SeqOpResult
  try {
    result = op(buildSeqModel(text), args)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  if (!result.ok) return { ok: false, error: result.reason }
  if (result.patches.length === 0) {
    return { ok: true, patches: [], nextText: text, selection: result.selection }
  }
  let nextText: string
  try {
    nextText = applyPatches(text, result.patches)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  const gate = await verifySeqOp(text, nextText, result.expect)
  if (!gate.ok) return { ok: false, error: gate.reason }
  return { ok: true, patches: result.patches, nextText, selection: result.selection }
}
