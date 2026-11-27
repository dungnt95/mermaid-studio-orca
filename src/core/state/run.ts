import { applyPatches, type Patch } from '../patch'
import type { StateOpResult } from './edit'
import { verifyStateOp } from './gate'
import { parseStateDiagram, type StateModel } from './model'

export type StateOpFn<A> = (m: StateModel, args: A) => StateOpResult

export type RunStateOpOutcome =
  | { ok: true; patches: Patch[]; nextText: string; selection?: { states: string[] } }
  | { ok: false; error: string }

/** Runs a pure op against `text` and verifies the result with Mermaid before anything is dispatched. */
export async function runStateOp<A>(
  text: string,
  op: StateOpFn<A>,
  args: A
): Promise<RunStateOpOutcome> {
  const model = parseStateDiagram(text)
  if (model.error) return { ok: false, error: model.error }
  let res: StateOpResult
  try {
    res = op(model, args)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  if (!res.ok) return { ok: false, error: res.reason }
  let nextText: string
  try {
    nextText = applyPatches(text, res.patches)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  if (nextText === text) return { ok: true, patches: [], nextText, selection: res.selection }
  const check = await verifyStateOp(text, nextText, res.expect)
  if (!check.ok) return { ok: false, error: check.diffs.join('; ') }
  return { ok: true, patches: res.patches, nextText, selection: res.selection }
}
