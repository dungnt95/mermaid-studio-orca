import { useRef } from 'react'
import type { NodeStyleProps, StyleProps } from '../../../../core/ops'
import { type StrokeMode, isHexColor, parseStroke, strokeProps } from './menuStyle'
import { ColorGrid, StyleTabs, type StyleTab } from './SwatchMenu'
import { ToolbarPopover } from './ToolbarPopover'

const TABS: readonly StyleTab<StrokeMode>[] = [
  { id: 'solid', label: 'Solid', icon: 'tbc-ico-stroke-solid' },
  { id: 'dashed', label: 'Dashed', icon: 'tbc-ico-stroke-dashed' },
  { id: 'none', label: 'None', icon: 'tbc-ico-stroke-none' }
]

export interface BorderMenuProps {
  /** Theme default colour (`#rrggbb`) shown on the Default swatch. */
  defaultColor: string | undefined
  style: StyleProps
  /** True when the node renders with the theme default border and declares none of its own. */
  isDefault: boolean
  onApplyStyle: (props: NodeStyleProps) => void
  onClose: () => void
}

/**
 * Stroke popover (Figma 7:1681). Solid -> stroke colour, no dasharray; Dashed -> `stroke-dasharray`;
 * None -> `stroke:none`. Stroke width is left alone. Picking a swatch on the "None" tab switches
 * back to a solid border.
 */
export function BorderMenu({
  style,
  isDefault,
  defaultColor,
  onApplyStyle,
  onClose
}: BorderMenuProps): React.JSX.Element {
  const { mode, color } = parseStroke(style)
  const lastColor = useRef<string | undefined>(color)
  const baseColor = (): string | undefined => (isHexColor(color) ? color : lastColor.current)

  return (
    <ToolbarPopover label="Border style" className="tbc-popover" onClose={onClose}>
      <StyleTabs
        tabs={TABS}
        value={mode}
        variant="stroke"
        divider={mode !== 'none'}
        onChange={(next) => onApplyStyle(strokeProps(next, baseColor(), style))}
      />
      {mode !== 'none' && (
        <ColorGrid
          color={color}
          colorLabel="Border color"
          reset={{
            label: defaultColor ? `Default border (${defaultColor})` : 'Default border',
            color: defaultColor,
            selected: isDefault,
            onReset: () => onApplyStyle({ stroke: null, 'stroke-dasharray': null })
          }}
          onPick={(hex) => {
            lastColor.current = hex
            onApplyStyle(strokeProps(mode, hex, style))
          }}
        />
      )}
    </ToolbarPopover>
  )
}
