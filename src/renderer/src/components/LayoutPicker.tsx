import { useCallback, useEffect, useRef, useState } from 'react'
import type { LayoutMode } from '../../../core/layout'
import { shortcutKeys } from '../shortcuts'
import type { PreviewLayoutSetting } from '../types'

export type AutoLayoutChoice = 'dagre' | 'elk'
export type LayoutChoice = AutoLayoutChoice | 'manual'

export interface LayoutPickerProps {
  diagramKind: string
  layout: PreviewLayoutSetting
  layoutMode: LayoutMode
  frontmatterLayout?: PreviewLayoutSetting | null
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSelect: (choice: AutoLayoutChoice) => void
}

const ELK_SUPPORTED_KINDS: Record<string, true> = {
  flowchart: true,
  'flowchart-v2': true,
  graph: true,
  stateDiagram: true,
  'stateDiagram-v2': true,
  classDiagram: true,
  'classDiagram-v2': true,
  erDiagram: true,
  architecture: true,
  'architecture-beta': true
}

const ICON_STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
} as const

/** Original 20×20 outline glyphs (1.5px stroke, currentColor). */
function LayoutIcon({ choice, size }: { choice: LayoutChoice; size: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" {...ICON_STROKE}>
      {choice === 'dagre' ? (
        // Layered: flow arrow on the left, three rows of boxes
        <>
          <path d="M3.5 3v13M1.5 14l2 2.5 2-2.5" />
          <rect x="8" y="2.5" width="3.5" height="3" rx="0.8" />
          <rect x="13.5" y="2.5" width="3.5" height="3" rx="0.8" />
          <rect x="10.5" y="8.5" width="4" height="3" rx="0.8" />
          <rect x="8" y="14.5" width="3.5" height="3" rx="0.8" />
          <rect x="13.5" y="14.5" width="3.5" height="3" rx="0.8" />
        </>
      ) : choice === 'elk' ? (
        // Spacious: spread nodes joined by smooth curved edges
        <>
          <circle cx="4" cy="4.5" r="2" />
          <circle cx="4" cy="15.5" r="2" />
          <circle cx="16" cy="10" r="2" />
          <path d="M6 4.5c4 0 4 5.5 8 5.5M6 15.5c4 0 4-5.5 8-5.5" />
        </>
      ) : choice === 'manual' ? (
        // Manual: a node with four move arrows
        <>
          <rect x="7" y="7" width="6" height="6" rx="1.2" />
          <path d="M10 1.5v3M8.5 3L10 1.5 11.5 3M10 18.5v-3M8.5 17l1.5 1.5 1.5-1.5M1.5 10h3M3 8.5L1.5 10 3 11.5M18.5 10h-3M17 8.5l1.5 1.5-1.5 1.5" />
        </>
      ) : null}
    </svg>
  )
}

/** Auto: a wand with a sparkle. */
function AutoIcon({ size }: { size: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" {...ICON_STROKE}>
      <path d="M3 17l8-8" />
      <path d="M14 2.5v5M11.5 5h5" />
      <path d="M16.5 11v2.5M15.25 12.25h2.5M6 3v2M5 4h2" />
    </svg>
  )
}

interface LayoutOptionDef {
  id: AutoLayoutChoice
  title: string
  description: string
}

const ALL_OPTIONS: readonly LayoutOptionDef[] = [
  {
    id: 'dagre',
    title: 'Layered',
    description: 'Places nodes in rows by dependency, flowing in the chosen direction.'
  },
  {
    id: 'elk',
    title: 'Balanced',
    description: 'Untangles crossing edges and evens out spacing; best for large diagrams.'
  }
]

const ARCHITECTURE_OPTIONS: readonly LayoutOptionDef[] = [
  {
    id: 'dagre',
    title: 'Compass',
    description: 'Place services according to their top, right, bottom and left ports.'
  },
  { ...ALL_OPTIONS[1], title: 'Balanced (ELK)' }
]

