import { useEffect, useMemo, useState } from 'react'
import type { DiagramStyle, DiagramStylePatch } from './frontmatter'
import './theme-panel.css'

interface ThemePanelProps {
  style: DiagramStyle
  readOnly: boolean
  onChange: (patch: DiagramStylePatch) => void
  /** Nodes with their own colours (kept across theme changes). */
  customColourCount?: number
  onResetColors?: () => void
  onClose: () => void
}

type ThemeVars = Record<string, string>

interface Palette {
  fill: string
  border: string
  text: string
  line: string
  bg: string
}

interface CustomTheme {
  id: string
  name: string
  vars: ThemeVars
}

const CUSTOM_THEMES_KEY = 'mermaid-studio:custom-themes'

/** Editable variables of a custom theme: key, label. */
const CUSTOM_FIELDS = [
  ['primaryColor', 'Primary (node fill)'],
  ['primaryBorderColor', 'Primary border'],
  ['primaryTextColor', 'Primary text'],
  ['lineColor', 'Line color'],
  ['secondaryColor', 'Secondary'],
  ['tertiaryColor', 'Tertiary'],
  ['background', 'Background']
] as const

const DEFAULT_CUSTOM_VARS: ThemeVars = {
  primaryColor: '#ececff',
  primaryBorderColor: '#9370db',
  primaryTextColor: '#333333',
  lineColor: '#333333',
  secondaryColor: '#ffffde',
  tertiaryColor: '#f4f4fb',
  background: '#ffffff'
}

/** Approximate Mermaid theme palettes, used only for the mini previews. */
const PRESETS: readonly { key: string; label: string; palette: Palette }[] = [
  {
    key: 'default',
    label: 'Default',
    palette: { fill: '#f0f1fe', border: '#6a6fdc', text: '#1f2240', line: '#1f2240', bg: '#ffffff' }
  },
  {
    key: 'neutral',
    label: 'Neutral',
    palette: { fill: '#eeeeee', border: '#999999', text: '#333333', line: '#666666', bg: '#ffffff' }
  },
  {
    key: 'dark',
    label: 'Dark',
    palette: { fill: '#30335b', border: '#999de8', text: '#eeeeff', line: '#eeeeff', bg: '#13141f' }
  },
  {
    key: 'forest',
    label: 'Forest',
    palette: { fill: '#cde498', border: '#13540c', text: '#000000', line: '#008000', bg: '#ffffff' }
  },
  {
    key: 'base',
    label: 'Base',
    palette: { fill: '#fff4dd', border: '#c9a54d', text: '#333333', line: '#333333', bg: '#ffffff' }
  },
  {
    key: 'classic',
    label: 'Classic',
    palette: { fill: '#ececff', border: '#c7c7f1', text: '#131300', line: '#333333', bg: '#ffffff' }
  },
  {
    key: 'classic-dark',
    label: 'Classic dark',
    palette: { fill: '#1f2020', border: '#cccccc', text: '#e0dfdf', line: '#d3d3d3', bg: '#333333' }
  },
  {
    key: 'neo',
    label: 'Neo',
    palette: { fill: '#cccccc', border: '#b3b3b3', text: '#333333', line: '#000000', bg: '#ffffff' }
  },
  {
    key: 'neo-dark',
    label: 'Neo dark',
    palette: { fill: '#1f2020', border: '#cccccc', text: '#e0dfdf', line: '#cccccc', bg: '#333333' }
  },
  {
    key: 'redux',
    label: 'Redux',
    palette: { fill: '#cccccc', border: '#28253d', text: '#28253d', line: '#000000', bg: '#ffffff' }
  },
  {
    key: 'redux-dark',
    label: 'Redux dark',
    palette: { fill: '#333333', border: '#dddddd', text: '#eeeeee', line: '#eeeeee', bg: '#1b1b1b' }
  },
  {
    key: 'redux-color',
    label: 'Redux color',
    palette: { fill: '#ececff', border: '#6a6fdc', text: '#28253d', line: '#28253d', bg: '#ffffff' }
  },
  {
    key: 'redux-dark-color',
    label: 'Redux dark color',
    palette: { fill: '#30335b', border: '#999de8', text: '#eeeeff', line: '#eeeeff', bg: '#13141f' }
  }
]

// Mermaid's CSS sanitizer drops stacks containing hyphen keywords (ui-serif, system-ui,
// -apple-system), so only named system fonts and generic families are used here.
const FONTS: readonly { key: string; label: string; value: string | null }[] = [
  { key: 'sans', label: 'Sans', value: null },
  { key: 'serif', label: 'Serif', value: 'Georgia, "Times New Roman", Times, serif' },
  {
    key: 'mono',
    label: 'Mono',
    value: 'Menlo, Monaco, Consolas, "Courier New", monospace'
  },
  {
    key: 'rounded',
    label: 'Rounded',
    value:
      '"SF Pro Rounded", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", Nunito, "Varela Round", sans-serif'
  },
  {
    key: 'hand',
    label: 'Handwriting',
    value: '"Comic Neue", "Comic Sans MS", "Segoe Print", "Bradley Hand", cursive'
  }
]
const SANS_STACK = '"trebuchet ms", verdana, arial, sans-serif'

