import { useEffect, useState } from 'react'
import { request } from '../api/apiClient'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import FormField from '../components/ui/FormField'
import './ExtraHoursPage.css'
import { formatDateTime } from '../utils/formatDate'

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

// A course's chosen lecture, tutorial and lab groups, read-only here: they are chosen on the Advising schedule draft
// page (Req 75-78), which also marks the schedule ready for review and processes it (Req 80, 81).
function ChosenGroups({ course }) {
  const types = [...new Set(course.offering.slots.map((slot) => slot.type))]
  return <ul className="draft-chosen-slots">{types.map((type) => {
    const slot = course.offering.slots.find((item) => item.type === type && course.selectedSlots.includes(item._id))
    return <li key={type}>{slot ? `${TYPE_LABELS[type]} ${slot.groupNumber} · ${slot.day} ${slot.startTime}–${slot.endTime} · ${slot.room}` : `${TYPE_LABELS[type]}: not chosen`}</li>
  })}</ul>
}

export default function AdvisingDraftsPage({ user, token, onSessionExpired, onNavigate }) {
  const [options, setOptions] = useState(null)
  const [draft, setDraft] = useState(null)
  const [student, setStudent] = useState('')
  const [term, setTerm] = useState('')
  const [course, setCourse] = useState('')
  const [extra, setExtra] = useState([])
  const [reason, setReason] = useState('')
  const [projectSeason, setProjectSeason] = useState('Winter')
  const [projectExtras, setProjectExtras] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const fail = (e) => { if (e.status === 401) onSessionExpired(e.message); else setError(e.message) }
  useEffect(() => {
    let cancelled = false
    request('/advising-drafts', { token }).then((data) => { if (!cancelled) setOptions(data) })
      .catch((e) => { if (!cancelled) { if (e.status === 401) onSessionExpired(e.message); else setError(e.message) } })
    return () => { cancelled = true }
  }, [token, onSessionExpired, reload])
  const run = async (url, body, method = 'POST') => {
    setBusy(true); setError(''); setNotice('')
    try {
      const data = await request(url, { token, method, body })
      if (data.draft) setDraft(data.draft)
      if (data.request) { setNotice('Extra-hours request submitted. The Coordinator can now review it.'); setExtra([]) }
      setReload((n) => n + 1)
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const action = (name, body = {}) => run(`/advising-drafts/${draft.id}/${name}`, body)
  const extraHours = extra.reduce((sum, id) => sum + (draft?.eligibleCourses.find((c) => c.id === id)?.creditHours || 0), 0)
  return <main className="page page-top extra-hours-page"><Card wide className="extra-hours-card">
    <h1>Extra hours &amp; reopening</h1>
    <p className="subtitle">Add mandatory courses, request extra hours and reopen processed schedules. Lecture, tutorial and lab groups, student review and processing are on the Advising schedule draft page.</p>
    {error && <Alert tone="error">{error}</Alert>}
    {notice && <Alert tone="success">{notice}</Alert>}
    {!options && !error && <p>Loading schedules...</p>}
    {!draft && options && <>
      <form className="extra-hours-filters" onSubmit={(e) => { e.preventDefault(); run('/advising-drafts', { student, academicTerm: term }) }}>
        <SelectField id="draft-student" label="Advising student" value={student} required placeholder="Choose a student" onChange={(e) => setStudent(e.target.value)} options={options.students.map((s) => ({ value: s._id, label: `${s.fullName} · ${s.studentId || 'No student ID'}` }))} />
        <SelectField id="draft-term" label="Academic term" value={term} required placeholder="Choose a term" onChange={(e) => setTerm(e.target.value)} options={options.terms.map((t) => ({ value: t._id, label: `${t.season} ${t.academicYear}` }))} />
        <Button type="submit" disabled={busy}>Create draft</Button>
      </form>
      <h2>Existing schedules</h2>
      {!options.drafts.length && <p>No advising schedules yet.</p>}
      <ul>{options.drafts.map((d) => <li key={d._id}><Button variant="link" onClick={() => run(`/advising-drafts/${d._id}`, undefined, 'GET')}>{d.student?.fullName || 'Student'} · {d.status}</Button></li>)}</ul>
    </>}
    {draft && <>
      <Button variant="secondary" onClick={() => { setDraft(null); setExtra([]); setCourse('') }}>Back to schedules</Button>
      <h2>{draft.student.fullName} · {draft.term}</h2>
      <p><strong>{draft.status}</strong> · Selected: {draft.selectedHours} · Standard allowance: {draft.allowance} · Active extra hours: {draft.extraHours} · Remaining: {draft.remainingHours}</p>
      <h3>Scheduling preferences</h3>
      {draft.preferences ? <><ol>{draft.preferences.items.map((p) => <li key={p.priority}>{p.type} {p.day} {p.startTime} {p.endTime} {p.groupNumber}</li>)}</ol><p>{draft.preferences.note}</p><p>Updated {formatDateTime(draft.preferences.updatedAt)}</p></> : <p>No preferences submitted. You can continue building the schedule.</p>}
      <h3>Bachelor Project</h3>
      {draft.bachelorProject ? <p>Added for {draft.bachelorProject.season}.</p> : <>
        <p>{draft.bachelorProjectEligibility?.reason || 'Eligibility could not be determined.'}</p>
        {draft.status === 'Draft' && draft.bachelorProjectEligibility?.eligible === true && <div className="form">
          <SelectField id="bachelor-project-season" label="Bachelor Project season" value={projectSeason} onChange={(e) => setProjectSeason(e.target.value)} options={[{ value: 'Winter', label: 'Winter' }, { value: 'Spring', label: 'Spring' }]} />
          <Button disabled={busy} onClick={() => run(`/advising-drafts/${draft.id}/bachelor-project`, { season: projectSeason })}>Add Bachelor Project</Button>
        </div>}
      </>}
      <h3>Mandatory courses</h3>
      <p>{draft.mandatoryCourses.map((c) => c.code).join(', ') || 'None'}</p>
      <h3>Selected courses</h3>
      {draft.courses.map((c) => <section key={c.id} className="card">
        <h4>{c.code} — {c.name} · {c.creditHours} hours</h4>
        {c.extraRequest && <p>Extra hours settled and active.</p>}
        {c.offering && <ChosenGroups course={c} />}
        {draft.status === 'Draft' && !c.mandatory && !c.extraRequest && <Button variant="secondary" disabled={busy} onClick={() => action('remove-course', { course: c.id })}>Remove {c.code}</Button>}
      </section>)}
      {draft.status === 'Draft' && <>
        <form className="extra-hours-filters" onSubmit={(e) => { e.preventDefault(); action('add-course', { course }) }}>
          <SelectField id="draft-course" label="Eligible course" value={course} required placeholder="Choose a course" onChange={(e) => setCourse(e.target.value)} options={draft.eligibleCourses.filter((c) => !draft.courses.some((s) => s.id === c.id)).map((c) => ({ value: c.id, label: `${c.code} — ${c.name} · ${c.creditHours} hours${c.mandatory ? ' · Mandatory' : ''}` }))} />
          <Button type="submit" disabled={busy}>Add course</Button>
        </form>
        {user.role === 'advisor' && <section>
          <h3>Request extra hours</h3><p>Only eligible courses are listed. Prices and eligibility are checked by the server.</p>
          {draft.bachelorProject && <label><input type="checkbox" checked={projectExtras} onChange={(e) => { setProjectExtras(e.target.checked); setExtra([]) }} /> These are Bachelor Project accompanying courses (up to two core and two approved humanities).</label>}
          {draft.eligibleCourses.filter((c) => !draft.courses.some((s) => s.id === c.id)).map((c) => <div key={c.id}><label><input type="checkbox" checked={extra.includes(c.id)} onChange={(e) => setExtra(e.target.checked ? [...extra, c.id] : extra.filter((id) => id !== c.id))} /> {c.code} · {c.creditHours} hours</label></div>)}
          <p>Requested hours: {extraHours}</p><Button disabled={busy || !extra.length} onClick={() => action('extra-hours', { courses: extra, requestedHours: extraHours, purpose: projectExtras ? 'bachelor_project' : 'general' })}>Submit extra-hours request</Button>
        </section>}
      </>}
      <h3>Validation issues</h3>
      {draft.issues.length ? <ul>{draft.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : <p>No blocking course or timetable issues.</p>}
      {draft.status !== 'Processed' && <>
        <p>Choose each course&apos;s groups, mark the schedule ready for student review and process it on the Advising schedule draft page.</p>
        {onNavigate && <Button variant="secondary" onClick={() => onNavigate('advising-schedule-draft')}>Open Advising schedule draft</Button>}
      </>}
      {draft.status === 'Processed' && <form onSubmit={(e) => { e.preventDefault(); action('reopen', { reason }) }}><FormField id="reopen-reason" label="Reason for reopening" required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /><Button type="submit" disabled={busy}>Reopen as draft</Button></form>}
      <h3>Schedule history</h3><ol>{draft.history.map((h, i) => <li key={i}>{formatDateTime(h.at)} · {h.event} {h.note}</li>)}</ol>
    </>}
  </Card></main>
}
