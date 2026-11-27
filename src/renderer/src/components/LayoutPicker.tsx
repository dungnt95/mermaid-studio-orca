import { useEffect, useRef, useState } from 'react'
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

const HIERARCHICAL_PATH =
  'M5 22C4.167 22 3.458 21.708 2.875 21.125C2.292 20.542 2 19.833 2 19C2 18.35 2.188 17.767 2.563 17.25C2.938 16.733 3.417 16.375 4 16.175L4 14C4 13.167 4.292 12.458 4.875 11.875C5.458 11.292 6.167 11 7 11L11 11L11 7.825C10.417 7.625 9.938 7.267 9.563 6.75C9.188 6.233 9.001 5.65 9 5C9 4.167 9.292 3.458 9.875 2.875C10.458 2.292 11.167 2 12 2C12.833 2 13.542 2.292 14.125 2.875C14.708 3.458 15 4.167 15 5C15 5.65 14.813 6.233 14.438 6.75C14.063 7.267 13.584 7.625 13 7.825L13 11L17 11C17.833 11 18.542 11.292 19.125 11.875C19.708 12.458 20 13.167 20 14L20 16.175C20.583 16.375 21.063 16.733 21.438 17.25C21.813 17.767 22.001 18.35 22 19C22 19.833 21.708 20.542 21.125 21.125C20.542 21.708 19.833 22 19 22C18.167 22 17.458 21.708 16.875 21.125C16.292 20.542 16 19.833 16 19C16 18.35 16.188 17.767 16.563 17.25C16.938 16.733 17.417 16.375 18 16.175L18 14C18 13.717 17.904 13.479 17.712 13.288C17.52 13.097 17.283 13.001 17 13L13 13L13 16.175C13.583 16.375 14.063 16.733 14.438 17.25C14.813 17.767 15.001 18.35 15 19C15 19.833 14.708 20.542 14.125 21.125C13.542 21.708 12.833 22 12 22C11.167 22 10.458 21.708 9.875 21.125C9.292 20.542 9 19.833 9 19C9 18.35 9.188 17.767 9.563 17.25C9.938 16.733 10.417 16.375 11 16.175L11 13L7 13C6.717 13 6.479 13.096 6.288 13.288C6.097 13.48 6.001 13.717 6 14L6 16.175C6.583 16.375 7.063 16.733 7.438 17.25C7.813 17.767 8.001 18.35 8 19C8 19.833 7.708 20.542 7.125 21.125C6.542 21.708 5.833 22 5 22M12 20C12.283 20 12.521 19.904 12.713 19.712C12.905 19.52 13.001 19.283 13 19C12.999 18.717 12.903 18.48 12.712 18.288C12.521 18.096 12.283 18 12 18C11.717 18 11.479 18.096 11.288 18.288C11.097 18.48 11.001 18.717 11 19C10.999 19.283 11.095 19.52 11.288 19.713C11.481 19.906 11.718 20.001 12 20M5 20C5.283 20 5.521 19.904 5.713 19.712C5.905 19.52 6.001 19.283 6 19C5.999 18.717 5.903 18.48 5.712 18.288C5.521 18.096 5.283 18 5 18C4.717 18 4.479 18.096 4.288 18.288C4.097 18.48 4.001 18.717 4 19C3.999 19.283 4.095 19.52 4.288 19.713C4.481 19.906 4.718 20.001 5 20M19 20C19.283 20 19.521 19.904 19.713 19.712C19.905 19.52 20.001 19.283 20 19C19.999 18.717 19.903 18.48 19.712 18.288C19.521 18.096 19.283 18 19 18C18.717 18 18.479 18.096 18.288 18.288C18.097 18.48 18.001 18.717 18 19C17.999 19.283 18.095 19.52 18.288 19.713C18.481 19.906 18.718 20.001 19 20M12 6C12.283 6 12.521 5.904 12.713 5.712C12.905 5.52 13.001 5.283 13 5C12.999 4.717 12.903 4.48 12.712 4.288C12.521 4.096 12.283 4 12 4C11.717 4 11.479 4.096 11.288 4.288C11.097 4.48 11.001 4.717 11 5C10.999 5.283 11.095 5.52 11.288 5.713C11.481 5.906 11.718 6.001 12 6'

