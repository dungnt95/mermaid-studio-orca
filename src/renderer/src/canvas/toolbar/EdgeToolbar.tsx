import type { StyleProps } from '../../../../core/ops'
import { tipLabel } from './tipLabel'
import { ToolbarTooltips } from './Tooltip'
import { shortcutKeys } from '../../shortcuts'
import type { EdgeCurve, EdgeHead, EdgeLine } from '../opRunner'
import { ColorPopover } from './ColorPopover'
import { handleMenuKeyDown } from './menuNav'
import {
  ArrowTypeIcon,
  CurveStyleIcon,
  EdgeColorIcon,
  EditLabelIcon,
  LineStyleIcon,
  PlayCircleIcon,
  ShowInCodeIcon,
  TrashOutlineIcon
} from './ToolbarIcons'

export type EdgeMenuKind = 'arrow' | 'line' | 'edgeColor' | 'animation' | 'curve' | null

export interface EdgeAppearanceInfo {
  head: EdgeHead
  both: boolean
  line: EdgeLine
  edgeId?: string
  animate?: boolean
  animation?: 'fast' | 'slow'
  curve?: EdgeCurve
}

export interface EdgeToolbarProps {
  selectedEdgeCount: number
  appearance: EdgeAppearanceInfo
  primaryEdgeStyle: StyleProps
  edgeCurves: readonly EdgeCurve[]
  openMenu: EdgeMenuKind
  onToggleMenu: (menu: Exclude<EdgeMenuKind, null>) => void
  onCloseMenu: () => void
  onEditLabel: () => void
  onSetArrow: (head: EdgeHead, both: boolean) => void
  onSetLine: (line: EdgeLine) => void
  onApplyStyle: (props: StyleProps | null) => void
  onSetAnimation: (mode: 'off' | 'fast' | 'slow') => void
  onSetCurve: (curve: EdgeCurve | null) => void
  onShowInCode: () => void
  onDelete: () => void
}

const HEAD_OPTIONS: readonly { id: EdgeHead; label: string }[] = [
  { id: 'arrow', label: 'Arrow' },
  { id: 'none', label: 'None' },
  { id: 'circle', label: 'Circle' },
  { id: 'cross', label: 'Cross' }
]

const LINE_OPTIONS: readonly { id: EdgeLine; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'thick', label: 'Thick' },
  { id: 'dotted', label: 'Dotted' },
  { id: 'invisible', label: 'Invisible' }
]

const CURVE_LABELS: Record<EdgeCurve, string> = {
  basis: 'Basis',
  linear: 'Linear',
  step: 'Step',
  stepBefore: 'Step Before',
  stepAfter: 'Step After',
  cardinal: 'Cardinal',
  catmullRom: 'Catmull-Rom',
  monotoneX: 'Monotone X',
  monotoneY: 'Monotone Y',
  natural: 'Natural',
  bumpX: 'Bump X',
  bumpY: 'Bump Y'
}

