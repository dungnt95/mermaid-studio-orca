/**
 * Single source of truth for keyboard shortcuts. Used by the Shortcuts help
 * dialog and toolbar tooltips. Handlers live where the
 * state lives (app shell, preview, canvas overlay); keep this table in sync.
 * Save (Mod+S) is handled by Orca and deliberately absent.
 *
 * `keys` uses `Mod` for Cmd (macOS) / Ctrl (others).
 */
export type ShortcutScope = 'global' | 'canvas' | 'editor'

export interface ShortcutDef {
  id: string
  keys: string[]
  scope: ShortcutScope
  label: string
}

const isMacPlatform = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)

export const SHORTCUTS: readonly ShortcutDef[] = [
  // Global (app shell)
  {
    id: 'undo',
    keys: ['Mod+Z'],
    scope: 'global',
    label: 'Undo (code and canvas edits share one history)'
  },
  {
    id: 'redo',
    keys: isMacPlatform ? ['Mod+Shift+Z'] : ['Mod+Shift+Z', 'Mod+Y'],
    scope: 'global',
    label: 'Redo'
  },
  { id: 'settings', keys: ['Mod+,'], scope: 'global', label: 'Theme' },
  { id: 'exportPng', keys: ['Mod+Shift+E'], scope: 'global', label: 'Export PNG (2×)' },
  { id: 'toggleEdit', keys: ['Mod+Alt+E'], scope: 'global', label: 'Toggle visual edit mode' },
  { id: 'layoutPicker', keys: ['Mod+Alt+L'], scope: 'global', label: 'Choose layout' },
  { id: 'focusEditor', keys: ['Mod+1'], scope: 'global', label: 'Focus code editor' },
  { id: 'focusCanvas', keys: ['Mod+2'], scope: 'global', label: 'Focus canvas' },
  { id: 'zoomIn', keys: ['Mod+='], scope: 'global', label: 'Zoom in diagram' },
  { id: 'zoomOut', keys: ['Mod+-'], scope: 'global', label: 'Zoom out diagram' },
  { id: 'zoomReset', keys: ['Mod+0'], scope: 'global', label: 'Zoom to 100%' },
  {
    id: 'shortcuts',
    keys: ['Mod+Shift+/', '?'],
    scope: 'global',
    label: 'Show keyboard shortcuts'
  },
  { id: 'zoomFit', keys: ['Mod+9'], scope: 'global', label: 'Fit diagram' },

  // Canvas (edit mode, focus not in a text field)
  { id: 'selectAll', keys: ['Mod+A'], scope: 'canvas', label: 'Select all nodes' },
  { id: 'deselect', keys: ['Escape'], scope: 'canvas', label: 'Deselect / cancel' },
  { id: 'delete', keys: ['Backspace', 'Delete'], scope: 'canvas', label: 'Delete selection' },
  { id: 'rename', keys: ['Enter', 'F2'], scope: 'canvas', label: 'Edit label' },
  { id: 'addNode', keys: ['Tab'], scope: 'canvas', label: 'Add connected node after selection' },
  { id: 'duplicate', keys: ['Mod+D'], scope: 'canvas', label: 'Duplicate node' },
  { id: 'connect', keys: ['C'], scope: 'canvas', label: 'Connect: then click target node' },
  { id: 'group', keys: ['Mod+G'], scope: 'canvas', label: 'Group selection into subgraph' },
  { id: 'ungroup', keys: ['Mod+Shift+G'], scope: 'canvas', label: 'Ungroup subgraph' },
  { id: 'moveUp', keys: ['Alt+ArrowUp'], scope: 'canvas', label: 'Move statement up' },
  { id: 'moveDown', keys: ['Alt+ArrowDown'], scope: 'canvas', label: 'Move statement down' },
  { id: 'showInCode', keys: ['Mod+Enter'], scope: 'canvas', label: 'Show selection in code' },
  {
    id: 'nudge',
    keys: ['Arrow keys', 'Shift+Arrow keys'],
    scope: 'canvas',
    label: 'Nudge node (Manual layout: 1px / 10px)'
  },
  { id: 'pan', keys: ['Space+Drag'], scope: 'canvas', label: 'Pan canvas' },
  { id: 'scroll', keys: ['Scroll'], scope: 'canvas', label: 'Pan canvas' },
  { id: 'scrollHorizontal', keys: ['Shift+Scroll'], scope: 'canvas', label: 'Pan horizontally' },
  { id: 'scrollZoom', keys: ['Mod+Scroll', 'Pinch'], scope: 'canvas', label: 'Zoom at pointer' },
  { id: 'toggleEditCanvas', keys: ['E'], scope: 'canvas', label: 'Toggle visual edit mode' },

  // Editor (CodeMirror defaults worth surfacing)
  { id: 'find', keys: ['Mod+F'], scope: 'editor', label: 'Find / replace in code' },
  { id: 'toggleComment', keys: ['Mod+/ (in editor)'], scope: 'editor', label: 'Toggle %% comment' }
]

export function shortcutKeys(id: string): string {
  const def = SHORTCUTS.find((s) => s.id === id)
  if (!def) return ''
  return formatKeys(def.keys[0])
}

export function formatKeys(keys: string): string {
  const mac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
  return keys
    .replace(/Mod\+/g, mac ? '⌘' : 'Ctrl+')
    .replace(/Shift\+/g, mac ? '⇧' : 'Shift+')
    .replace(/Alt\+/g, mac ? '⌥' : 'Alt+')
    .replace(/Ctrl\+/g, mac ? '⌃' : 'Ctrl+')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
}
