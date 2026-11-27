import { useEffect } from 'react'
import { formatKeys, SHORTCUTS, type ShortcutScope } from '../shortcuts'

interface ShortcutsDialogProps {
  onClose: () => void
}

const SCOPE_ORDER: readonly { scope: ShortcutScope; title: string }[] = [
  { scope: 'global', title: 'Global' },
  { scope: 'canvas', title: 'Canvas (Edit Mode)' },
  { scope: 'editor', title: 'Code Editor' }
]

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps): React.JSX.Element {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose])

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-card modal-card-wide shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        data-testid="shortcuts-dialog"
      >
        <div className="modal-header">
          <h3>Keyboard Shortcuts</h3>
          <button type="button" className="mini-btn" onClick={onClose} aria-label="Close">
            Esc
          </button>
        </div>

        <div className="shortcuts-body">
          {SCOPE_ORDER.map(({ scope, title }) => {
            const items = SHORTCUTS.filter((s) => s.scope === scope)
            return (
              <section key={scope} className="shortcuts-section">
                <h4 className="shortcuts-section-title">{title}</h4>
                <div className="shortcuts-list">
                  {items.map((item) => (
                    <div key={item.id} className="shortcuts-row">
                      <span className="shortcuts-label">{item.label}</span>
                      <span className="shortcuts-keys">
                        {item.keys.map((k, idx) => (
                          <span key={k} className="shortcuts-key-group">
                            {idx > 0 && <span className="shortcuts-or">or</span>}
                            <kbd className="shortcuts-kbd">{formatKeys(k)}</kbd>
                          </span>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
