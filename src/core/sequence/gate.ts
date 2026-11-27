import mermaid from 'mermaid'
import { normalizeLabel } from './labels'
import { buildSeqModel } from './model'
import {
  diffSnapshot,
  predictSnapshot,
  type SeqExpectation,
  type SeqSnapshot,
  type SnapMessage
} from './snapshot'

interface DbActor {
  name: string
  description?: string
  type?: string
}
interface DbMessage {
  type: number
  from?: string
  to?: string
  message?: unknown
  placement?: number
}
interface SequenceDbLike {
  getActors(): Map<string, DbActor>
  getMessages(): DbMessage[]
  LINETYPE: Record<string, number>
}

/** Parses `text` with Mermaid itself and returns its semantic snapshot (throws on a syntax error). */
export async function extractSeqSnapshot(text: string): Promise<SeqSnapshot> {
  const diag = await mermaid.mermaidAPI.getDiagramFromText(text)
  const db = diag.db as unknown as SequenceDbLike
  if (typeof db.getActors !== 'function' || typeof db.getMessages !== 'function') {
    throw new Error('Not a sequence diagram')
  }
  const names: Record<number, string> = {}
  for (const [name, value] of Object.entries(db.LINETYPE)) names[value] = name
  const actors = [...db.getActors().values()].map((a) => ({
    id: a.name,
    label: normalizeLabel(a.description ?? a.name),
    type: a.type
  }))
  const messages: SnapMessage[] = db.getMessages().map((m) => ({
    type: names[m.type],
    from: m.from,
    to: m.to,
    text: typeof m.message === 'string' ? normalizeLabel(m.message) : '',
    placement: m.placement === undefined ? undefined : String(m.placement)
  }))
  return { actors, messages }
}

export interface ModelCheck {
  ok: boolean
  detail?: string
}

/**
 * Checks that the lossless model of `text` agrees with Mermaid's own parse of it (actors,
 * order and every message). A mismatch means the canvas must not edit this diagram.
 */
export async function verifySeqModel(text: string): Promise<ModelCheck> {
  let actual: SeqSnapshot
  try {
    actual = await extractSeqSnapshot(text)
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message.split('\n')[0] : String(err) }
  }
  const predicted = predictSnapshot(buildSeqModel(text))
  const diff = diffSnapshot(predicted, actual)
  return diff ? { ok: false, detail: diff } : { ok: true }
}

/** First participant that is deactivated without being active (Mermaid fails to render this). */
export function activationProblem(snap: SeqSnapshot): string | null {
  const depth = new Map<string, number>()
  for (const m of snap.messages) {
    if (!m.from) continue
    if (m.type === 'ACTIVE_START') depth.set(m.from, (depth.get(m.from) ?? 0) + 1)
    else if (m.type === 'ACTIVE_END') {
      const d = depth.get(m.from) ?? 0
      if (d === 0) return `${m.from} is deactivated while inactive`
      depth.set(m.from, d - 1)
    }
  }
  return null
}

export type SeqGateResult = { ok: true } | { ok: false; reason: string }

/**
 * Verification gate for one op: the edited text must parse in Mermaid, the model must still
 * agree with Mermaid about it, and Mermaid's semantic view must equal the op's expectation
 * applied to the view of the original text.
 */
export async function verifySeqOp(
  before: string,
  after: string,
  expectation: SeqExpectation | undefined
): Promise<SeqGateResult> {
  let afterSnap: SeqSnapshot
  try {
    afterSnap = await extractSeqSnapshot(after)
  } catch (err) {
    const message = err instanceof Error ? err.message.split('\n')[0] : String(err)
    return { ok: false, reason: `Mermaid rejected the edit: ${message}` }
  }
  const modelDiff = diffSnapshot(predictSnapshot(buildSeqModel(after)), afterSnap)
  if (modelDiff)
    return { ok: false, reason: `Edit changed the diagram unexpectedly (${modelDiff})` }
  const unbalanced = activationProblem(afterSnap)
  if (unbalanced) {
    const hadProblem = await extractSeqSnapshot(before).then(
      (snap) => activationProblem(snap) !== null,
      () => true
    )
    if (!hadProblem) return { ok: false, reason: `Unbalanced activation: ${unbalanced}` }
  }
  if (expectation) {
    let beforeSnap: SeqSnapshot
    try {
      beforeSnap = await extractSeqSnapshot(before)
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) }
    }
    const diff = diffSnapshot(expectation(beforeSnap), afterSnap)
    if (diff) return { ok: false, reason: `Edit did not produce the intended change (${diff})` }
  }
  return { ok: true }
}
