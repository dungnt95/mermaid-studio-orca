import { normalizeLabel } from './labels'
import { ARROW_LINETYPE, type SeqModel, type SeqStmt } from './model'

/**
 * Comparable semantic view of a sequence diagram: ordered actors plus Mermaid's flat message
 * list (`db.getMessages()`: messages, notes, block markers, activations, autonumber). A field
 * left `undefined` is a wildcard when the snapshot is used as an expectation.
 */
export interface SnapActor {
  id: string
  label?: string
  type?: string
}

export interface SnapMessage {
  type?: string
  from?: string
  to?: string
  text?: string
  placement?: string
}

export interface SeqSnapshot {
  actors: SnapActor[]
  messages: SnapMessage[]
}

/** Expected result of an op: `actors` undefined skips the participant-list comparison. */
export interface ExpectedSnapshot {
  actors?: SnapActor[]
  /** Participants that must not exist afterwards. */
  absentActors?: string[]
  messages: SnapMessage[]
}

export type SeqExpectation = (before: SeqSnapshot) => ExpectedSnapshot

const BLOCK_TYPES: Record<string, [string, string]> = {
  loop: ['LOOP_START', 'LOOP_END'],
  opt: ['OPT_START', 'OPT_END'],
  alt: ['ALT_START', 'ALT_END'],
  par: ['PAR_START', 'PAR_END'],
  par_over: ['PAR_OVER_START', 'PAR_END'],
  critical: ['CRITICAL_START', 'CRITICAL_END'],
  break: ['BREAK_START', 'BREAK_END'],
  rect: ['RECT_START', 'RECT_END']
}
const BRANCH_TYPES: Record<string, string> = {
  alt: 'ALT_ELSE',
  par: 'PAR_AND',
  par_over: 'PAR_AND',
  critical: 'CRITICAL_OPTION'
}
const PLACEMENT: Record<string, string> = { 'left of': '0', 'right of': '1', over: '2' }

/** What Mermaid's db message list should contain for one statement. */
export function stmtMessages(model: SeqModel, st: SeqStmt): SnapMessage[] {
  switch (st.kind) {
    case 'message': {
      const out: SnapMessage[] = [
        {
          type: ARROW_LINETYPE[st.arrow],
          from: st.from_,
          to: st.to_,
          text: normalizeLabel(st.text)
        }
      ]
      if (st.activation === '+') out.push({ type: 'ACTIVE_START', from: st.to_ })
      else if (st.activation === '-') out.push({ type: 'ACTIVE_END', from: st.from_ })
      return out
    }
    case 'note':
      return [
        {
          type: 'NOTE',
          from: st.actors[0],
          to: st.actors[1] ?? st.actors[0],
          text: normalizeLabel(st.text),
          placement: PLACEMENT[st.placement]
        }
      ]
    case 'activate':
      return [{ type: 'ACTIVE_START', from: st.id }]
    case 'deactivate':
      return [{ type: 'ACTIVE_END', from: st.id }]
    case 'autonumber':
      return [{ type: 'AUTONUMBER' }]
    case 'block':
      return [{ type: BLOCK_TYPES[st.block][0], text: normalizeLabel(st.label) }]
    case 'branch': {
      const owner = model.stmts[st.parent]
      const type = owner && owner.kind === 'block' ? BRANCH_TYPES[owner.block] : undefined
      return [{ type, text: normalizeLabel(st.label) }]
    }
    case 'end': {
      const owner = model.stmts[st.owner]
      return owner && owner.kind === 'block' ? [{ type: BLOCK_TYPES[owner.block][1] }] : []
    }
    default:
      return []
  }
}

/** Snapshot predicted from the lossless model (what the model claims Mermaid will see). */
export function predictSnapshot(model: SeqModel): SeqSnapshot {
  const messages: SnapMessage[] = []
  for (const st of model.stmts) messages.push(...stmtMessages(model, st))
  const actors = model.actors.map((a) => {
    const decl = a.declIndex >= 0 ? model.stmts[a.declIndex] : undefined
    const hasConfig = decl?.kind === 'participant' && decl.configRange !== undefined
    return {
      id: a.id,
      label: normalizeLabel(a.label),
      type: hasConfig ? undefined : a.actorKind
    }
  })
  return { actors, messages }
}

function fieldDiff(path: string, expected: unknown, actual: unknown): string | null {
  if (expected === undefined) return null
  return expected === actual
    ? null
    : `${path}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(actual)}`
}

/** First difference between an expectation (wildcards allowed) and an actual snapshot. */
export function diffSnapshot(expected: ExpectedSnapshot, actual: SeqSnapshot): string | null {
  for (const id of expected.absentActors ?? []) {
    if (actual.actors.some((a) => a.id === id)) return `participant ${id} should be gone`
  }
  if (expected.actors) {
    if (expected.actors.length !== actual.actors.length) {
      return `participant count: expected ${expected.actors.length}, found ${actual.actors.length}`
    }
    for (let i = 0; i < expected.actors.length; i++) {
      const e = expected.actors[i]
      const a = actual.actors[i]
      const d =
        fieldDiff(`participant ${i} id`, e.id, a.id) ??
        fieldDiff(`participant ${a.id} label`, e.label, a.label) ??
        fieldDiff(`participant ${a.id} type`, e.type, a.type)
      if (d) return d
    }
  }
  if (expected.messages.length !== actual.messages.length) {
    return `message count: expected ${expected.messages.length}, found ${actual.messages.length}`
  }
  for (let i = 0; i < expected.messages.length; i++) {
    const e = expected.messages[i]
    const a = actual.messages[i]
    const d =
      fieldDiff(`message ${i} type`, e.type, a.type) ??
      fieldDiff(`message ${i} from`, e.from, a.from) ??
      fieldDiff(`message ${i} to`, e.to, a.to) ??
      fieldDiff(`message ${i} text`, e.text, a.text) ??
      fieldDiff(`message ${i} placement`, e.placement, a.placement)
    if (d) return d
  }
  return null
}
