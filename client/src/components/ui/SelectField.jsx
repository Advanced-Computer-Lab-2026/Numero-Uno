import './ui.css'

// FormField's counterpart for a <select>: label + dropdown + helper text + inline error, wired together for
// screen readers. `options` is a list of { value, label }; `placeholder` adds an empty first choice.
// Every other prop (value, onChange, disabled, ref, ...) goes straight to the <select>.
function SelectField({ id, label, hint, error, options, placeholder, className = '', ...selectProps }) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className={['input', className].filter(Boolean).join(' ')}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        {...selectProps}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  )
}

export default SelectField
