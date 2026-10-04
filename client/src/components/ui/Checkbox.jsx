import './ui.css'

// A checkbox with its label; clicking the text toggles it too. Every other prop (checked, onChange,
// disabled, ...) goes straight to the <input>. Put related checkboxes in a Fieldset.
function Checkbox({ id, label, className = '', ...inputProps }) {
  return (
    <label className={['checkbox', className].filter(Boolean).join(' ')} htmlFor={id}>
      <input id={id} type="checkbox" {...inputProps} />
      <span>{label}</span>
    </label>
  )
}

export default Checkbox
