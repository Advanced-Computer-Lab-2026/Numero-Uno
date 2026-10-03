import './ui.css'

const TONES = {
  error: { className: 'message-error', role: 'alert' },
  success: { className: 'message-success', role: 'status' },
  info: { className: 'message-info', role: 'status' },
  warning: { className: 'message-warning', role: 'status' },
}

// Inline feedback banner for the result of an action. Errors are announced immediately by screen readers.
// tabIndex={-1} lets a form move focus here (via `ref`) so the message is read out and scrolled into view.
function Alert({ tone = 'info', children, ...rest }) {
  const { className, role } = TONES[tone] ?? TONES.info
  return (
    <p className={`message ${className}`} role={role} tabIndex={-1} {...rest}>
      {children}
    </p>
  )
}

export default Alert
