/** Shared Lucide props (18px, 1.75px stroke) for canvas context toolbar icons. */
export const LUCIDE_ICON_PROPS = {
  size: 18,
  strokeWidth: 1.75,
  'aria-hidden': true as const
}

/** Shared SVG attributes for custom icons matching Lucide's 24x24 / 1.75px stroke language. */
export const CUSTOM_ICON_PROPS = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const
}