const LOOKS = [
  { key: 'classic', label: 'Classic' },
  { key: 'handDrawn', label: 'Hand-drawn' }
] as const

function loadCustomThemes(): CustomTheme[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_THEMES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (t): t is CustomTheme =>
        !!t && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.vars === 'object'
    )
  } catch {
    return []
  }
}

function saveCustomThemes(themes: CustomTheme[]): void {
  try {
    window.localStorage.setItem(CUSTOM_THEMES_KEY, JSON.stringify(themes))
  } catch {
    // Storage can be unavailable in a sandboxed frame; themes then last for this session.
  }
}

function paletteOf(vars: ThemeVars): Palette {
  return {
    fill: vars.primaryColor ?? '#ececff',
    border: vars.primaryBorderColor ?? '#9370db',
    text: vars.primaryTextColor ?? '#333333',
    line: vars.lineColor ?? '#333333',
    bg: vars.background ?? '#ffffff'
  }
}

function sameVars(a: ThemeVars, b: ThemeVars): boolean {
  return CUSTOM_FIELDS.every(([k]) => (a[k] ?? '').toLowerCase() === (b[k] ?? '').toLowerCase())
}

function MiniPreview({ palette }: { palette: Palette }): React.JSX.Element {
  return (
    <svg className="tp-mini" viewBox="0 0 96 48" aria-hidden="true">
      <rect width="96" height="48" fill={palette.bg} />
      <rect
        x="6"
        y="14"
        width="30"
        height="20"
        rx="4"
        fill={palette.fill}
        stroke={palette.border}
      />
      <rect
        x="60"
        y="14"
        width="30"
        height="20"
        rx="4"
        fill={palette.fill}
        stroke={palette.border}
      />
      <line x1="36" y1="24" x2="55" y2="24" stroke={palette.line} strokeWidth="1.5" />
      <path d="M55 20.5 L60 24 L55 27.5 Z" fill={palette.line} />
      <line
        x1="14"
        y1="24"
        x2="28"
        y2="24"
        stroke={palette.text}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <line
        x1="68"
        y1="24"
        x2="82"
        y2="24"
        stroke={palette.text}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  )
}

function stripFont(vars: ThemeVars): ThemeVars {
  const rest = { ...vars }
  delete rest.fontFamily
  return rest
}

