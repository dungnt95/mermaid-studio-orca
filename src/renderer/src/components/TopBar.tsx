import { useEffect, useRef, useState } from 'react'
import { shortcutKeys } from '../shortcuts'
import { ThemePanel } from './ThemePanel'
import type { DiagramStyle, DiagramStylePatch } from './frontmatter'

export type ExportKind = 'svg' | 'png-1' | 'png-2' | 'png-4'

export interface BlockOption {
  index: number
  label: string
}

interface TopBarProps {
  title: string
  blocks: readonly BlockOption[] | null
  blockIndex: number
  onSelectBlock: (index: number) => void
  diagramKind: string
  hasExportableSvg: boolean
  readOnly: boolean
  diagramStyle: DiagramStyle
  undoDepth: number
  redoDepth: number
  themeOpen: boolean
  onThemeOpenChange: (open: boolean) => void
  onUndo: () => void
  onRedo: () => void
  onOpenShortcuts: () => void
  onExport: (kind: ExportKind) => void
  /** Fired when the export menu opens so the shell can pre-render export payloads. */
  onExportMenuOpen?: () => void
  onStyleChange: (patch: DiagramStylePatch) => void
  customColourCount: number
  onResetColors: () => void
}

const EXPORT_ITEMS: readonly { kind: ExportKind; label: string; testId: string }[] = [
  { kind: 'svg', label: 'Export SVG', testId: 'export-svg' },
  { kind: 'png-1', label: 'Export PNG (1×)', testId: 'export-png-1' },
  { kind: 'png-2', label: 'Export PNG (2×)', testId: 'export-png' },
  { kind: 'png-4', label: 'Export PNG (4×)', testId: 'export-png-4' }
]

export function TopBar({
  title,
  blocks,
  blockIndex,
  onSelectBlock,
  diagramKind,
  hasExportableSvg,
  readOnly,
  diagramStyle,
  undoDepth,
  redoDepth,
  themeOpen,
  onThemeOpenChange,
  onUndo,
  onRedo,
  onOpenShortcuts,
  onExport,
  onExportMenuOpen,
  onStyleChange,
  customColourCount,
  onResetColors
}: TopBarProps): React.JSX.Element {
  const [exportOpen, setExportOpen] = useState(false)
  const exportRef = useRef<HTMLDivElement>(null)
  const themeRef = useRef<HTMLDivElement>(null)

  const exportMenuOpenRef = useRef(onExportMenuOpen)
  useEffect(() => {
    exportMenuOpenRef.current = onExportMenuOpen
  })
  useEffect(() => {
    if (exportOpen) exportMenuOpenRef.current?.()
  }, [exportOpen])

  useEffect(() => {
    const onPointerDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (exportRef.current && !exportRef.current.contains(target)) {
        setExportOpen(false)
      }
      if (themeRef.current && !themeRef.current.contains(target)) {
        onThemeOpenChange(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    return () => window.removeEventListener('mousedown', onPointerDown)
  }, [onThemeOpenChange])

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="topbar-doc">
          <span className="topbar-filename">{title}</span>
          {blocks && blocks.length > 0 && (
            <select
              className="block-select"
              data-testid="block-select"
              aria-label="Mermaid block"
              value={blockIndex}
              onChange={(e) => onSelectBlock(Number(e.target.value))}
            >
              {blocks.map((b) => (
                <option key={b.index} value={b.index}>
                  {b.label}
                </option>
              ))}
            </select>
          )}
          <span className="kind-badge" title="Detected Mermaid diagram kind">
            {diagramKind}
          </span>
          {readOnly && (
            <span className="kind-badge" title="This document is read-only">
              read-only
            </span>
          )}
        </div>
      </div>

      <div className="topbar-actions">
        <div className="topbar-undo-group">
          <button
            type="button"
            className="icon-btn"
            data-testid="topbar-undo"
            onClick={onUndo}
            disabled={readOnly || undoDepth === 0}
            title={`Undo (${shortcutKeys('undo')})`}
            aria-label="Undo"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-btn"
            data-testid="topbar-redo"
            onClick={onRedo}
            disabled={readOnly || redoDepth === 0}
            title={`Redo (${shortcutKeys('redo')})`}
            aria-label="Redo"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m15 14 5-5-5-5" />
              <path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" />
            </svg>
          </button>
        </div>

        <div className="popover-anchor" ref={exportRef}>
          <button
            type="button"
            className="tb-btn"
            data-testid="export-menu"
            onClick={() => {
              setExportOpen((v) => !v)
              onThemeOpenChange(false)
            }}
            aria-expanded={exportOpen}
            disabled={!hasExportableSvg}
            title={hasExportableSvg ? 'Export diagram' : 'Render a valid diagram to export'}
          >
            Export ▾
          </button>
          {exportOpen && (
            <div className="dropdown-menu" role="menu" aria-label="Export options">
              {EXPORT_ITEMS.map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  data-testid={item.testId}
                  onClick={() => {
                    setExportOpen(false)
                    onExport(item.kind)
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="popover-anchor" ref={themeRef}>
          <button
            type="button"
            className={`tb-btn ${themeOpen ? 'is-active' : ''}`}
            data-testid="theme-button"
            onClick={() => {
              onThemeOpenChange(!themeOpen)
              setExportOpen(false)
            }}
            aria-expanded={themeOpen}
            title={`Theme (${shortcutKeys('settings')})`}
          >
            Theme
          </button>
          {themeOpen && (
            <ThemePanel
              style={diagramStyle}
              readOnly={readOnly}
              onChange={onStyleChange}
              customColourCount={customColourCount}
              onResetColors={onResetColors}
              onClose={() => onThemeOpenChange(false)}
            />
          )}
        </div>
        <button
          type="button"
          className="icon-btn"
          data-testid="topbar-shortcuts"
          onClick={onOpenShortcuts}
          title={`Keyboard Shortcuts (${shortcutKeys('shortcuts')})`}
          aria-label="Keyboard Shortcuts"
        >
          ?
        </button>
      </div>
    </header>
  )
}