function CurvePreview({ curve }: { curve: EdgeCurve }): React.JSX.Element {
  let d = 'M 2 11 C 7 11, 13 3, 18 3'
  if (curve === 'linear') d = 'M 2 11 L 18 3'
  else if (curve === 'step') d = 'M 2 11 H 10 V 3 H 18'
  else if (curve === 'stepBefore') d = 'M 2 11 V 3 H 18'
  else if (curve === 'stepAfter') d = 'M 2 11 H 18 V 3'
  else if (curve === 'bumpX') d = 'M 2 11 C 10 11, 10 3, 18 3'
  else if (curve === 'bumpY') d = 'M 2 11 C 2 7, 18 7, 18 3'
  else if (curve === 'cardinal' || curve === 'catmullRom') d = 'M 2 11 Q 8 2, 10 7 T 18 3'
  return (
    <svg
      width="20"
      height="14"
      viewBox="0 0 20 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  )
}

function LinePreview({ line }: { line: EdgeLine }): React.JSX.Element {
  return (
    <svg
      width="22"
      height="12"
      viewBox="0 0 22 12"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line
        x1="2"
        y1="6"
        x2="20"
        y2="6"
        strokeWidth={line === 'thick' ? 2.4 : 1.5}
        strokeDasharray={line === 'dotted' ? '2.5 2.5' : line === 'invisible' ? '1.5 3' : undefined}
        opacity={line === 'invisible' ? 0.45 : 1}
      />
    </svg>
  )
}

function HeadPreview({ head, both }: { head: EdgeHead; both: boolean }): React.JSX.Element {
  return (
    <svg
      width="22"
      height="12"
      viewBox="0 0 22 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="2" y1="6" x2={head === 'circle' ? '16' : '19'} y2="6" />
      {head === 'arrow' && <polyline points="15.5,2.5 19.5,6 15.5,9.5" />}
      {both && head === 'arrow' && <polyline points="6.5,2.5 2.5,6 6.5,9.5" />}
      {head === 'circle' && <circle cx="18" cy="6" r="2" fill="var(--bg-surface)" />}
      {head === 'cross' && (
        <>
          <line x1="16" y1="3.5" x2="20" y2="8.5" />
          <line x1="20" y1="3.5" x2="16" y2="8.5" />
        </>
      )}
    </svg>
  )
}

export function EdgeToolbar({
  selectedEdgeCount,
  appearance,
  primaryEdgeStyle,
  edgeCurves,
  openMenu,
  onToggleMenu,
  onCloseMenu,
  onEditLabel,
  onSetArrow,
  onSetLine,
  onApplyStyle,
  onSetAnimation,
  onSetCurve,
  onShowInCode,
  onDelete
}: EdgeToolbarProps): React.JSX.Element {
  const isSingle = selectedEdgeCount === 1
  const animState: 'off' | 'fast' | 'slow' = appearance.animate
    ? appearance.animation === 'slow'
      ? 'slow'
      : 'fast'
    : 'off'

  return (
    <>
      <ToolbarTooltips />
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Edit edge label"
        data-tip={tipLabel('Edit label', shortcutKeys('rename'))}
        disabled={!isSingle}
        onClick={onEditLabel}
      >
        <EditLabelIcon />
      </button>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Arrow type */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'arrow' ? 'is-open' : ''}`}
          aria-label="Change arrow type"
          data-tip="Arrow type"
          aria-expanded={openMenu === 'arrow'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('arrow')}
        >
          <ArrowTypeIcon />
        </button>

        {openMenu === 'arrow' && (
          <div
            className="canvas-popover-menu"
            role="menu"
            aria-label="Arrow types"
            onKeyDown={(e) => handleMenuKeyDown(e, onCloseMenu)}
          >
            {HEAD_OPTIONS.map((opt) => {
              const isSelected = appearance.head === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  aria-label={`Arrow head: ${opt.label}`}
                  className={`canvas-menu-item ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onCloseMenu()
                    onSetArrow(opt.id, appearance.both && opt.id !== 'none')
                  }}
                >
                  <span className="canvas-menu-check" aria-hidden="true">
                    {isSelected ? '✓' : ''}
                  </span>
                  <HeadPreview head={opt.id} both={appearance.both} />
                  <span>{opt.label}</span>
                </button>
              )
            })}
            <div className="canvas-menu-sep" role="separator" />
            <label className="canvas-menu-toggle">
              <span>Both ends</span>
              <input
                type="checkbox"
                aria-label="Both ends"
                checked={appearance.both}
                onChange={(e) => onSetArrow(appearance.head, e.target.checked)}
              />
            </label>
          </div>
        )}
      </div>

      {/* Line style */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'line' ? 'is-open' : ''}`}
          aria-label="Change line style"
          data-tip="Line style"
          aria-expanded={openMenu === 'line'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('line')}
        >
          <LineStyleIcon />
        </button>

        {openMenu === 'line' && (
          <div
            className="canvas-popover-menu"
            role="menu"
            aria-label="Line styles"
            onKeyDown={(e) => handleMenuKeyDown(e, onCloseMenu)}
          >
            {LINE_OPTIONS.map((opt) => {
              const isSelected = appearance.line === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  aria-label={`Line style: ${opt.label}`}
                  className={`canvas-menu-item ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onCloseMenu()
                    onSetLine(opt.id)
                  }}
                >
                  <span className="canvas-menu-check" aria-hidden="true">
                    {isSelected ? '✓' : ''}
                  </span>
                  <LinePreview line={opt.id} />
                  <span>{opt.label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Edge color */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'edgeColor' ? 'is-open' : ''}`}
          aria-label="Edge color"
          data-tip="Edge color"
          aria-expanded={openMenu === 'edgeColor'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('edgeColor')}
        >
          <EdgeColorIcon color={primaryEdgeStyle.stroke} />
        </button>

        {openMenu === 'edgeColor' && (
          <ColorPopover
            title="Edge color"
            color={primaryEdgeStyle.stroke}
            colorAriaLabel="Edge stroke"
            hexAriaLabel="Edge stroke hex"
            clearAriaLabel="Clear edge style"
            strokeWidth={primaryEdgeStyle['stroke-width'] ?? '2px'}
            strokeWidthAriaLabel="Edge stroke width"
            onSelectColor={(color) => onApplyStyle({ stroke: color })}
            onSelectStrokeWidth={(width) => onApplyStyle({ 'stroke-width': width })}
            onClear={() => onApplyStyle(null)}
          />
        )}
      </div>

      {/* Animation */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'animation' || animState !== 'off' ? 'is-open' : ''}`}
          aria-label="Edge animation"
          data-tip="Animation"
          aria-expanded={openMenu === 'animation'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('animation')}
        >
          <PlayCircleIcon />
        </button>

        {openMenu === 'animation' && (
          <div
            className="canvas-popover-menu"
            role="menu"
            aria-label="Edge animation"
            onKeyDown={(e) => handleMenuKeyDown(e, onCloseMenu)}
          >
            {(['off', 'fast', 'slow'] as const).map((mode) => {
              const isSelected = animState === mode
              return (
                <button
                  key={mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  aria-label={`Animation: ${mode}`}
                  className={`canvas-menu-item ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onCloseMenu()
                    onSetAnimation(mode)
                  }}
                >
                  <span className="canvas-menu-check" aria-hidden="true">
                    {isSelected ? '✓' : ''}
                  </span>
                  <span>{mode === 'off' ? 'Off' : mode === 'fast' ? 'Fast' : 'Slow'}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Curve */}
      <div className="canvas-popover-wrap">
        <button
          type="button"
          className={`canvas-tb-btn ${openMenu === 'curve' ? 'is-open' : ''}`}
          aria-label="Edge curve"
          data-tip="Curve"
          aria-expanded={openMenu === 'curve'}
          aria-haspopup="menu"
          onClick={() => onToggleMenu('curve')}
        >
          <CurveStyleIcon />
        </button>

        {openMenu === 'curve' && (
          <div
            className="canvas-popover-menu"
            role="menu"
            aria-label="Edge curves"
            onKeyDown={(e) => handleMenuKeyDown(e, onCloseMenu)}
          >
            <button
              type="button"
              role="menuitemradio"
              aria-checked={!appearance.curve}
              aria-label="Curve: Default"
              className={`canvas-menu-item ${!appearance.curve ? 'is-selected' : ''}`}
              onClick={() => {
                onCloseMenu()
                onSetCurve(null)
              }}
            >
              <span className="canvas-menu-check" aria-hidden="true">
                {!appearance.curve ? '✓' : ''}
              </span>
              <span>Default</span>
            </button>
            <div className="canvas-menu-sep" role="separator" />
            {edgeCurves.map((c) => {
              const isSelected = appearance.curve === c
              return (
                <button
                  key={c}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  aria-label={`Curve: ${CURVE_LABELS[c] ?? c}`}
                  className={`canvas-menu-item ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onCloseMenu()
                    onSetCurve(c)
                  }}
                >
                  <span className="canvas-menu-check" aria-hidden="true">
                    {isSelected ? '✓' : ''}
                  </span>
                  <CurvePreview curve={c} />
                  <span>{CURVE_LABELS[c] ?? c}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Show in code */}
      <button
        type="button"
        className="canvas-tb-btn"
        aria-label="Show in code"
        data-tip={tipLabel('Show in code', shortcutKeys('showInCode'))}
        onClick={onShowInCode}
      >
        <ShowInCodeIcon />
      </button>

      <span className="canvas-tb-divider" aria-hidden="true" />

      {/* Delete */}
      <button
        type="button"
        className="canvas-tb-btn is-danger"
        aria-label="Delete selected edge"
        data-tip={tipLabel('Delete', shortcutKeys('delete'))}
        onClick={onDelete}
      >
        <TrashOutlineIcon />
      </button>
    </>
  )
}
