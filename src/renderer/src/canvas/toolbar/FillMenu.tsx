import { useRef } from 'react'
import type { NodeStyleProps } from '../../../../core/ops'
import { type FillMode, fillProps, isHexColor, parseFill } from './menuStyle'
import { ColorGrid, StyleTabs, type StyleTab } from './SwatchMenu'
import { ToolbarPopover } from './ToolbarPopover'

const TABS: readonly StyleTab<FillMode>[] = [
  { id: 'fill', label: 'Fill', icon: 'tbc-ico-fill-solid' },
  { id: 'transparent', label: 'Transparent', icon: 'tbc-ico-fill-transparent' },
  { id: 'none', label: 'No fill', icon: 'tbc-ico-fill-none' }
]

export interface FillMenuProps {
  /** Theme default colour (`#rrggbb`) shown on the Default swatch. */
  defaultColor: string | undefined
  /** Current `fill` declaration of the primary node. */
  fill: string | undefined
  /** True when the node renders with the theme default fill and declares none of its own. */
  isDefault: boolean
  onApplyStyle: (props: NodeStyleProps) => void
  onClose: () => void
}

/**
 * Fill popover (Figma 7:1681). Fill -> `fill:#RRGGBB`, Transparent -> `fill:#RRGGBB33`,
 * No fill -> `fill:none`. Picking a swatch on the "No fill" tab switches back to a solid fill.
 */
export function FillMenu({
  fill,
  isDefault,
  defaultColor,
  onApplyStyle,
  onClose
}: FillMenuProps): React.JSX.Element {
  const { mode, color } = parseFill(fill)
  // Remember the last colour so Fill -> No fill -> Fill restores it.
  const lastColor = useRef<string | undefined>(color)
  const baseColor = (): string | undefined => (isHexColor(color) ? color : lastColor.current)

  return (
    <ToolbarPopover label="Fill color" className="tbc-popover" onClose={onClose}>
      <StyleTabs
        tabs={TABS}
        value={mode}
        variant="fill"
        divider={mode !== 'none'}
        onChange={(next) => onApplyStyle(fillProps(next, baseColor()))}
      />
      {mode !== 'none' && (
        <ColorGrid
          color={color}
          colorLabel="Fill color"
          reset={{
            label: defaultColor ? `Default fill (${defaultColor})` : 'Default fill',
            color: defaultColor,
            selected: isDefault,
            onReset: () => onApplyStyle({ fill: null })
          }}
          onPick={(hex) => {
            lastColor.current = hex
            onApplyStyle(fillProps(mode, hex))
          }}
        />
      )}
    </ToolbarPopover>
  )
}
