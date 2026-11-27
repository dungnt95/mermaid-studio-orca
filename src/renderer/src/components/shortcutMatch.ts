export interface KeyboardEventLike {
  key: string
  code?: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export function isPlainInputElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false
  if (target.closest('.cm-content')) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false
  if (target.closest('.cm-content')) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function matchShortcut(
  e: KeyboardEventLike,
  combo: string,
  isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
): boolean {
  const parts = combo.split('+')
  const keyToken = parts[parts.length - 1]
  const mods = new Set(parts.slice(0, -1))

  const needMod = mods.has('Mod')
  const needCtrl = mods.has('Ctrl')
  const needShift = mods.has('Shift')
  const needAlt = mods.has('Alt')

  const hasMod = isMac ? e.metaKey : e.ctrlKey
  if (needMod && !hasMod) return false
  if (!needMod && !needCtrl && (e.metaKey || e.ctrlKey)) return false
  if (needCtrl) {
    if (!e.ctrlKey) return false
    if (isMac && e.metaKey) return false
  }
  if (needMod && isMac && e.ctrlKey) return false
  if (needMod && !isMac && e.metaKey) return false
  if (Boolean(e.altKey) !== needAlt) return false

  // Special case: '?' may arrive with shiftKey=true on US keyboards even though combo has no Shift+
  if (keyToken === '?') {
    return e.key === '?'
  }

  if (Boolean(e.shiftKey) !== needShift) {
    // Allow '+' when combo is Mod+= (Shift+= produces '+' on US keyboards)
    if (!(keyToken === '=' && e.key === '+')) {
      return false
    }
  }

  const lowerKey = e.key.toLowerCase()
  switch (keyToken) {
    case '/':
      return e.key === '/' || e.key === '?' || e.code === 'Slash'
    case '=':
      return e.key === '=' || e.key === '+' || e.code === 'Equal'
    case '-':
      return e.key === '-' || e.key === '_' || e.code === 'Minus'
    case '\\':
      return e.key === '\\' || e.key === '|' || e.code === 'Backslash'
    case ',':
      return e.key === ',' || e.key === '<' || e.code === 'Comma'
    case ']':
      return e.key === ']' || e.key === '}' || e.code === 'BracketRight'
    case '[':
      return e.key === '[' || e.key === '{' || e.code === 'BracketLeft'
    case 'Tab':
      return e.key === 'Tab'
    default:
      return (
        lowerKey === keyToken.toLowerCase() ||
        (/^[a-z]$/i.test(keyToken) && e.code === `Key${keyToken.toUpperCase()}`)
      )
  }
}

export function matchAnyShortcut(
  e: KeyboardEventLike,
  combos: readonly string[],
  isMac?: boolean
): boolean {
  return combos.some((c) => matchShortcut(e, c, isMac))
}
