import { useEffect, useState } from 'react'
import {
  decideMandatoryCourseRemovalRequest, getMandatoryCourseRemovalFilterOptions,
  getMandatoryCourseRemovalRequests, getMandatoryCourseRemovalRequest,
} from '../api/mandatoryCourseRemovalApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import Badge from '../components/ui/Badge'
import { SearchField, FilterPanel } from '../components/SearchControls'
import { formatDateTime } from '../utils/formatDate'
import './MandatoryCourseRemovalRequestsPage.css'

const INITIAL_FILTERS = { search: '', advisor: '', status: '', from: '', to: '' }

export default function MandatoryCourseRemovalRequestsPage({ token, onSessionExpired }) {
  const [options, setOptions] = useState({ advisors: [], statuses: [] })
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [rows, setRows] = useState([])
  const [selected, setSelected] = useState(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [moreFilters, setMoreFilters] = useState(false)
  const fail = (e) => { if (e.status === 401) onSessionExpired(e.message); else setError(e.message) }
  const load = async (f = filters) => {
    setBusy(true); setError('')
    try { const data = await getMandatoryCourseRemovalRequests(token, f); setRows(data.requests) }
    catch (e) { fail(e) } finally { setBusy(false); setLoaded(true) }
  }
  useEffect(() => {
    let cancelled = false
    const reportError = (e) => {
      if (cancelled) return
      if (e.status === 401) onSessionExpired(e.message)
      else setError(e.message)
    }
    getMandatoryCourseRemovalFilterOptions(token).then((data) => { if (!cancelled) setOptions(data) }).catch(reportError)
    getMandatoryCourseRemovalRequests(token, INITIAL_FILTERS)
      .then((data) => { if (!cancelled) setRows(data.requests) })
      .catch(reportError)
      .finally(() => { if (!cancelled) { setBusy(false); setLoaded(true) } })
    return () => { cancelled = true }
  }, [token, onSessionExpired])
  const open = async (id) => {
    try { const data = await getMandatoryCourseRemovalRequest(token, id); setSelected(data.request); setNote('') }
    catch (e) { fail(e) }
  }
  const decide = async (decision) => {
    setBusy(true); setError(''); setNotice('')
    try {
      await decideMandatoryCourseRemovalRequest(token, selected.id, decision, note)
      setNotice(`Request ${decision === 'approve' ? 'approved' : 'rejected'}.`)
      setSelected(null); setNote(''); await load()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const set = (key) => (event) => setFilters((old) => ({ ...old, [key]: event.target.value }))
  return <main className="page page-top stacked-page">
    <Card wide>
      <h1>Mandatory-course removal requests</h1>
      <p className="subtitle">Search and filter Advisor requests, inspect the student/course/reason, then approve or reject with a response note.</p>
      {error && <Alert tone="error">{error}</Alert>}{notice && <Alert tone="success">{notice}</Alert>}
      <form className="search-toolbar" role="search" onSubmit={(e) => { e.preventDefault(); load() }}>
        <SearchField id="mcr-search" label="Search requests" value={filters.search} onChange={set('search')} placeholder="Student ID, course code or Advisor" hint="Student ID (e.g. 58-1099), course code, Advisor name or GUC email." />
        <Button type="submit" disabled={busy}>Search</Button>
        <Button variant="secondary" onClick={() => setMoreFilters(true)}>More filters{filters.from || filters.to ? ` (${Number(Boolean(filters.from)) + Number(Boolean(filters.to))})` : ''}</Button>
        {Object.values(filters).some(Boolean) && <Button variant="link" disabled={busy} onClick={() => { setFilters(INITIAL_FILTERS); load(INITIAL_FILTERS) }}>Clear filters</Button>}
      </form>
      <div className="search-quick-filters">
        <SelectField id="mcr-advisor" label="Advisor" value={filters.advisor} onChange={set('advisor')} options={options.advisors.map((a) => ({ value: a.id, label: a.fullName }))} placeholder="All advisors" />
        <SelectField id="mcr-status" label="Request status" value={filters.status} onChange={set('status')} options={options.statuses.map((s) => ({ value: s, label: s }))} placeholder="All statuses" />
        <Button variant="secondary" disabled={busy} onClick={() => load()}>Apply filters</Button>
      </div>
      {moreFilters && <FilterPanel title="Submission dates" onClose={() => setMoreFilters(false)} onClear={() => setFilters((previous) => ({ ...previous, from: '', to: '' }))} onApply={() => { load(); setMoreFilters(false) }}>
        <FormField id="mcr-from" label="Submitted from" type="date" value={filters.from} onChange={set('from')} />
        <FormField id="mcr-to" label="Submitted to" type="date" value={filters.to} onChange={set('to')} />
      </FilterPanel>}
      <p role="status">{loaded ? `${rows.length} request${rows.length === 1 ? '' : 's'}` : 'Loading requests...'}</p>
      <div className="account-table-wrap"><table className="account-table"><thead><tr><th>Student</th><th>Course</th><th>Advisor</th><th>Submitted</th><th>Status</th><th>Details</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td>{r.student?.fullName} ({r.student?.studentId || '—'})</td><td>{r.course?.code}</td><td>{r.advisor?.fullName}</td><td>{formatDateTime(r.createdAt)}</td><td><Badge tone={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'error' : 'warning'}>{r.status}</Badge></td><td><Button size="sm" variant="secondary" onClick={() => open(r.id)}>Open</Button></td></tr>)}</tbody></table></div>
      {loaded && !rows.length && <p>No matching requests.</p>}
    </Card>
    {selected && <Card wide>
      <Button variant="link" data-back-label="Mandatory-course removals" data-current-label="Request details" onClick={() => setSelected(null)}>Back to mandatory-course removals</Button>
      <h2>{selected.course?.code} — {selected.course?.name}</h2>
      <dl className="advising-details">
        <div><dt>Student</dt><dd>{selected.student?.fullName} · {selected.student?.studentId}</dd></div>
        <div><dt>Advisor</dt><dd>{selected.advisor?.fullName} · {selected.advisor?.email}</dd></div>
        <div><dt>Reason</dt><dd>{selected.reason}</dd></div>
        <div><dt>Status</dt><dd><Badge tone={selected.status === 'approved' ? 'success' : selected.status === 'rejected' ? 'error' : 'warning'}>{selected.status}</Badge></dd></div>
        {selected.response && <div><dt>Response</dt><dd>{selected.response.note}</dd></div>}
      </dl>
      {selected.status === 'pending' &&
        <FormField id="mcr-note" label="Response note (required)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
      }
      <div className="mandatory-removal-actions">
        {selected.status === 'pending' && <><Button disabled={busy || !note.trim()} onClick={() => decide('approve')}>Approve</Button><Button variant="destructive" disabled={busy || !note.trim()} onClick={() => decide('reject')}>Reject</Button></>}
        <Button variant="secondary" className="mandatory-removal-close" disabled={busy} onClick={() => setSelected(null)}>Close</Button>
      </div>
    </Card>}
  </main>
}
