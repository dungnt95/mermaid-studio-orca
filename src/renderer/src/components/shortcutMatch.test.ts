import { describe, expect, it } from 'vitest'
import { matchAnyShortcut, matchShortcut, type KeyboardEventLike } from './shortcutMatch'

function ev(key: string, opts: Partial<Omit<KeyboardEventLike, 'key'>> = {}): KeyboardEventLike {
  return {
    key,
    code: opts.code,
    metaKey: opts.metaKey ?? false,
    ctrlKey: opts.ctrlKey ?? false,
    shiftKey: opts.shiftKey ?? false,
    altKey: opts.altKey ?? false
  }
}

describe('shortcutMatch', () => {
  it('matches Mod+Z and Mod+Shift+Z on macOS and non-macOS', () => {
    expect(matchShortcut(ev('z', { metaKey: true }), 'Mod+Z', true)).toBe(true)
    expect(matchShortcut(ev('z', { ctrlKey: true }), 'Mod+Z', true)).toBe(false)
    expect(matchShortcut(ev('z', { ctrlKey: true }), 'Mod+Z', false)).toBe(true)

    expect(matchShortcut(ev('Z', { metaKey: true, shiftKey: true }), 'Mod+Shift+Z', true)).toBe(
      true
    )
    expect(matchShortcut(ev('z', { metaKey: true }), 'Mod+Shift+Z', true)).toBe(false)
  })

  it('matches Mod+= even when Shift+= sends +', () => {
    expect(matchShortcut(ev('=', { metaKey: true }), 'Mod+=', true)).toBe(true)
    expect(matchShortcut(ev('+', { metaKey: true, shiftKey: true }), 'Mod+=', true)).toBe(true)
  })

  it('matches Mod+Shift+/ and bare ?', () => {
    expect(matchShortcut(ev('?', { metaKey: true, shiftKey: true }), 'Mod+Shift+/', true)).toBe(
      true
    )
    expect(matchShortcut(ev('/', { metaKey: true, shiftKey: true }), 'Mod+Shift+/', true)).toBe(
      true
    )
    expect(matchShortcut(ev('?', { shiftKey: true }), '?', true)).toBe(true)
    expect(matchShortcut(ev('?', { metaKey: true, shiftKey: true }), '?', true)).toBe(false)
  })

  it('matches Ctrl+Tab and Mod+Shift+] / [', () => {
    expect(matchShortcut(ev('Tab', { ctrlKey: true }), 'Ctrl+Tab', true)).toBe(true)
    expect(matchShortcut(ev('Tab', { ctrlKey: true, shiftKey: true }), 'Ctrl+Tab', true)).toBe(
      false
    )
    expect(
      matchShortcut(ev('Tab', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+Tab', true)
    ).toBe(true)
    expect(
      matchAnyShortcut(
        ev('}', { metaKey: true, shiftKey: true }),
        ['Ctrl+Tab', 'Mod+Shift+]'],
        true
      )
    ).toBe(true)
  })

  it('matches Mod+Alt+E and Mod+Alt+L even when macOS Option alters e.key', () => {
    expect(
      matchShortcut(ev('´', { code: 'KeyE', metaKey: true, altKey: true }), 'Mod+Alt+E', true)
    ).toBe(true)
    expect(
      matchShortcut(ev('¬', { code: 'KeyL', metaKey: true, altKey: true }), 'Mod+Alt+L', true)
    ).toBe(true)
    expect(matchShortcut(ev('e', { metaKey: true }), 'Mod+Alt+E', true)).toBe(false)
  })
})
