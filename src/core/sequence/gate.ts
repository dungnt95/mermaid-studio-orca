import { prepareMermaid } from '../mermaidPrepare'
import { normalizeLabel } from './labels'
import { buildSeqModel } from './model'
import {
  diffSnapshot,
  predictSnapshot,
  type SeqExpectation,
  type SeqSnapshot,
  type SnapMessage
} from './snapshot'

interface SequenceStatement {
  kind: string
  from?: string
  to?: string
  text?: string
  arrow?: string
  activation?: string
  participant?: string
  active?: boolean
  placement?: string
  participants?: string[]
  fragment?: string
  color?: string
  sections?: { label?: string; statements: SequenceStatement[] }[]
  statements?: SequenceStatement[]
}
interface SequenceModel {
  participants: { id: string; label: string; kind: string }[]
  statements: SequenceStatement[]
}

/** Parses `text` with Mermaid itself and returns its semantic snapshot (throws on a syntax error). */
export async function extractSeqSnapshot(text: string): Promise<SeqSnapshot> {
  const parsed = await prepareMermaid(text)
  const model = parsed.parse.model as unknown as SequenceModel
  if (!Array.isArray(model.participants) || !Array.isArray(model.statements)) {
    throw new Error('Not a sequence diagram')
  }
  const actors = model.participants.map((a) => ({
    id: a.id,
    label: normalizeLabel(a.label),
    type: a.kind
  }))
  const messages: SnapMessage[] = []
  const visit = (statements: SequenceStatement[]): void => {
    for (const s of statements) {
      if (s.kind === 'message') {
        messages.push({
          type: s.arrow?.toUpperCase(),
          from: s.from,
          to: s.to,
          text: normalizeLabel(s.text ?? '')
        })
        if (s.activation)
          messages.push({
            type: s.activation === 'activate' ? 'ACTIVE_START' : 'ACTIVE_END',
            from: s.activation === 'activate' ? s.to : s.from
          })
      } else if (s.kind === 'activation') {
        messages.push({ type: s.active ? 'ACTIVE_START' : 'ACTIVE_END', from: s.participant })
      } else if (s.kind === 'autonumber') {
        messages.push({ type: 'AUTONUMBER' })
      } else if (s.kind === 'note') {
        messages.push({
          type: 'NOTE',
          from: s.participants?.[0],
          to: s.participants?.[1] ?? s.participants?.[0],
          text: normalizeLabel(s.text ?? ''),
          placement: ({ left: '0', right: '1', over: '2' } as Record<string, string>)[
            s.placement ?? ''
          ]
        })
      } else if (s.kind === 'fragment' || s.kind === 'rect') {
        const fragment = s.kind === 'rect' ? 'rect' : (s.fragment ?? '')
        const prefix = fragment.toUpperCase()
        const sections = s.sections ?? [{ label: s.color, statements: s.statements ?? [] }]
        messages.push({ type: `${prefix}_START`, text: normalizeLabel(sections[0]?.label ?? '') })
        sections.forEach((section, index) => {
          if (index)
            messages.push({
              type:
                fragment === 'alt'
                  ? 'ALT_ELSE'
                  : fragment === 'critical'
                    ? 'CRITICAL_OPTION'
                    : 'PAR_AND',
              text: normalizeLabel(section.label ?? '')
            })
          visit(section.statements)
        })
        messages.push({ type: fragment === 'par_over' ? 'PAR_END' : `${prefix}_END` })
      }
    }
  }
  visit(model.statements)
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
