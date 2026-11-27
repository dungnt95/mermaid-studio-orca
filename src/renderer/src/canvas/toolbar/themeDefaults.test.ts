import { describe, expect, it } from 'vitest'
import { cssColorToHex } from './themeDefaults'

describe('cssColorToHex', () => {
  it('converts computed rgb colours', () => {
    expect(cssColorToHex('rgb(236, 236, 255)')).toBe('#ececff')
    expect(cssColorToHex('rgba(147, 112, 219, 1)')).toBe('#9370db')
  })
  it('ignores transparent / unsupported values', () => {
    expect(cssColorToHex('rgba(0, 0, 0, 0)')).toBeUndefined()
    expect(cssColorToHex('none')).toBeUndefined()
  })
})
