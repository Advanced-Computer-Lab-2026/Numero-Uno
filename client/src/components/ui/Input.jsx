import './ui.css'

// The bare styled <input>. Prefer FormField, which adds the label, helper text and error wiring.
function Input({ className = '', ...rest }) {
  return <input className={['input', className].filter(Boolean).join(' ')} {...rest} />
}

export default Input
