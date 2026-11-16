import { useEffect, useId, useRef, useState } from 'react'
import Alert from './ui/Alert'
import Button from './ui/Button'

// A button whose action can't be undone, confirmed inline first: the same confirm-panel the course catalogue uses
// before deleting a course (Req 21). The panel receives focus; Cancel closes it and puts focus back on the button.
//   label / ariaLabel  — the button that opens the confirmation
//   title, children    — the question and what will happen
//   confirmLabel, loadingText, variant — the confirming button
//   disabled           — another action on the page is running: the button, and an open panel's confirming
//                        button, wait for it (as the Notifications page does), so two requests can't overlap
//   onConfirm()        — runs the request; resolve when done (the parent then shows the outcome, and the panel
//                        closes if it is still on screen), or throw an error to show inside the panel, which stays
//                        open so the student can retry or cancel
function ConfirmAction({ label, ariaLabel, title, children, confirmLabel, loadingText, variant = 'primary', disabled, onConfirm }) {
  const [open, setOpen] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState(null) // { message } — a fresh object each time, so a repeat refocuses
  const titleId = useId()
  const panelRef = useRef(null)
  const buttonRef = useRef(null)
  const errorRef = useRef(null)
  const refocusButton = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (open) panelRef.current?.focus()
    else if (refocusButton.current) {
      refocusButton.current = false
      buttonRef.current?.focus()
    }
  }, [open])

  useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  if (!open) {
    return (
      <Button
        size="sm"
        variant={variant === 'destructive' ? 'destructive' : 'secondary'}
        ref={buttonRef}
        onClick={() => setOpen(true)}
        disabled={disabled}
        aria-label={ariaLabel}
      >
        {label}
      </Button>
    )
  }

  const confirm = async () => {
    setRunning(true)
    setError(null)
    try {
      await onConfirm()
    } catch (err) {
      setError({ message: err.message })
      setRunning(false)
      return
    }
    // Done: usually the item is gone and this panel with it. If it is still listed (the page reloaded after a
    // "changed meanwhile" refusal, say), close the panel so the button can be used again rather than staying stuck
    // on its loading text. Focus stays with the page's outcome message.
    if (mounted.current) {
      setRunning(false)
      setOpen(false)
    }
  }

  const cancel = () => {
    refocusButton.current = true
    setError(null)
    setOpen(false)
  }

  return (
    <section className="confirm-panel" aria-labelledby={titleId} tabIndex={-1} ref={panelRef}>
      <p className="confirm-title" id={titleId}>
        {title}
      </p>
      {children}
      {error && (
        <Alert tone="error" ref={errorRef}>
          {error.message}
        </Alert>
      )}
      <div className="form-actions">
        <Button
          variant={variant}
          onClick={confirm}
          loading={running}
          loadingText={loadingText}
          loadingStages
          disabled={disabled && !running}
        >
          {confirmLabel}
        </Button>
        <Button variant="secondary" onClick={cancel} disabled={running}>
          Cancel
        </Button>
      </div>
    </section>
  )
}

export default ConfirmAction
