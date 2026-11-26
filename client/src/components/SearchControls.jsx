import { useLayoutEffect, useId, useRef } from 'react'
import Input from './ui/Input'
import Button from './ui/Button'
import './SearchControls.css'

export function SearchField({ id, label = 'Search', hint, ...props }) {
  return <div className="field search-field">
    <label htmlFor={id}>{label}</label>
    <div className="search-control">
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
      <Input id={id} type="search" aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
    </div>
    {hint && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
  </div>
}

export function FilterPanel({ title = 'All filters', children, onClose, onClear, onApply }) {
  const ref = useRef(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      queueMicrotask(() => { if (opener?.isConnected) opener.focus?.() })
    }
  }, [])
  return <dialog className="filter-panel" ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose() }}>
    <div className="filter-panel-heading"><div><span className="filter-panel-eyebrow">Refine results</span><h2 id={titleId}>{title}</h2><p>Choose filters, then show matching results.</p></div><Button variant="secondary" size="sm" aria-label="Close filters" onClick={onClose}>✕</Button></div>
    <div className="filter-panel-fields">{children}</div>
    <div className="filter-panel-footer"><Button variant="link" onClick={onClear}>Clear all filters</Button><Button onClick={onApply || onClose}>Show results</Button></div>
  </dialog>
}

export function FilterChoices({ label, value, options, onChange }) {
  const name = useId()
  return <fieldset className="filter-choices"><legend>{label}</legend><div>
    {[['', 'All'], ...options].map(([key, text]) => <label key={key} className={value === key ? 'is-selected' : ''}>
      <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />
      <span>{text}</span>
    </label>)}
  </div></fieldset>
}
