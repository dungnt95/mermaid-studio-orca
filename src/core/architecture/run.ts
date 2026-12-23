import { applyPatches, type Patch } from '../patch'
import { verifyArchOp } from './gate'
import { parseArchitecture, type ArchModel } from './model'
import type { ArchOpResult } from './ops'

export type ArchOpFn<A> = (model: ArchModel, args: A) => ArchOpResult
export type RunArchOpOutcome =
  | { ok: true; patches: Patch[]; nextText: string; selection?: { ids: string[] } }
  | { ok: false; error: string }
export async function runArchOp<A>(
  text: string,
  op: ArchOpFn<A>,
  args: A
): Promise<RunArchOpOutcome> {
  try {
    const model = parseArchitecture(text)
    if (model.error) return { ok: false, error: model.error }
    const result = op(model, args)
    if (!result.ok) return { ok: false, error: result.reason }
    const nextText = applyPatches(text, result.patches)
    const check = await verifyArchOp(model, nextText, result.expect)
    if (!check.ok) return { ok: false, error: check.diffs.join('; ') }
    return { ok: true, patches: result.patches, nextText, selection: result.selection }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
