import './ui.css'

// A group of related controls (checkboxes, a row of fields) under one legend, with helper text and an inline
// error for the group as a whole, wired together for screen readers like FormField.
function Fieldset({ id, legend, hint, error, className = '', children, ...rest }) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <fieldset
      id={id}
      className={['fieldset', className].filter(Boolean).join(' ')}
      aria-describedby={describedBy}
      {...rest}
    >
      <legend>{legend}</legend>
      {hint && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      )}
    </fieldset>
  )
}

export default Fieldset