export function LayoutPicker({
  diagramKind,
  layout,
  layoutMode,
  frontmatterLayout,
  open: controlledOpen,
  onOpenChange,
  onSelect
}: LayoutPickerProps): React.JSX.Element | null {
  const [internalOpen, setInternalOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])

  const setOpen = useCallback(
    (next: boolean): void => {
      if (controlledOpen === undefined) setInternalOpen(next)
      onOpenChange?.(next)
    },
    [controlledOpen, onOpenChange]
  )

  const isFlow =
    diagramKind === 'flowchart' || diagramKind === 'flowchart-v2' || diagramKind === 'graph'
  const supported = Boolean(ELK_SUPPORTED_KINDS[diagramKind])
  const options =
    diagramKind === 'architecture' || diagramKind === 'architecture-beta'
      ? ARCHITECTURE_OPTIONS
      : ALL_OPTIONS
  const effectiveAutoLayout = frontmatterLayout ?? layout
  const currentChoice: AutoLayoutChoice = effectiveAutoLayout === 'elk' ? 'elk' : 'dagre'
  // In Manual, picking an engine re-applies that engine's auto layout to every node.
  const reapplies = isFlow && layoutMode === 'manual'
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen

  useEffect(() => {
    if (!isOpen || !supported) return
    const selectedIdx = Math.max(
      0,
      options.findIndex((o) => o.id === currentChoice)
    )
    const rafId = window.requestAnimationFrame(() => {
      optionRefs.current[selectedIdx]?.focus()
    })
    const onPointerDown = (e: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.cancelAnimationFrame(rafId)
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [isOpen, supported, currentChoice, options, setOpen])

  if (!supported) {
    return null
  }

  const currentOption = options.find((o) => o.id === currentChoice) ?? options[0]
  const shortcut = shortcutKeys('layoutPicker')
  return (
    <div className="layout-picker" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="layout-picker-trigger"
        data-testid="layout-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        title={
          reapplies
            ? `Re-run a layout engine over all nodes${shortcut ? ` (${shortcut})` : ''}`
            : `Choose layout engine${shortcut ? ` (${shortcut})` : ''}`
        }
        onClick={() => setOpen(!isOpen)}
      >
        <span className="layout-picker-trigger-label">{currentOption.title}</span>
        <span className="layout-picker-trigger-icon">
          <LayoutIcon choice={currentChoice} size={14} />
        </span>
        <span className="layout-picker-chevron" aria-hidden="true">
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
            <path
              d="M3 4.5L6 7.5L9 4.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {isOpen && (
        <div
          className="layout-picker-panel"
          data-testid="layout-picker-panel"
          role="listbox"
          aria-label="Layout"
        >
          <div className="layout-picker-section">
            <span>{reapplies ? 'Re-run layout engine' : 'Layout engine'}</span>
            {frontmatterLayout && <span className="layout-picker-file-note">set in file</span>}
          </div>
          <div
            className="layout-picker-cards"
            onKeyDown={(e) => {
              const activeIdx = optionRefs.current.findIndex((el) => el === document.activeElement)
              const idx = activeIdx === -1 ? 0 : activeIdx
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                optionRefs.current[(idx + 1) % options.length]?.focus()
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                optionRefs.current[(idx - 1 + options.length) % options.length]?.focus()
              } else if (e.key === 'Home') {
                e.preventDefault()
                optionRefs.current[0]?.focus()
              } else if (e.key === 'End') {
                e.preventDefault()
                optionRefs.current[options.length - 1]?.focus()
              }
            }}
          >
            {options.map((opt, idx) => {
              const selected = opt.id === currentChoice
              return (
                <button
                  key={opt.id}
                  ref={(el) => {
                    optionRefs.current[idx] = el
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-layout-option={opt.id}
                  className={`layout-picker-card ${selected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onSelect(opt.id)
                    setOpen(false)
                    triggerRef.current?.focus()
                  }}
                >
                  <div className="layout-picker-card-header">
                    <span className="layout-picker-card-title">{opt.title}</span>
                    <span className="layout-picker-card-icon">
                      <LayoutIcon choice={opt.id} size={20} />
                    </span>
                  </div>
                  <div className="layout-picker-card-desc">{opt.description}</div>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export interface LayoutModeToggleProps {
  layoutMode: LayoutMode
  disabled?: boolean
  onChange: (mode: LayoutMode) => void
}

/** Segmented `Auto | Manual` control, separate from the auto-engine picker. */
export function LayoutModeToggle({
  layoutMode,
  disabled,
  onChange
}: LayoutModeToggleProps): React.JSX.Element {
  const options: readonly {
    mode: LayoutMode
    label: string
    icon: 'auto' | 'manual'
    title: string
  }[] = [
    {
      mode: 'auto',
      label: 'Auto',
      icon: 'auto',
      title: 'Auto: the layout engine positions every node for you.'
    },
    {
      mode: 'manual',
      label: 'Manual',
      icon: 'manual',
      title:
        'Manual: you place each node by hand. Positions are saved in the diagram as a %% comment; other Mermaid viewers still lay the diagram out themselves.'
    }
  ]
  return (
    <div className="layout-mode-toggle" role="group" aria-label="Layout mode">
      {options.map((o) => (
        <button
          key={o.mode}
          type="button"
          className={`layout-mode-btn ${layoutMode === o.mode ? 'is-active' : ''}`}
          data-testid={`layout-mode-${o.mode}`}
          aria-pressed={layoutMode === o.mode}
          disabled={disabled}
          title={o.title}
          onClick={() => {
            if (layoutMode !== o.mode) onChange(o.mode)
          }}
        >
          {o.icon === 'auto' ? <AutoIcon size={14} /> : <LayoutIcon choice="manual" size={14} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}
