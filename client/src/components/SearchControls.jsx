import { useEffect, useId, useRef } from 'react'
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
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog className="filter-panel" ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose() }}>
    <div className="filter-panel-heading"><h2 id={titleId}>{title}</h2><Button variant="secondary" size="sm" aria-label="Close filters" onClick={onClose}>✕</Button></div>
    <div className="filter-panel-fields">{children}</div>
    <div className="filter-panel-footer"><Button variant="link" onClick={onClear}>Clear all filters</Button><Button onClick={onApply || onClose}>Show results</Button></div>
  </dialog>
}
