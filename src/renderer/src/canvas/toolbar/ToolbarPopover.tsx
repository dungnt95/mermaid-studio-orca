import { useLayoutEffect, useRef } from 'react'
import { handleGridKeyDown } from './menuNav'
import './toolbar-menus.css'

const EDGE_GAP = 8

export interface ToolbarPopoverProps {
  label: string
  className?: string
  onClose: () => void
  children: React.ReactNode
}

/**
 * Popover under a toolbar button. Stays inside the canvas viewport (shifts horizontally,
 * flips above the button when there is no room below), is excluded from panzoom, closes on
 * Esc and moves focus with the arrow keys over `[data-nav-item]` buttons.
 */
export function ToolbarPopover({
  label,
  className,
  onClose,
  children
}: ToolbarPopoverProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const place = (): void => {
      el.style.left = '0px'
      el.style.top = ''
      el.style.bottom = ''
      el.style.translate = ''
      const bounds = (
        el.closest('.preview-viewport') ?? document.documentElement
      ).getBoundingClientRect()
      const rect = el.getBoundingClientRect()
      const maxRight = Math.min(bounds.right, window.innerWidth) - EDGE_GAP
      const minLeft = Math.max(bounds.left, 0) + EDGE_GAP
      let dx = 0
      if (rect.right > maxRight) dx = maxRight - rect.right
      if (rect.left + dx < minLeft) dx = minLeft - rect.left
      el.style.left = `${dx}px`
      const maxBottom = Math.min(bounds.bottom, window.innerHeight) - EDGE_GAP
      const minTop = Math.max(bounds.top, 0) + EDGE_GAP
      let vRect = rect
      if (vRect.bottom > maxBottom) {
        // Prefer flipping above the button, but only when the whole menu fits there.
        el.style.top = 'auto'
        el.style.bottom = 'calc(100% + 8px)'
        const flipped = el.getBoundingClientRect()
        if (flipped.top >= minTop && flipped.bottom <= maxBottom) vRect = flipped
        else {
          el.style.top = ''
          el.style.bottom = ''
        }
      }
      // Neither side fits: slide the menu along the viewport so the whole grid stays visible.
      let dy = 0
      if (vRect.bottom > maxBottom) dy = maxBottom - vRect.bottom
      if (vRect.top + dy < minTop) dy = minTop - vRect.top
      if (dy !== 0) el.style.translate = `0 ${dy}px`
    }
    place()
    window.addEventListener('resize', place)
    const target =
      el.querySelector<HTMLElement>('[data-nav-item][aria-checked="true"]') ??
      el.querySelector<HTMLElement>('[data-nav-item]')
    target?.focus({ preventScroll: true })
    return () => window.removeEventListener('resize', place)
  }, [])

  return (
    <div
      ref={ref}
      className={`tbm-popover panzoom-exclude ${className ?? ''}`}
      role="menu"
      aria-label={label}
      onKeyDown={(e) => handleGridKeyDown(e, onClose)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  )
}
