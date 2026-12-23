import { applyPatches, type Patch } from '../patch'
import { verifyMindmapOp, type MindmapTree } from './gate'
import { parseMindmap, type MindmapModel } from './model'
import type { MindmapOpResult } from './ops'

export type RunMindmapOutcome =
  | { ok: true; patches: Patch[]; nextText: string; select?: number }
  | { ok: false; error: string; noop?: true }

/**
 * Parses `text`, runs the op, applies it in memory and verifies the result with Mermaid's own
 * parser/db. Never touches the editor: callers dispatch `patches` themselves.
 */
export async function runMindmapOp(
  text: string,
  op: (model: MindmapModel) => MindmapOpResult,
  beforeTree?: MindmapTree | null
): Promise<RunMindmapOutcome> {
  const parsed = parseMindmap(text)
  if (!parsed.ok) return { ok: false, error: parsed.reason }
  let result: MindmapOpResult
  try {
    result = op(parsed.model)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  if (!result.ok)
    return { ok: false, error: result.reason, ...(result.noop ? { noop: true as const } : {}) }
  const nextText = applyPatches(text, result.patches)
  const before =
    beforeTree !== undefined ? beforeTree : parsed.model.nodes.length === 0 ? null : text
  const gate = await verifyMindmapOp(before, nextText, result.expect)
  if (!gate.ok) return { ok: false, error: gate.error }
  return { ok: true, patches: result.patches, nextText, select: result.select }
}
