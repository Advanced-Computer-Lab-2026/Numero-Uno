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

export default function MandatoryCourseRemovalRequestsPage({ token, onSessionExpired }) {
  const [options, setOptions] = useState({ advisors: [], statuses: [] })
  const [filters, setFilters] = useState({ search: '', advisor: '', status: '', from: '', to: '' })
  const [rows, setRows] = useState([])
  const [selected, setSelected] = useState(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const fail = (e) => { if (e.status === 401) onSessionExpired(e.message); else setError(e.message) }
  const load = async (f = filters) => {
    setBusy(true); setError('')
    try { const data = await getMandatoryCourseRemovalRequests(token, f); setRows(data.requests) }
    catch (e) { fail(e) } finally { setBusy(false); setLoaded(true) }
  }
  useEffect(() => {
    getMandatoryCourseRemovalFilterOptions(token).then(setOptions).catch(fail)
    load()
  }, [token])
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
      <form className="form" onSubmit={(e) => { e.preventDefault(); load() }}>
        <FormField id="mcr-search" label="Search" value={filters.search} onChange={set('search')} hint="Student ID, course code, Advisor name or GUC email." />
        <SelectField id="mcr-advisor" label="Advisor" value={filters.advisor} onChange={set('advisor')} options={options.advisors.map((a) => ({ value: a.id, label: a.fullName }))} placeholder="All advisors" />
        <SelectField id="mcr-status" label="Request status" value={filters.status} onChange={set('status')} options={options.statuses.map((s) => ({ value: s, label: s }))} placeholder="All statuses" />
        <FormField id="mcr-from" label="Submitted from" type="date" value={filters.from} onChange={set('from')} />
        <FormField id="mcr-to" label="Submitted to" type="date" value={filters.to} onChange={set('to')} />
        <Button type="submit" disabled={busy}>Apply filters</Button>
      </form>
      <p role="status">{loaded ? `${rows.length} request${rows.length === 1 ? '' : 's'}` : 'Loading requests...'}</p>
      <div className="account-table-wrap"><table className="account-table"><thead><tr><th>Student</th><th>Course</th><th>Advisor</th><th>Submitted</th><th>Status</th><th>Details</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><td>{r.student?.fullName} ({r.student?.studentId || '—'})</td><td>{r.course?.code}</td><td>{r.advisor?.fullName}</td><td>{new Date(r.createdAt).toLocaleDateString()}</td><td>{r.status}</td><td><Button size="sm" variant="secondary" onClick={() => open(r.id)}>Open</Button></td></tr>)}</tbody></table></div>
      {loaded && !rows.length && <p>No matching requests.</p>}
    </Card>
    {selected && <Card wide>
      <h2>{selected.course?.code} — {selected.course?.name}</h2>
      <dl className="advising-details">
        <div><dt>Student</dt><dd>{selected.student?.fullName} · {selected.student?.studentId}</dd></div>
        <div><dt>Advisor</dt><dd>{selected.advisor?.fullName} · {selected.advisor?.email}</dd></div>
        <div><dt>Reason</dt><dd>{selected.reason}</dd></div>
        <div><dt>Status</dt><dd>{selected.status}</dd></div>
        {selected.response && <div><dt>Response</dt><dd>{selected.response.note}</dd></div>}
      </dl>
      {selected.status === 'pending' && <>
        <FormField id="mcr-note" label="Response note (required)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        <div className="page-actions"><Button disabled={busy || !note.trim()} onClick={() => decide('approve')}>Approve</Button><Button variant="destructive" disabled={busy || !note.trim()} onClick={() => decide('reject')}>Reject</Button></div>
      </>}
      <Button variant="secondary" onClick={() => setSelected(null)}>Close</Button>
    </Card>}
  </main>
}
