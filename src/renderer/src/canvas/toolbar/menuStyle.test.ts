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

import { deriveStroke, withDerivedStroke } from './menuStyle'

describe('deriveStroke', () => {
  it('darkens by 25 lightness points keeping hue', () => {
    expect(deriveStroke('#f24822')).toBe('#8c2008')
    expect(deriveStroke('#FFFFFF')).toBe('#bfbfbf')
  })
  it('clamps to 10% and lightens very dark colours', () => {
    expect(deriveStroke('#333333')).toBe('#1a1a1a')
    expect(deriveStroke('#000000')).toBe('#404040')
  })
})

describe('withDerivedStroke', () => {
  const base = { defaultFill: '#ececff', defaultStroke: '#9370db' }
  const eff = (fill: string, stroke: string): { fill: string; stroke: string } => ({ fill, stroke })
  it('derives a stroke when none is set (plain node)', () => {
    expect(
      withDerivedStroke(
        { fill: '#f24822' },
        { ...base, declared: {}, effective: eff('#ececff', '#9370db') }
      )
    ).toEqual({ fill: '#f24822', stroke: '#8c2008' })
  })
  it('derives from the opaque colour for transparent fills', () => {
    expect(
      withDerivedStroke({ fill: '#f2482233' }, { ...base, declared: {}, effective: null })
    ).toEqual({ fill: '#f2482233', stroke: '#8c2008' })
  })
  it('lightens very dark colours', () => {
    expect(
      withDerivedStroke({ fill: '#000000' }, { ...base, declared: {}, effective: null })
    ).toEqual({
      fill: '#000000',
      stroke: '#404040'
    })
  })
  it('keeps an explicit style stroke', () => {
    const props = { fill: '#66d575' }
    expect(
      withDerivedStroke(props, {
        ...base,
        declared: { stroke: '#3dadff' },
        effective: eff('#8c2008', '#3dadff')
      })
    ).toBe(props)
  })
  it('keeps a classDef stroke (effective differs from theme, nothing declared)', () => {
    const props = { fill: '#66d575' }
    expect(
      withDerivedStroke(props, { ...base, declared: {}, effective: eff('#f8d7da', '#2b4c7e') })
    ).toBe(props)
  })
  it('follows the fill when the stroke was auto-derived', () => {
    expect(
      withDerivedStroke(
        { fill: '#66d575' },
        { ...base, declared: { stroke: '#8c2008' }, effective: eff('#f24822', '#8c2008') }
      )
    ).toEqual({ fill: '#66d575', stroke: deriveStroke('#66d575') })
  })
  it('leaves stroke on No fill', () => {
    const props = { fill: 'none' }
    expect(withDerivedStroke(props, { ...base, declared: {}, effective: null })).toBe(props)
  })
  it('reset removes an auto-derived stroke only', () => {
    expect(
      withDerivedStroke(
        { fill: null },
        { ...base, declared: { stroke: '#8c2008' }, effective: eff('#f24822', '#8c2008') }
      )
    ).toEqual({ fill: null, stroke: null })
    const props = { fill: null }
    expect(
      withDerivedStroke(props, {
        ...base,
        declared: { stroke: '#3dadff' },
        effective: eff('#f24822', '#3dadff')
      })
    ).toBe(props)
  })
})
