import { useId, useLayoutEffect, useRef } from 'react'
import './Modal.css'

// A centred popup card built on the browser's <dialog> (the same element the filter panel uses), so the page
// behind it can't be clicked, Escape closes it and keyboard focus stays inside it. Clicking the dimmed area
// around the card also closes it. When it closes, focus goes back to whatever opened it.
//
//   title     the heading (also the dialog's accessible name)
//   eyebrow   small label above the title
//   subtitle  a line under the title (e.g. ID and email)
//   avatar    short text shown in a circle before the title (e.g. initials)
//   aside     anything shown at the right end of the header (e.g. a status badge)
function Modal({ title, eyebrow, subtitle, avatar, aside, onClose, closeLabel = 'Close', children }) {
  const ref = useRef(null)
  const titleId = useId()

  useLayoutEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      queueMicrotask(() => {
        if (opener?.isConnected) opener.focus?.()
      })
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className="modal-card"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose()
      }}
      // Browsers don't always fire "cancel" for Escape, so it is handled here as well.
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
    >
      <div className="modal-card-header">
        <button type="button" className="modal-card-close" aria-label={closeLabel} onClick={onClose}>
          <span aria-hidden="true">✕</span> Close
        </button>
        {avatar && (
          <span className="modal-card-avatar" aria-hidden="true">
            {avatar}
          </span>
        )}
        <div className="modal-card-title">
          {eyebrow && <span className="modal-card-eyebrow">{eyebrow}</span>}
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p className="modal-card-subtitle">{subtitle}</p>}
        </div>
        {aside && <div className="modal-card-aside">{aside}</div>}
      </div>
      <div className="modal-card-body">{children}</div>
    </dialog>
  )
}

export default Modal
