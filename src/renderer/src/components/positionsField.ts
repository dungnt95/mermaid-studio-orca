import { invertedEffects } from '@codemirror/commands'
import { Annotation, StateEffect, StateField, Transaction, type Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { clonePositions, positionsEqual } from '../canvas/manualLayout'
import type { PositionMap } from '../layout'

export const setPositionsEffect = StateEffect.define<PositionMap>()
export const sidecarLoadAnnotation = Annotation.define<boolean>()

export const positionsField = StateField.define<PositionMap>({
  create: () => ({}),
  update(value, tr) {
    let next = value
    for (const effect of tr.effects) {
      if (effect.is(setPositionsEffect)) {
        next = clonePositions(effect.value)
      }
    }
    return next
  }
})

export function positionsExtension(initialPositions: PositionMap = {}): Extension {
  return [
    positionsField.init(() => clonePositions(initialPositions)),
    invertedEffects.of((tr) => {
      if (!tr.effects.some((e) => e.is(setPositionsEffect))) {
        return []
      }
      const prev = tr.startState.field(positionsField, false) ?? {}
      return [setPositionsEffect.of(clonePositions(prev))]
    })
  ]
}

export function dispatchPositions(
  view: EditorView,
  positions: PositionMap,
  options?: { addToHistory?: boolean; fromSidecar?: boolean; force?: boolean }
): boolean {
  const current = view.state.field(positionsField, false) ?? {}
  const next = clonePositions(positions)
  if (!options?.force && positionsEqual(current, next)) {
    return false
  }
  const annotations: Annotation<unknown>[] = []
  if (options?.addToHistory === false) {
    annotations.push(Transaction.addToHistory.of(false))
  }
  if (options?.fromSidecar) {
    annotations.push(sidecarLoadAnnotation.of(true))
  }
  view.dispatch({
    effects: setPositionsEffect.of(next),
    annotations: annotations.length > 0 ? annotations : undefined
  })
  return true
}
