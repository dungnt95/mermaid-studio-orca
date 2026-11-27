export function handleMenuKeyDown(e: React.KeyboardEvent<HTMLElement>, onClose: () => void): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    onClose()
    return
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const items = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>(
      'button[role^="menuitem"]:not(:disabled), button.canvas-shape-item:not(:disabled)'
    )
  )
  if (items.length === 0) return
  e.preventDefault()
  const activeIdx = items.indexOf(document.activeElement as HTMLElement)
  const nextIdx =
    e.key === 'ArrowDown'
      ? activeIdx < 0
        ? 0
        : (activeIdx + 1) % items.length
      : activeIdx <= 0
        ? items.length - 1
        : activeIdx - 1
  items[nextIdx]?.focus()
}

const GRID_ITEM = '[data-nav-item]:not(:disabled)'

/**
 * Esc closes; arrow keys move focus to the nearest grid item in that direction (works across
 * several grids stacked in one popover); Home/End jump to the first/last item.
 */
export function handleGridKeyDown(e: React.KeyboardEvent<HTMLElement>, onClose: () => void): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    onClose()
    return
  }
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(GRID_ITEM))
  if (items.length === 0) return
  const current = items.indexOf(document.activeElement as HTMLElement)
  if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault()
    items[e.key === 'Home' ? 0 : items.length - 1].focus()
    return
  }
  const dir: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1]
  }
  const step = dir[e.key]
  if (!step) return
  e.preventDefault()
  if (current < 0) {
    items[0].focus()
    return
  }
  const from = items[current].getBoundingClientRect()
  const fx = from.left + from.width / 2
  const fy = from.top + from.height / 2
  let best: HTMLElement | null = null
  let bestScore = Number.POSITIVE_INFINITY
  items.forEach((item, i) => {
    if (i === current) return
    const r = item.getBoundingClientRect()
    const dx = r.left + r.width / 2 - fx
    const dy = r.top + r.height / 2 - fy
    const along = step[0] !== 0 ? dx * step[0] : dy * step[1]
    const across = step[0] !== 0 ? Math.abs(dy) : Math.abs(dx)
    if (along <= 1) return
    // prefer the same row/column, then the closest one
    const score = across * 1000 + along
    if (score < bestScore) {
      bestScore = score
      best = item
    }
  })
  ;(best as HTMLElement | null)?.focus()
}
