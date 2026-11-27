import { describe, expect, it } from 'vitest'
import { fillProps, normalizeColor, parseFill, parseStroke, strokeProps } from './menuStyle'

describe('parseFill / fillProps', () => {
  it('maps the current fill to a tab', () => {
    expect(parseFill(undefined)).toEqual({ mode: 'fill', color: undefined })
    expect(parseFill('#FFC943')).toEqual({ mode: 'fill', color: '#ffc943' })
    expect(parseFill('#ffc94333')).toEqual({ mode: 'transparent', color: '#ffc943' })
    expect(parseFill('none')).toEqual({ mode: 'none', color: undefined })
    expect(parseFill('transparent').mode).toBe('none')
  })

  it('writes hex8 for Transparent and fill:none for No fill', () => {
    expect(fillProps('fill', '#ffc943')).toEqual({ fill: '#ffc943' })
    expect(fillProps('transparent', '#ffc943')).toEqual({ fill: '#ffc94333' })
    expect(fillProps('none', '#ffc943')).toEqual({ fill: 'none' })
    expect(fillProps('fill', undefined)).toEqual({ fill: '#3dadff' })
  })

  it('normalises short and alpha hex', () => {
    expect(normalizeColor('#abc')).toBe('#aabbcc')
    expect(normalizeColor('#AABBCC80')).toBe('#aabbcc')
  })
})

describe('parseStroke / strokeProps', () => {
  it('maps current stroke styles to a tab', () => {
    expect(parseStroke({}).mode).toBe('solid')
    expect(parseStroke({ stroke: '#f24822', 'stroke-dasharray': '5 5' })).toEqual({
      mode: 'dashed',
      color: '#f24822'
    })
    expect(parseStroke({ stroke: 'none' }).mode).toBe('none')
    expect(parseStroke({ stroke: '#f24822', 'stroke-width': '0' }).mode).toBe('none')
    expect(parseStroke({ 'stroke-dasharray': '0' }).mode).toBe('solid')
  })

  it('solid drops the dasharray, dashed sets it, none removes the stroke', () => {
    expect(strokeProps('solid', '#f24822', {})).toEqual({
      stroke: '#f24822',
      'stroke-dasharray': null
    })
    expect(strokeProps('dashed', '#f24822', {})).toEqual({
      stroke: '#f24822',
      'stroke-dasharray': '5 5'
    })
    expect(strokeProps('none', '#f24822', {})).toEqual({ stroke: 'none', 'stroke-dasharray': null })
  })

  it('restores a visible width when coming back from width 0', () => {
    expect(strokeProps('solid', '#f24822', { 'stroke-width': '0' })['stroke-width']).toBe('2px')
    expect(strokeProps('solid', '#f24822', { 'stroke-width': '3px' })['stroke-width']).toBe(
      undefined
    )
  })
})
