import { useEffect, useId, useRef, useState } from 'react'
import { validateLinkUrl, type LinkTarget, type NodeLinkInfo } from '../../../../core/ops'
import { ToolbarPopover } from './ToolbarPopover'

export interface LinkValue {
  url: string
  tooltip: string | null
  target: LinkTarget | null
}

export interface LinkMenuProps {
  /** Existing hyperlink of the node (prefills the form), or null. */
  link: NodeLinkInfo | null
  /** Set when the node's click statement can't be edited from the canvas (callback / shared). */
  blockedReason: string | null
  onSave: (value: LinkValue) => void
  onRemove: () => void
  onClose: () => void
}

/**
 * Hyperlink popover: URL (http(s) / mailto), optional tooltip, "Open in new tab" toggle.
 * Enter saves, Esc cancels; "Remove link" only exists while the node has one.
 */
export function LinkMenu({
  link,
  blockedReason,
  onSave,
  onRemove,
  onClose
}: LinkMenuProps): React.JSX.Element {
  const [url, setUrl] = useState(link?.url ?? '')
  const [tooltip, setTooltip] = useState(link?.tooltip ?? '')
  const [newTab, setNewTab] = useState(link ? link.target === '_blank' : true)
  const [error, setError] = useState<string | null>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const ids = useId()

  // ToolbarPopover only auto-focuses `[data-nav-item]`; the URL field is this popover's entry point.
  useEffect(() => {
    urlRef.current?.focus({ preventScroll: true })
    urlRef.current?.select()
  }, [])

  const save = (): void => {
    const check = validateLinkUrl(url)
    if (!check.ok) {
      setError(check.reason)
      urlRef.current?.focus()
      return
    }
    const keptTarget = link?.target && link.target !== '_blank' ? link.target : null
    onSave({
      url: check.url,
      tooltip: tooltip.trim() || null,
      target: newTab ? '_blank' : keptTarget
    })
  }
  const onEnter = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    save()
  }

  return (
    <ToolbarPopover label="Hyperlink" className="tbc-popover lnk-popover" onClose={onClose}>
      {blockedReason ? (
        <p className="lnk-note" role="note">
          {blockedReason}
        </p>
      ) : (
        <>
          <label className="lnk-field" htmlFor={`${ids}-url`}>
            <span className="lnk-label">Link</span>
            <input
              id={`${ids}-url`}
              ref={urlRef}
              className="lnk-input"
              type="text"
              inputMode="url"
              spellCheck={false}
              autoComplete="off"
              placeholder="https://example.com"
              aria-label="Link URL"
              aria-invalid={error ? true : undefined}
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setError(null)
              }}
              onKeyDown={onEnter}
            />
          </label>
          {error && (
            <p className="lnk-error" role="alert">
              {error}
            </p>
          )}
          <label className="lnk-field" htmlFor={`${ids}-tip`}>
            <span className="lnk-label">Tooltip (optional)</span>
            <input
              id={`${ids}-tip`}
              className="lnk-input"
              type="text"
              autoComplete="off"
              placeholder="Shown on hover"
              aria-label="Link tooltip"
              value={tooltip}
              onChange={(e) => setTooltip(e.target.value)}
              onKeyDown={onEnter}
            />
          </label>
          <label className="lnk-check">
            <input
              type="checkbox"
              checked={newTab}
              aria-label="Open in new tab"
              onChange={(e) => setNewTab(e.target.checked)}
            />
            <span>Open in new tab</span>
          </label>
          <div className="lnk-actions">
            {link ? (
              <button type="button" className="lnk-btn is-danger" onClick={onRemove}>
                Remove link
              </button>
            ) : (
              <span />
            )}
            <button type="button" className="lnk-btn is-primary" onClick={save}>
              Save
            </button>
          </div>
        </>
      )}
    </ToolbarPopover>
  )
}