function newId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function ThemePanel({
  style,
  readOnly,
  onChange,
  customColourCount = 0,
  onResetColors,
  onClose
}: ThemePanelProps): React.JSX.Element {
  const [customs, setCustoms] = useState<CustomTheme[]>(loadCustomThemes)
  const [editing, setEditing] = useState<CustomTheme | null>(null)

  const font = style.themeVariables.fontFamily
  const fontOnly: ThemeVars | null = font ? { fontFamily: font } : null
  const activeCustom =
    style.theme === 'base' ? customs.find((t) => sameVars(t.vars, style.themeVariables)) : undefined
  const activeKey = style.theme === null ? 'auto' : activeCustom ? null : style.theme
  const activeFont = FONTS.find((f) => f.value === (font ?? null))?.key ?? null
  const look = style.look === 'handDrawn' ? 'handDrawn' : 'classic'

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      if (editing) setEditing(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [editing, onClose])

  const commitCustoms = (next: CustomTheme[]): void => {
    setCustoms(next)
    saveCustomThemes(next)
  }

  const applyCustom = (theme: CustomTheme): void =>
    onChange({ theme: 'base', themeVariables: { ...theme.vars, ...fontOnly } })

  const saveEditing = (): void => {
    if (!editing) return
    const name = editing.name.trim() || 'Custom theme'
    const saved = { ...editing, name }
    commitCustoms(
      customs.some((t) => t.id === saved.id)
        ? customs.map((t) => (t.id === saved.id ? saved : t))
        : [...customs, saved]
    )
    setEditing(null)
    if (!readOnly) applyCustom(saved)
  }

  const deleteEditing = (): void => {
    if (!editing) return
    commitCustoms(customs.filter((t) => t.id !== editing.id))
    setEditing(null)
  }

  const editorPalette = useMemo(() => (editing ? paletteOf(editing.vars) : null), [editing])

  return (
    <div className="theme-panel" role="dialog" aria-label="Theme" data-testid="theme-panel">
      <div className="tp-header">
        <span className="tp-title">Theme</span>
        {readOnly && <span className="tp-note">Read-only</span>}
      </div>

      <fieldset className="tp-section" disabled={readOnly}>
        <legend className="tp-label">Diagram theme</legend>
        <div className="tp-cards">
          <button
            type="button"
            className={`tp-card tp-card-auto ${activeKey === 'auto' ? 'is-active' : ''}`}
            aria-pressed={activeKey === 'auto'}
            data-testid="theme-auto"
            onClick={() => onChange({ theme: null, themeVariables: fontOnly })}
          >
            <svg className="tp-mini" viewBox="0 0 96 48" aria-hidden="true">
              <rect width="48" height="48" fill="#ffffff" />
              <rect x="48" width="48" height="48" fill="#333333" />
              <rect x="10" y="14" width="28" height="20" rx="4" fill="#ececff" stroke="#9370db" />
              <rect x="58" y="14" width="28" height="20" rx="4" fill="#1f2020" stroke="#cccccc" />
            </svg>
            <span className="tp-card-name">Auto (follow Orca)</span>
          </button>
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`tp-card ${activeKey === p.key ? 'is-active' : ''}`}
              aria-pressed={activeKey === p.key}
              data-testid={`theme-${p.key}`}
              onClick={() => onChange({ theme: p.key, themeVariables: fontOnly })}
            >
              <MiniPreview palette={p.palette} />
              <span className="tp-card-name">{p.label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="tp-section" disabled={readOnly}>
        <legend className="tp-label">Custom themes</legend>
        <div className="tp-list">
          {customs.map((t) => (
            <div
              key={t.id}
              className={`tp-custom ${activeCustom?.id === t.id ? 'is-active' : ''}`}
              data-testid="custom-theme"
            >
              <button
                type="button"
                className="tp-custom-apply"
                aria-pressed={activeCustom?.id === t.id}
                onClick={() => applyCustom(t)}
              >
                <MiniPreview palette={paletteOf(t.vars)} />
                <span className="tp-card-name">{t.name}</span>
              </button>
              <button
                type="button"
                className="tp-link"
                onClick={() => setEditing({ ...t, vars: { ...t.vars } })}
              >
                Edit
              </button>
            </div>
          ))}
          {customs.length === 0 && !editing && <p className="tp-empty">No custom themes yet.</p>}
        </div>

        {editing ? (
          <div className="tp-editor" data-testid="custom-editor">
            <label className="tp-field">
              <span>Name</span>
              <input
                type="text"
                value={editing.name}
                maxLength={40}
                autoFocus
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </label>
            <div className="tp-colors">
              {CUSTOM_FIELDS.map(([key, label]) => (
                <label key={key} className="tp-color">
                  <span>{label}</span>
                  <span className="tp-color-inputs">
                    <input
                      type="color"
                      value={editing.vars[key] ?? '#000000'}
                      onChange={(e) =>
                        setEditing({ ...editing, vars: { ...editing.vars, [key]: e.target.value } })
                      }
                    />
                    <code>{editing.vars[key]}</code>
                  </span>
                </label>
              ))}
            </div>
            {editorPalette && <MiniPreview palette={editorPalette} />}
            <div className="tp-actions">
              <button type="button" className="tp-btn tp-btn-primary" onClick={saveEditing}>
                Save
              </button>
              <button type="button" className="tp-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              {customs.some((t) => t.id === editing.id) && (
                <button type="button" className="tp-btn tp-btn-danger" onClick={deleteEditing}>
                  Delete
                </button>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="tp-btn tp-create"
            data-testid="custom-create"
            onClick={() =>
              setEditing({ id: newId(), name: 'My theme', vars: { ...DEFAULT_CUSTOM_VARS } })
            }
          >
            + Create new
          </button>
        )}
      </fieldset>

      <fieldset className="tp-section" disabled={readOnly}>
        <legend className="tp-label">Diagram style</legend>
        <div className="tp-segmented" role="group" aria-label="Diagram style">
          {LOOKS.map((l) => (
            <button
              key={l.key}
              type="button"
              className={`tp-seg ${look === l.key ? 'is-active' : ''}`}
              aria-pressed={look === l.key}
              data-testid={`look-${l.key}`}
              onClick={() => onChange({ look: l.key === 'classic' ? null : l.key })}
            >
              {l.label}
            </button>
          ))}
        </div>
      </fieldset>

      {customColourCount > 0 && onResetColors && (
        <div className="tp-reset" data-testid="custom-colours-row">
          <p className="tp-empty" data-testid="custom-colours-note">
            {customColourCount === 1
              ? '1 node has custom colours'
              : `${customColourCount} nodes have custom colours`}{' '}
            — kept when you change theme.
          </p>
          <button
            type="button"
            className="tp-reset-btn"
            data-testid="reset-colours"
            disabled={readOnly}
            onClick={onResetColors}
          >
            Reset custom colours
          </button>
        </div>
      )}

      <fieldset className="tp-section" disabled={readOnly}>
        <legend className="tp-label">Diagram font</legend>
        <div className="tp-fonts">
          {FONTS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`tp-font ${activeFont === f.key ? 'is-active' : ''}`}
              aria-pressed={activeFont === f.key}
              data-testid={`font-${f.key}`}
              title={f.label}
              onClick={() =>
                onChange({
                  themeVariables: {
                    ...stripFont(style.themeVariables),
                    ...(f.value ? { fontFamily: f.value } : {})
                  }
                })
              }
            >
              <span className="tp-font-aa" style={{ fontFamily: f.value ?? SANS_STACK }}>
                Aa
              </span>
              <span className="tp-font-name">{f.label}</span>
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
