import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './tooltip.css'

const TIP_DELAY_MS = 300
const EDGE_GAP = 4
const TRIGGER = '[data-tip]'

interface TipState {
  text: string
  rect: DOMRect
}

/**
 * Hover/focus label for every `[data-tip]` element inside the mounted toolbar (one instance per
 * floating toolbar). Native `title` tooltips do not show in Orca's webview, so this mirrors the
 * Shapes panel tooltip (`.shp-tip`): ~300 ms delay, above the control, flips below near the top
 * edge, clamped to the viewport, hidden on click / leave / scroll and shown on keyboard focus.
 */
export function ToolbarTooltips(): React.JSX.Element | null {
  const [tip, setTip] = useState<TipState | null>(null)
  const timer = useRef(0)
  const tipRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const trigger = (e: Event): HTMLElement | null =>
      e.target instanceof Element ? e.target.closest<HTMLElement>(TRIGGER) : null
    const hide = (): void => {
      window.clearTimeout(timer.current)
      setTip(null)
    }
    const schedule = (el: HTMLElement, delay: number): void => {
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        const text = el.dataset.tip
        if (!text || !el.isConnected) return
        setTip({ text, rect: el.getBoundingClientRect() })
      }, delay)
    }
    const onOver = (e: PointerEvent): void => {
      const el = trigger(e)
      if (el) schedule(el, TIP_DELAY_MS)
    }
    const onOut = (e: PointerEvent): void => {
      const el = trigger(e)
      if (el && !el.contains(e.relatedTarget as Node | null)) hide()
    }
    const onFocusIn = (e: FocusEvent): void => {
      const el = trigger(e)
      if (el?.matches(':focus-visible')) schedule(el, 0)
    }
    window.addEventListener('pointerover', onOver, true)
    window.addEventListener('pointerout', onOut, true)
    window.addEventListener('pointerdown', hide, true)
    window.addEventListener('keydown', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('wheel', hide, true)
    window.addEventListener('blur', hide)
    window.addEventListener('focusin', onFocusIn, true)
    window.addEventListener('focusout', hide, true)
    return () => {
      window.clearTimeout(timer.current)
      window.removeEventListener('pointerover', onOver, true)
      window.removeEventListener('pointerout', onOut, true)
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('keydown', hide, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('wheel', hide, true)
      window.removeEventListener('blur', hide)
      window.removeEventListener('focusin', onFocusIn, true)
      window.removeEventListener('focusout', hide, true)
    }
  }, [])

  useLayoutEffect(() => {
    const el = tipRef.current
    if (!tip || !el) return
    const { offsetWidth: tw, offsetHeight: th } = el
    const { rect } = tip
    const left = Math.min(
      Math.max(rect.left + rect.width / 2 - tw / 2, EDGE_GAP),
      window.innerWidth - tw - EDGE_GAP
    )
    const above = rect.top - th - EDGE_GAP
    el.style.left = `${Math.round(left)}px`
    el.style.top = `${Math.round(above >= EDGE_GAP ? above : rect.bottom + EDGE_GAP)}px`
    el.style.visibility = 'visible'
  }, [tip])

  if (!tip) return null
  return createPortal(
    <div ref={tipRef} className="tb-tip" role="tooltip" style={{ visibility: 'hidden' }}>
      {tip.text}
    </div>,
    document.body
  )
}
