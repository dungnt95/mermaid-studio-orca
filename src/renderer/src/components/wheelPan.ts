export interface WheelEventLike {
  deltaX: number
  deltaY: number
  deltaMode: number
  shiftKey: boolean
  ctrlKey?: boolean
  metaKey?: boolean
}

export type WheelAction = { kind: 'pan'; dx: number; dy: number } | { kind: 'zoom' }

const LINE_HEIGHT_PX = 16

/** UI that must keep native wheel scrolling (popovers, menus, toolbars, label editor). */
export const WHEEL_NATIVE_SELECTOR =
  '.tbm-popover, .canvas-floating-toolbar, .shape-toolbar, .canvas-mode-bar, .canvas-inline-editor, .canvas-error-toast, [role="menu"], [role="listbox"], [role="dialog"]'

export function isWheelNativeTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(WHEEL_NATIVE_SELECTOR) !== null
}

/**
 * Decide what a wheel event on the preview canvas does.
 * - Cmd/Ctrl + wheel (Ctrl also = macOS trackpad pinch): zoom around pointer.
 * - Plain wheel / two-finger scroll: pan on both axes.
 * - Shift + wheel: pan horizontally (deltaY mapped to X).
 * Pan deltas are in unscaled panzoom units (add to panzoom's getPan()).
 */
export function classifyWheel(
  e: WheelEventLike,
  scale: number,
  viewportWidth: number,
  viewportHeight: number
): WheelAction {
  if (e.metaKey || e.ctrlKey) return { kind: 'zoom' }

  const unitX =
    e.deltaMode === 1 ? LINE_HEIGHT_PX : e.deltaMode === 2 ? Math.max(0, viewportWidth) : 1
  const unitY =
    e.deltaMode === 1 ? LINE_HEIGHT_PX : e.deltaMode === 2 ? Math.max(0, viewportHeight) : 1
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1

  let px: number
  let py: number
  if (e.shiftKey) {
    // Browsers may already swap axes for Shift on some platforms; take whichever is set.
    px = (e.deltaX !== 0 ? e.deltaX : e.deltaY) * unitX
    py = 0
  } else {
    px = e.deltaX * unitX
    py = e.deltaY * unitY
  }
  return { kind: 'pan', dx: px === 0 ? 0 : -px / safeScale, dy: py === 0 ? 0 : -py / safeScale }
}
