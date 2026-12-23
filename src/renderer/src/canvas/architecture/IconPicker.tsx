import { useEffect, useRef, useState } from 'react'
import { ToolbarPopover } from '../toolbar/ToolbarPopover'
import { studioIcons } from './iconCatalog'
import './iconPicker.css'

export interface IconPickerProps {
  value?: string
  onSelect: (icon: string) => void
  onClose: () => void
}

export function IconPicker({ value, onSelect, onClose }: IconPickerProps): React.JSX.Element {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    searchRef.current?.focus()
  }, [])
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  const matches = studioIcons.filter((icon) => {
    const text = `${icon.label} ${icon.value} ${icon.keywords}`.toLocaleLowerCase()
    return terms.every((term) => text.includes(term))
  })

  return (
    <ToolbarPopover label="Icon picker" className="arch-icon-picker" onClose={onClose}>
      <div role="dialog" aria-label="Choose icon" className="arch-icon-picker-content">
        <input
          ref={searchRef}
          type="search"
          placeholder="Search icons"
          aria-label="Search icons"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') event.stopPropagation()
          }}
        />
        <div className="arch-icon-grid">
          {matches.map((icon) => (
            <button
              type="button"
              key={icon.value}
              aria-label={icon.label}
              aria-pressed={value === icon.value}
              title={icon.label}
              onClick={() => {
                onSelect(icon.value)
                onClose()
              }}
            >
              <svg
                aria-hidden="true"
                viewBox={`${icon.image.left ?? 0} ${icon.image.top ?? 0} ${icon.image.width ?? 16} ${icon.image.height ?? 16}`}
                dangerouslySetInnerHTML={{ __html: icon.image.body }}
              />
              <span>{icon.label}</span>
            </button>
          ))}
        </div>
        {matches.length === 0 && <div className="arch-icon-empty">No icons found</div>}
      </div>
    </ToolbarPopover>
  )
}