const ADAPTIVE_PATH =
  'M7 22q-1.25 0-2.125-.875T4 19q0-.975.563-1.75T6 16.175v-8.35q-.875-.3-1.437-1.075T4 5q0-1.25.875-2.125T7 2t2.125.875T10 5q0 .975-.562 1.75T8 7.825V8q0 1.25.875 2.125T11 11h2q2.075 0 3.538 1.463T18 16v.175q.875.3 1.438 1.075T20 19q0 1.25-.875 2.125T17 22t-2.125-.875T14 19q0-.975.563-1.75T16 16.175V16q0-1.25-.875-2.125T13 13h-2q-.85 0-1.612-.262T8 12v4.175q.875.3 1.438 1.075T10 19q0 1.25-.875 2.125T7 22m0-2q.425 0 .713-.288T8 19t-.288-.712T7 18t-.712.288T6 19t.288.713T7 20m10 0q.425 0 .713-.288T18 19t-.288-.712T17 18t-.712.288T16 19t.288.713T17 20M7 6q.425 0 .713-.288T8 5t-.288-.712T7 4t-.712.288T6 5t.288.713T7 6'

const MANUAL_PATH =
  'M10 22q-.825 0-1.538-.362T7.2 20.6l-4.65-6.2q-.3-.4-.262-.9t.387-.85q.35-.35.875-.362t.9.337L7 14.7V5.5q0-.625.438-1.062T8.5 4t1.063.438T10 5.5V11h1V3.5q0-.625.438-1.062T12.5 2t1.063.438T14 3.5V11h1V4.5q0-.625.438-1.062T16.5 3t1.063.438T18 4.5V11h1V7.5q0-.625.438-1.062T20.5 6t1.063.438T22 7.5v8.75q0 2.4-1.675 4.075T16.25 22zm0-2h6.25q1.575 0 2.663-1.087T20 16.25V7.5q0-.2-.15-.35T19.5 7t-.35.15t-.15.35V13h-2V4.5q0-.2-.15-.35T16.5 4t-.35.15t-.15.35V13h-2V3.5q0-.2-.15-.35T12.5 3t-.35.15T12 3.5V13h-2V5.5q0-.2-.15-.35T8.5 5t-.35.15T8 5.5v11.35l-2.65-2.05l3.45 4.6q.225.3.55.45t.65.15'

const ELK_SUPPORTED_KINDS: Record<string, true> = {
  flowchart: true,
  'flowchart-v2': true,
  graph: true,
  stateDiagram: true,
  'stateDiagram-v2': true,
  classDiagram: true,
  'classDiagram-v2': true,
  erDiagram: true
}

function LayoutIcon({ choice, size }: { choice: LayoutChoice; size: number }): React.JSX.Element {
  const path =
    choice === 'dagre' ? HIERARCHICAL_PATH : choice === 'elk' ? ADAPTIVE_PATH : MANUAL_PATH
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={path} />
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
    title: 'Hierarchical',
    description: 'Arranges nodes in ordered levels following their hierarchy.'
  },
  {
    id: 'elk',
    title: 'Adaptive',
    description: 'Rearranges nodes based on their context to keep the diagram organized.'
  }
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

  const setOpen = (next: boolean): void => {
    if (controlledOpen === undefined) {
      setInternalOpen(next)
    }
    onOpenChange?.(next)
  }

  const isFlow =
    diagramKind === 'flowchart' || diagramKind === 'flowchart-v2' || diagramKind === 'graph'
  const supported = Boolean(ELK_SUPPORTED_KINDS[diagramKind])
  const options = ALL_OPTIONS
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
  }, [isOpen, supported])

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
            ? `Re-apply an auto layout to all nodes${shortcut ? ` (${shortcut})` : ''}`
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
            <span>{reapplies ? 'Apply auto layout' : 'Auto layout'}</span>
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
  const options: readonly { mode: LayoutMode; label: string; icon: LayoutChoice; title: string }[] =
    [
      { mode: 'auto', label: 'Auto', icon: 'dagre', title: 'Automatic layout' },
      {
        mode: 'manual',
        label: 'Manual',
        icon: 'manual',
        title:
          'Manual layout: drag nodes freely. Positions are saved in the file frontmatter; GitHub/Obsidian still show an automatic layout.'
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
          <LayoutIcon choice={o.icon} size={14} />
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  )
}
