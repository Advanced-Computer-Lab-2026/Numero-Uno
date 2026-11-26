import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from '../api/apiClient'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import FormField from '../components/ui/FormField'
import Badge from '../components/ui/Badge'
import AdvisingStudentSearch from '../components/AdvisingStudentSearch'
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
  const [student, setStudent] = useState(null)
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
  const mainRef = useRef(null)
  const backToSchedules = useCallback(() => {
    setDraft(null); setExtra([]); setCourse(''); setError(''); setNotice('')
  }, [])
  useEffect(() => {
    if (!draft) return
    const back = (event) => {
      if (!mainRef.current || mainRef.current.closest('[hidden]')) return
      event.preventDefault()
      backToSchedules()
    }
    window.addEventListener('app:back', back)
    return () => window.removeEventListener('app:back', back)
  }, [draft, backToSchedules])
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
  const availableCourses = draft?.eligibleCourses.filter((c) => !draft.courses.some((s) => s.id === c.id)) || []
  return <main ref={mainRef} className="page page-top extra-hours-page"><Card wide className="extra-hours-card">
    <h1>Extra hours &amp; reopening</h1>
    <p className="subtitle">Find a student’s schedule to {user.role === 'advisor' ? 'request extra hours or reopen a processed schedule' : 'review its extra hours or reopen a processed schedule'}.</p>
    {error && <div className="draft-action-error" role="alert" tabIndex={-1}>
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4m0 4h.01" /></svg>
      <div><strong>Action blocked</strong><p>{error}</p></div>
    </div>}
    {notice && <Alert tone="success">{notice}</Alert>}
    {!options && !error && <p>Loading schedules...</p>}
    {!draft && options && <>
      <AdvisingStudentSearch token={token} selected={student} onSelect={setStudent} onSessionExpired={onSessionExpired} disabled={busy} />
      <form className="draft-open-form" onSubmit={(e) => { e.preventDefault(); if (student) run('/advising-drafts/open', { student: student.id, academicTerm: term }) }}>
        <SelectField id="draft-term" label="Academic term" value={term} required disabled={busy} placeholder="Choose a term" onChange={(e) => setTerm(e.target.value)} options={options.terms.map((t) => ({ value: t._id, label: `${t.season} ${t.academicYear}` }))} />
        <Button type="submit" disabled={busy || !student || !term} loading={busy} loadingText="Opening...">Open schedule</Button>
        <p className="field-hint">Opens the selected student’s schedule for this term. If none exists, an empty draft is created.</p>
      </form>
      <div className="draft-list-heading"><h2>Recent schedules</h2><span className="field-hint">Search above to open any student’s schedule.</span></div>
      {!options.drafts.length && <p>No advising schedules yet.</p>}
      <ul className="extra-hours-draft-list">{options.drafts.map((d) => <li key={d._id}><Button variant="link" disabled={busy} onClick={() => run(`/advising-drafts/${d._id}`, undefined, 'GET')}><span><strong>{d.student?.fullName || 'Student'}</strong><span className="details-meta">{d.student?.studentId}{d.academicTerm?.season && ` · ${d.academicTerm.season} ${d.academicTerm.academicYear}`}</span></span><Badge tone={d.status === 'Processed' ? 'success' : 'accent'}>{d.status}</Badge><span aria-hidden="true">→</span></Button></li>)}</ul>
      {options.hasMoreDrafts && <p className="field-hint">Showing the 40 most recently updated schedules. Search by student to find an older schedule.</p>}
    </>}
    {draft && <>
      <div className="draft-detail-heading">
        <Button variant="secondary" data-back-label="Extra hours & reopening" data-current-label={draft.student.fullName} onClick={backToSchedules}>Back to schedules</Button>
        <div><h2>{draft.student.fullName} · {draft.term}</h2><Badge tone={draft.status === 'Processed' ? 'success' : 'accent'}>{draft.status}</Badge></div>
      </div>
      <dl className="extra-hours-summary draft-credit-summary" aria-label="Schedule credit hours">
        <div><dt>Selected hours</dt><dd>{draft.selectedHours}</dd></div>
        <div><dt>Standard allowance</dt><dd>{draft.allowance ?? 'Unavailable'}</dd></div>
        <div><dt>Active extra hours</dt><dd>{draft.extraHours}</dd></div>
        <div><dt>Remaining hours</dt><dd>{draft.remainingHours ?? 'Unavailable'}</dd></div>
      </dl>
      <div className="draft-workspace">
      <div className="draft-workspace-main">
      <section className="draft-panel" aria-labelledby="draft-selected-heading">
      <header className="draft-panel-heading"><h3 id="draft-selected-heading">Selected courses</h3><span className="field-hint">{draft.courses.length} course{draft.courses.length === 1 ? '' : 's'}</span></header>
      {!draft.courses.length && <p>No courses selected yet.</p>}
      <div className="draft-course-list">{draft.courses.map((c) => <article key={c.id} className="draft-course-card">
        <h4>{c.code} — {c.name} · {c.creditHours} hours</h4>
        {c.extraRequest && <p>Extra hours settled and active.</p>}
        {c.offering && <ChosenGroups course={c} />}
        {draft.status === 'Draft' && !c.mandatory && !c.extraRequest && <Button variant="destructive" disabled={busy} onClick={() => action('remove-course', { course: c.id })}>Remove {c.code}</Button>}
      </article>)}</div>
      {draft.status === 'Draft' && (availableCourses.length ? <form className="draft-add-course" onSubmit={(e) => { e.preventDefault(); action('add-course', { course }) }}>
          <SelectField id="draft-course" label="Eligible course" value={course} required placeholder="Choose a course" onChange={(e) => setCourse(e.target.value)} options={availableCourses.map((c) => ({ value: c.id, label: `${c.code} — ${c.name} · ${c.creditHours} hours${c.mandatory ? ' · Mandatory' : ''}` }))} />
          <Button type="submit" variant="secondary" disabled={busy || !course}>Add course</Button>
        </form> : <Alert tone="info">No additional eligible courses are available for this student and term. Eligibility depends on published offerings, semester progression, prerequisites and academic history.</Alert>)}
      </section>
        {draft.status === 'Draft' && user.role === 'advisor' && <section className="draft-panel draft-request-panel" aria-labelledby="draft-request-heading">
          <h3 id="draft-request-heading">Request extra hours</h3><p>Select eligible courses for this request. Requested hours update as you select.</p>
          {draft.bachelorProject && <label><input type="checkbox" checked={projectExtras} onChange={(e) => { setProjectExtras(e.target.checked); setExtra([]) }} /> These are Bachelor Project accompanying courses (up to two core and two approved humanities).</label>}
          {!availableCourses.length && <p className="draft-request-empty" id="draft-request-blocker">Selecting an eligible course is required before submitting an extra-hours request.</p>}
          <div className="extra-hours-course-choices draft-course-choices" role="group" aria-label="Extra-hours courses">{availableCourses.map((c) => <label key={c.id}>
            <input type="checkbox" aria-label={`${c.code} · ${c.creditHours} hours`} disabled={busy} checked={extra.includes(c.id)} onChange={(e) => setExtra(e.target.checked ? [...extra, c.id] : extra.filter((id) => id !== c.id))} />
            <span className="draft-course-choice-content"><span className="draft-course-choice-title"><strong>{c.code}</strong><span className="draft-course-hours">{c.creditHours} hours</span></span><span className="draft-course-name">{c.name}</span></span>
          </label>)}</div>
          <div className="draft-request-footer"><p>Requested hours: <strong>{extraHours}</strong></p><Button disabled={busy || !extra.length} aria-describedby={!availableCourses.length ? 'draft-request-blocker' : undefined} onClick={() => action('extra-hours', { courses: extra, requestedHours: extraHours, purpose: projectExtras ? 'bachelor_project' : 'general' })}>Submit extra-hours request</Button></div>
        </section>}
      </div>
      <div className="draft-workspace-side">
      <section className="draft-panel draft-context" aria-label="Student context">
      <div><h3>Scheduling preferences</h3>
      {draft.preferences ? <><ol>{draft.preferences.items.map((p) => <li key={p.priority}>{p.type} {p.day} {p.startTime} {p.endTime} {p.groupNumber}</li>)}</ol><p>{draft.preferences.note}</p><p>Updated {formatDateTime(draft.preferences.updatedAt)}</p></> : <p>No preferences submitted. You can continue building the schedule.</p>}</div>
      <div><h3>Mandatory courses</h3><p>{draft.mandatoryCourses.map((c) => c.code).join(', ') || 'None'}</p></div>
      <div><h3>Bachelor Project</h3>
      {draft.bachelorProject ? <p>Added for {draft.bachelorProject.season}.</p> : <>
        <p>{draft.bachelorProjectEligibility?.reason || 'Eligibility could not be determined.'}</p>
        {draft.status === 'Draft' && draft.bachelorProjectEligibility?.eligible === true && <div className="form">
          <SelectField id="bachelor-project-season" label="Bachelor Project season" value={projectSeason} onChange={(e) => setProjectSeason(e.target.value)} options={[{ value: 'Winter', label: 'Winter' }, { value: 'Spring', label: 'Spring' }]} />
          <Button variant="secondary" disabled={busy} onClick={() => run(`/advising-drafts/${draft.id}/bachelor-project`, { season: projectSeason })}>Add Bachelor Project</Button>
        </div>}
      </>}</div>
      </section>
      </div>
      </div>
      <section className="draft-panel draft-validation" aria-label="Schedule validation">
      <div>
      <h3>Validation issues</h3>
      {draft.issues.length ? <ul>{draft.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul> : <p>No blocking course or timetable issues.</p>}
      </div>
      <div className="draft-next-step">
      {draft.status !== 'Processed' && <>
        <p>Choose each course&apos;s groups, mark the schedule ready for student review and process it on the Advising schedule draft page.</p>
        {onNavigate && <Button variant="secondary" onClick={() => onNavigate('advising-schedule-draft')}>Open Advising schedule draft</Button>}
      </>}
      {draft.status === 'Processed' && <form className="form" onSubmit={(e) => { e.preventDefault(); action('reopen', { reason }) }}><FormField id="reopen-reason" label="Reason for reopening" required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /><Button type="submit" disabled={busy}>Reopen as draft</Button></form>}
      </div>
      </section>
      <section className="draft-panel draft-history" aria-labelledby="draft-history-heading"><h3 id="draft-history-heading">Schedule history</h3><ol className="extra-hours-history">{draft.history.map((h, i) => <li key={i}><time dateTime={h.at}>{formatDateTime(h.at)}</time><span>{h.event} {h.note}</span></li>)}</ol></section>
    </>}
  </Card></main>
}
