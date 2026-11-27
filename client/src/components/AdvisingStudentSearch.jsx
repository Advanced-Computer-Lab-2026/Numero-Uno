import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from '../api/apiClient'
import { SearchField } from './SearchControls'
import Button from './ui/Button'
import Alert from './ui/Alert'

export default function AdvisingStudentSearch({ token, selected, onSelect, onSessionExpired, disabled = false }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const debounce = useRef(null)
  useEffect(() => () => { generation.current += 1 }, [])
  const search = useCallback(async (event) => {
    event?.preventDefault()
    clearTimeout(debounce.current)
    const searchText = query.trim()
    if (searchText.length < 2) { setError('Enter at least two characters of a student ID, name or GUC email.'); return }
    const current = ++generation.current
    setBusy(true); setError(''); setResult(null)
    try {
      const data = await request(`/advising-drafts/students?${new URLSearchParams({ search: searchText })}`, { token })
      if (current === generation.current) setResult(data)
    } catch (e) {
      if (current !== generation.current) return
      if (e.status === 401) onSessionExpired(e.message)
      else setError(e.message)
    } finally { if (current === generation.current) setBusy(false) }
  }, [query, token, onSessionExpired])
  useEffect(() => {
    if (disabled || selected || query.trim().length < 2) return undefined
    debounce.current = setTimeout(() => search(), 300)
    return () => clearTimeout(debounce.current)
  }, [search, query, disabled, selected])
  return <section className="draft-student-search" aria-label="Find an advising student">
    <form className="search-toolbar" role="search" onSubmit={search}>
      <SearchField id="draft-student-search" label="Search advising students" placeholder="Student ID, full name or GUC email" hint="Enter at least 2 characters, e.g. 58-1003. Results appear as you type; select the student." value={query} maxLength={120} disabled={disabled}
        onChange={(e) => { generation.current += 1; setQuery(e.target.value); setResult(null); setError(''); setBusy(false); onSelect(null) }} />
      <Button type="submit" loading={busy} loadingText="Searching..." disabled={disabled || query.trim().length < 2}>Search</Button>
    </form>
    {error && <Alert tone="error">{error}</Alert>}
    {result && <>
      <p role="status" className="field-hint">{result.students.length ? `${result.students.length} match${result.students.length === 1 ? '' : 'es'}${result.hasMore ? ' shown. Refine your search for more specific results.' : '.'}` : 'No active advising students match your search.'}</p>
      <ul className="draft-student-results">{result.students.map((student) => <li key={student.id}>
        <Button variant="secondary" disabled={disabled} aria-label={`Select ${student.fullName} (${student.studentId || 'No student ID'})`} aria-pressed={selected?.id === student.id} onClick={() => { onSelect(student); setResult(null) }}>
          <strong>{student.fullName}</strong><span>{student.studentId || 'No student ID'} · {student.email}</span>
        </Button>
      </li>)}</ul>
    </>}
    {selected && <div className="draft-selected-student"><span><strong>{selected.fullName}</strong><span>{selected.studentId || 'No student ID'} · {selected.email}</span></span><Button variant="link" disabled={disabled} onClick={() => onSelect(null)}>Change student</Button></div>}
  </section>
}
