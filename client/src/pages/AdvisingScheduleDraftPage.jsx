import { useCallback, useEffect, useRef, useState } from 'react'
import {
  addDraftCourse,
  addMandatoryDraftCourse,
  createAdvisingScheduleDraft,
  getAdvisingScheduleContext,
  getAdvisingScheduleDraft,
  getEligibleDraftCourses,
  getMandatoryDraftCourses,
  markDraftReadyForReview,
  processAdvisingSchedule,
  reopenAdvisingSchedule,
  removeDraftCourse,
  sendScheduleBackToDraft,
  setBachelorProjectSeason,
  submitDraftExtraHours,
} from '../api/advisingScheduleDraftApi'
import { labelOf, describePreference } from '../utils/preferenceTypes'
import { plural, typeLabel } from '../utils/courseDisplay'
import { formatDateTime } from '../utils/formatDate'
import { slotText } from '../utils/templateRules'
import DraftCourseSlots from '../components/DraftCourseSlots'
import AdvisingStudentSearch from '../components/AdvisingStudentSearch'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import './AdvisingScheduleDraftPage.css'

// The app's one date format ("26 Nov 2026, 13:05").
const dateTime = formatDateTime

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

// Req 75-78: the lecture, tutorial and lab group chosen for a draft course, or which ones are still missing.
function ChosenSlots({ entry }) {
  const types = entry.offering.slotTypes ?? []
  if (types.length === 0) return <p className="field-hint">No groups offered yet.</p>
  return <ul className="draft-chosen-slots">{types.map((type) => <li key={type}>{entry.slots?.[type] ? slotText(entry.slots[type]) : `${TYPE_LABELS[type]}: not chosen`}</li>)}</ul>
}

// The Type column: the catalogue type, and whether the course is a mandatory retake.
const courseType = (entry) => [entry.mandatory && 'Mandatory', entry.offering.course.type && typeLabel(entry.offering.course.type)]
  .filter(Boolean).join(' · ') || '—'

// Req 80 & 81: each changes who can see or edit the schedule, so each asks first.
const CONFIRM = {
  back: {
    question: (name) => `Send this schedule back to draft? ${name} won't see it until it is marked ready again, and will be told why.`,
    confirm: 'Send back',
    cancel: 'Keep it ready',
  },
  ready: {
    question: (name) => `Send this schedule to ${name} for review? They'll see it, and it can't be edited here any more.`,
    confirm: 'Mark ready',
    cancel: 'Keep editing',
  },
  process: {
    question: (name) => `Process this schedule? ${name} gets the final version. Changing it later needs a reopen with a reason.`,
    confirm: 'Process now',
    cancel: 'Not yet',
  },
}

function AdvisingScheduleDraftPage({ user, token, onSessionExpired, active = true }) {
  const [context, setContext] = useState({ status: 'loading' })
  const [student, setStudent] = useState(null)
  const [termId, setTermId] = useState('')
  const [bachelorProjectSeason, setBachelorProjectSeasonState] = useState('')
  const [draft, setDraft] = useState(null)
  const [eligible, setEligible] = useState([])
  const [mandatory, setMandatory] = useState([])
  const [preferences, setPreferences] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [refreshAttempt, setRefreshAttempt] = useState(0)
  const draftIdRef = useRef(null)
  const readSequence = useRef(0)
  // Req 75: the course (offering id) whose slots are open, or null.
  const [slotsFor, setSlotsFor] = useState(null)
  // Req 80 & 81: 'ready' or 'process' while that action waits for confirmation, or null.
  const [confirming, setConfirming] = useState(null)
  // The reason asked for when a ready schedule is sent back to draft.
  const [backReason, setBackReason] = useState('')
  const [extraCourseIds, setExtraCourseIds] = useState([])
  const [projectExtras, setProjectExtras] = useState(false)
  const [reopenReason, setReopenReason] = useState('')
  const headingRef = useRef(null)
  const noticeRef = useRef(null)
  const confirmRef = useRef(null)

  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])

  const loadContext = () => getAdvisingScheduleContext(token)
    .then((data) => setContext({ status: 'loaded', ...data }))
    .catch((error) => {
      if (error.status === 401) onSessionExpired(error.message)
      else setContext({ status: 'error', message: error.message })
    })

  useEffect(() => {
    let cancelled = false
    getAdvisingScheduleContext(token).then((data) => {
      if (!cancelled) setContext({ status: 'loaded', ...data })
    }).catch((error) => {
      if (cancelled) return
      if (error.status === 401) onSessionExpired(error.message)
      else setContext({ status: 'error', message: error.message })
    })
    return () => { cancelled = true }
  }, [token, onSessionExpired])

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
    else headingRef.current?.focus()
  }, [notice])

  const refreshDraft = useCallback(async (id, signal) => {
    const sequence = ++readSequence.current
    const [{ draft: nextDraft }, { courses }, { courses: mandatoryCourses }] = await Promise.all([
      getAdvisingScheduleDraft(token, id, signal),
      getEligibleDraftCourses(token, id, signal),
      getMandatoryDraftCourses(token, id, signal),
    ])
    if (signal?.aborted || sequence !== readSequence.current || draftIdRef.current !== id) return
    setDraft(nextDraft)
    setEligible(courses)
    setMandatory(mandatoryCourses)
    setPreferences(nextDraft.preferences)
    setRefreshFailed(false)
  }, [token])

  // Cached Back navigation keeps this page mounted. Refresh the same draft on
  // return, retaining the selected student/term and blocking edits until checked.
  useEffect(() => {
    if (!active) { readSequence.current += 1; return undefined }
    const id = draftIdRef.current
    if (!id) return undefined
    const controller = new AbortController()
    setRefreshing(true)
    refreshDraft(id, controller.signal).catch(error => {
      if (controller.signal.aborted) return
      setRefreshFailed(true)
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ error: `Could not refresh this schedule. ${error.message}` })
    }).finally(() => { if (!controller.signal.aborted) setRefreshing(false) })
    return () => controller.abort()
  }, [active, token, refreshAttempt, refreshDraft, onSessionExpired])

  useEffect(() => {
    const refresh = () => { if (active && draftIdRef.current) setRefreshAttempt(value => value + 1) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [active])

  const openDraft = async (event) => {
    event.preventDefault()
    if (!student || !termId) return
    setBusy(true)
    setNotice(null)
    try {
      const { draft: created } = await createAdvisingScheduleDraft(token, student.id, termId)
      draftIdRef.current = created.id
      setExtraCourseIds([]); setProjectExtras(false); setReopenReason('')
      await refreshDraft(created.id)
      setNotice('Schedule loaded. Course edits are available while its status is Draft.')
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ error: error.message })
    } finally {
      setBusy(false)
    }
  }

  const mutate = async (action, successMessage) => {
    if (busy || refreshing || refreshFailed || !active) return
    setBusy(true)
    setNotice(null)
    try {
      const { draft: updated } = await action()
      await refreshDraft(updated.id)
      setNotice(successMessage)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ error: error.message })
    } finally {
      setBusy(false)
    }
  }

  const submitExtraHours = async (event) => {
    event.preventDefault()
    if (!draft || locked || selectedExtraCourses.length === 0) return
    const requestedHours = selectedExtraCourses.reduce((sum, course) => sum + course.creditHours, 0)
    setBusy(true)
    setNotice(null)
    try {
      await submitDraftExtraHours(token, draft.id, { courses: selectedExtraCourses.map(course => course.id), requestedHours, purpose: projectExtras ? 'bachelor_project' : 'general' })
      setExtraCourseIds([])
      setProjectExtras(false)
      await refreshDraft(draft.id)
      setNotice('Extra-hours request submitted. The Coordinator can now review it.')
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ error: error.message })
    } finally { setBusy(false) }
  }

  const reopen = async (event) => {
    event.preventDefault()
    if (!draft || locked || !reopenReason.trim()) return
    setBusy(true)
    setNotice(null)
    try {
      await reopenAdvisingSchedule(token, draft.id, reopenReason.trim())
      setReopenReason('')
      await refreshDraft(draft.id)
      setNotice('Schedule reopened as a draft. The student has been notified.')
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setNotice({ error: error.message })
    } finally { setBusy(false) }
  }

  // Closes by itself when that course leaves the draft or another draft is opened.
  const slotsEntry = draft?.entries.find((entry) => entry.offering.id === slotsFor) ?? null
  // Req 76-78, 80: courses and slots change only while the schedule is a draft.
  const editable = draft?.status === 'draft'
  const locked = busy || refreshing || refreshFailed || !active
  const extraCourses = draft?.extraHoursCourses ?? eligible.map(offering => offering.course)
  const selectedExtraCourses = extraCourses.filter(course => extraCourseIds.includes(course.id))
  const mandatorySelected = draft?.entries.filter((entry) => entry.mandatory).length ?? 0
  // Req 79 & 80: the server's validation issues (missing groups, clashes, eligibility, credit hours, ...). They arrive
  // with every version of the draft, so the list follows each change, and Mark ready stays off while any is left.
  const issues = draft?.issues ?? []
  const missing = editable ? issues : []
  // A confirmation only stands while the schedule is still in the status it was asked in.
  const confirmFor = (confirming === 'ready' && editable) || (['process', 'back'].includes(confirming) && draft?.status === 'ready_for_review') ? confirming : null

  // Req 80 & 81, after the confirmation step.
  const runConfirmed = () => {
    const action = confirming
    setConfirming(null)
    if (action === 'ready') mutate(() => markDraftReadyForReview(token, draft.id), `Marked ready for ${draft.student.fullName}'s review. The student can now see this schedule.`)
    else if (action === 'back') {
      const reason = backReason
      setBackReason('')
      mutate(() => sendScheduleBackToDraft(token, draft.id, reason), 'Sent back to draft. Change what is needed, then mark it ready again.')
    } else mutate(() => processAdvisingSchedule(token, draft.id), `Schedule processed. ${draft.student.fullName} can now view and print it.`)
  }

  const termOptions = context.status === 'loaded' ? context.terms.map((term) => ({ value: term.id, label: term.label })) : []
  return <main className="page page-top stacked-page"><Card wide className="card-draft">
    <h1 ref={headingRef} tabIndex={-1}>Advising schedules</h1>
    {notice && <Alert tone={typeof notice === 'string' ? 'success' : 'error'} ref={noticeRef}>{typeof notice === 'string' ? notice : notice.error}</Alert>}
    {context.status === 'loading' && <p>Loading advising students and terms…</p>}
    {context.status === 'error' && <><Alert tone="error">{context.message}</Alert><Button onClick={loadContext}>Try again</Button></>}
    {context.status === 'loaded' && context.terms.length === 0 && <Alert tone="warning">
      No academic terms are set up yet. Sign in as an Administrator, open <strong>Academic terms</strong>, and create a term first. Then return here and reload the page.
    </Alert>}
    {context.status === 'loaded' && context.students.length === 0 && <Alert tone="warning">
      No active advising students are available. Check that advising student accounts exist and are active.
    </Alert>}
    {context.status === 'loaded' && context.terms.length > 0 && context.students.length > 0 && <div className="form draft-open-form">
      <AdvisingStudentSearch token={token} selected={student} onSelect={setStudent} onSessionExpired={onSessionExpired} disabled={locked} />
      <form className="draft-term-open" onSubmit={openDraft}>
        <SelectField id="draft-term" label="Academic term" value={termId} onChange={(event) => setTermId(event.target.value)} options={termOptions} placeholder="Choose a term" required />
        <Button type="submit" loading={busy} loadingText="Opening draft…" disabled={!student || !termId}>Create or Open draft</Button>
      </form>
    </div>}
  </Card>

  {draft && <>
    <Card wide className="card-draft">
      {refreshing && <p role="status">Refreshing this schedule…</p>}
      {refreshFailed && <Button variant="secondary" onClick={() => setRefreshAttempt(value => value + 1)}>Retry schedule refresh</Button>}
      <div className="page-heading">
        <h2>{draft.student.fullName} · {draft.term.label}</h2>
        {/* Req 80 & 81: a complete draft goes to the student for review, then is processed */}
        <div className="page-actions">
          {draft.status === 'draft' && <Button size="sm" disabled={locked || missing.length > 0 || confirmFor !== null} title={missing.length > 0 ? 'Add the required courses and groups before marking this schedule ready.' : undefined} aria-describedby={missing.length > 0 ? 'draft-still-needed' : undefined} onClick={() => setConfirming('ready')}>Mark ready for student review</Button>}
          {draft.status === 'ready_for_review' && <>
            <Button size="sm" variant="secondary" disabled={locked || confirmFor !== null} onClick={() => setConfirming('back')}>Send back to draft</Button>
            <Button size="sm" disabled={locked || confirmFor !== null} onClick={() => setConfirming('process')}>Process schedule</Button>
          </>}
        </div>
      </div>
      <p className="draft-hours">{plural(draft.entries.length, 'course')} · <span className={`status-badge draft-status-${draft.status}`}>{draft.statusLabel ?? 'Draft'}</span> · {editable ? 'Saved automatically' : 'Read-only'} · Last saved {dateTime(draft.updatedAt)}</p>
      {missing.length > 0 && <p id="draft-still-needed" className="draft-still-needed">Not ready for student review yet: resolve the {plural(missing.length, 'validation issue')} listed under Validation issues.</p>}
      {confirmFor && <div className="draft-confirm" role="group" aria-labelledby="draft-confirm-question">
        <p id="draft-confirm-question" ref={confirmRef} tabIndex={-1}>{CONFIRM[confirmFor].question(draft.student.fullName)}</p>
        {confirmFor === 'back' && <div className="field">
          <label htmlFor="draft-back-reason">Reason (the student sees it in their notification history)</label>
          <textarea id="draft-back-reason" className="input" rows={2} maxLength={500} value={backReason} onChange={(event) => setBackReason(event.target.value)} placeholder="e.g. A new exam result changed which courses he can take." />
        </div>}
        <div className="draft-confirm-actions">
          <Button size="sm" variant="secondary" onClick={() => { setConfirming(null); setBackReason('') }}>{CONFIRM[confirmFor].cancel}</Button>
          <Button size="sm" disabled={confirmFor === 'back' && !backReason.trim()} onClick={runConfirmed}>{CONFIRM[confirmFor].confirm}</Button>
        </div>
      </div>}
      {draft.status === 'ready_for_review' && <Alert tone="info">The student can see this schedule and request slot changes. It can&apos;t be edited here any more: process it once nothing is pending, or send it back to draft to change it.</Alert>}
      {draft.status === 'processed' && <>
        <Alert tone="info">Processed (version {draft.version}) on {dateTime(draft.processedAt)}. The student can view and print it.</Alert>
        <section className="records-section" aria-labelledby="reopen-heading">
          <h3 id="reopen-heading">Reopen processed schedule</h3>
          <p className="field-hint">Reopening hides this version from the student until it is ready for review again. The reason is recorded in schedule activity and the student is notified.</p>
          <form className="form" onSubmit={reopen}>
            <div className="field"><label htmlFor="reopen-reason">Reason for reopening</label><textarea id="reopen-reason" className="input" rows={3} maxLength={500} required value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} aria-describedby="reopen-reason-limit" /></div>
            <p id="reopen-reason-limit" className="field-hint">Up to 500 characters. {reopenReason.length}/500</p>
            <Button type="submit" disabled={locked || !reopenReason.trim()}>Reopen as draft</Button>
          </form>
        </section>
      </>}
      <section className="records-section" aria-labelledby="bachelor-project-heading">
        <h3 id="bachelor-project-heading">Bachelor Project</h3>
        {draft.bachelorProject ? (
          <p>Bachelor Project added for <strong>{draft.bachelorProject.season}</strong>.</p>
        ) : draft.bachelorProjectEligibility?.eligible === true && editable ? (
          <form className="extra-hours-filters" onSubmit={(event) => {
            event.preventDefault()
            mutate(() => setBachelorProjectSeason(token, draft.id, bachelorProjectSeason), `Bachelor Project added for ${bachelorProjectSeason}.`)
          }}>
            <SelectField id="bachelor-project-season" label="Bachelor Project season" value={bachelorProjectSeason}
              onChange={(event) => setBachelorProjectSeasonState(event.target.value)} required placeholder="Choose Winter or Spring"
              options={[{ value: 'Winter', label: 'Winter' }, { value: 'Spring', label: 'Spring' }]} />
            <Button type="submit" disabled={locked || !bachelorProjectSeason}>Add Bachelor Project</Button>
          </form>
        ) : (
          <p className="field-hint">{draft.bachelorProjectEligibility?.reason || 'Bachelor Project eligibility is unavailable.'}</p>
        )}
      </section>
      <section className="draft-credit-hours" aria-label="Credit hour summary">
        <div><span>Selected hours</span><strong>{draft.creditHours.selected}</strong></div>
        <div><span>Allowed hours</span><strong>{draft.creditHours.allowed ?? 'Not defined'}</strong></div>
        <div><span>Extra hours</span><strong>{draft.creditHours.extra ?? '—'}</strong></div>
        <div><span>Remaining hours</span><strong>{draft.creditHours.remaining ?? '—'}</strong></div>
      </section>
      {draft.creditHours.allowed === null && <p className="field-hint">A verified allowance is unavailable for this student profile. Non-mandatory courses cannot be added until it can be calculated.</p>}
      {draft.creditHours.extra > 0 && <Alert tone="info">Active approved extra hours: {draft.creditHours.extra}.</Alert>}
      {editable && user?.role === 'advisor' && <section className="records-section" aria-labelledby="extra-hours-request-heading">
        <h3 id="extra-hours-request-heading">Request extra hours</h3>
        <p className="field-hint">Select eligible courses that need additional approved hours. Eligibility, allowance, duplicate requests, and Bachelor Project limits are checked by the server.</p>
        {draft.bachelorProject && <label><input type="checkbox" checked={projectExtras} disabled={locked} onChange={(event) => { setProjectExtras(event.target.checked); setExtraCourseIds([]) }} /> These are Bachelor Project accompanying courses.</label>}
        {extraCourses.length === 0 ? <p>No eligible courses are available to request.</p> : <div className="extra-hours-course-choices" role="group" aria-label="Extra-hours courses">{extraCourses.map((course) => <label key={course.id}>
          <input type="checkbox" aria-label={`${course.code} · ${course.creditHours} hours`} disabled={locked} checked={extraCourseIds.includes(course.id)} onChange={(event) => setExtraCourseIds((selected) => event.target.checked ? [...selected, course.id] : selected.filter((id) => id !== course.id))} />
          <span><strong>{course.code}</strong> · {course.name} · {course.creditHours} hours</span>
        </label>)}</div>}
        <p role="status">Requested hours: <strong>{selectedExtraCourses.reduce((sum, course) => sum + course.creditHours, 0)}</strong></p>
        <Button onClick={submitExtraHours} disabled={locked || selectedExtraCourses.length === 0}>Submit extra-hours request</Button>
      </section>}
      <section className="records-section" aria-labelledby="draft-preferences-heading">
        <h3 id="draft-preferences-heading">Scheduling preferences</h3>
        {!preferences ? <p>No preferences submitted for this student. A draft can still be created.</p> : <>
          <p className="field-hint">Last updated {dateTime(preferences.updatedAt)}. Preferences are considered when feasible.</p>
          {preferences.items.length > 0 ? <ol>{preferences.items.map((item) => <li key={item.priority}><strong>{labelOf(item.type)}:</strong> {describePreference(item)}</li>)}</ol> : <p>No ranked preferences were submitted.</p>}
          {preferences.note && <p><strong>Student note:</strong> {preferences.note}</p>}
        </>}
      </section>
      <section className="records-section" aria-labelledby="draft-courses-heading">
        <h3 id="draft-courses-heading">Courses in draft</h3>
        {draft.entries.length === 0 ? <p>No courses selected yet.</p> : <div className="account-table-wrap"><table className="account-table stack-on-mobile"><thead><tr><th>Code</th><th>Course</th><th>Hours</th><th>Type</th><th>Slots</th><th>Action</th></tr></thead><tbody>{draft.entries.map((entry) => <tr key={entry.offering.id}><th scope="row">{entry.offering.course.code}</th><td>{entry.offering.course.name}</td><td data-label="Credit hours">{entry.offering.course.creditHours}</td><td data-label="Type">{courseType(entry)}</td><td><ChosenSlots entry={entry} /><Button size="sm" variant="secondary" disabled={locked} onClick={() => setSlotsFor(entry.offering.id)} aria-label={`${editable ? 'Choose' : 'View'} slots for ${entry.offering.course.code}`}>{editable ? 'Choose slots' : 'View slots'}</Button></td><td>{entry.mandatory ? 'Required course' : entry.extraRequest ? 'Settled extra course — cancellation required' : editable ? <Button size="sm" variant="destructive" disabled={locked} onClick={() => mutate(() => removeDraftCourse(token, draft.id, entry.offering.id), `${entry.offering.course.code} removed from draft.`)}>Remove</Button> : '—'}</td></tr>)}</tbody></table></div>}
        {/* Req 75-78: the chosen course's lecture, tutorial and lab groups, chosen, changed or removed here */}
        {slotsEntry && <DraftCourseSlots key={slotsEntry.offering.id} token={token} draftId={draft.id} offeringId={slotsEntry.offering.id} editable={editable && !locked} onChanged={setDraft} onClose={() => setSlotsFor(null)} onSessionExpired={onSessionExpired} />}
      </section>
      {draft.status !== 'processed' && <section className="records-section" aria-labelledby="draft-validation-heading">
        <h3 id="draft-validation-heading">Validation issues</h3>
        {issues.length > 0
          ? <><p className="field-hint">{editable ? 'Resolve these before marking the schedule ready for student review.' : 'These must be resolved before the schedule can be processed.'}</p><ul aria-live="polite">{issues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}</ul></>
          : <p role="status">{editable ? 'No validation issues. The schedule can be marked ready for student review.' : 'No validation issues.'}</p>}
      </section>}
      <section className="records-section" aria-labelledby="draft-history-heading">
        <h3 id="draft-history-heading">Schedule history</h3>
        {draft.history?.length ? <ol className="extra-hours-history">{draft.history.map((item, index) => <li key={`${item.at}-${index}`}><time dateTime={item.at}>{dateTime(item.at)}</time><span>{item.event}{item.note ? ` · ${item.note}` : ''}</span></li>)}</ol> : <p>No schedule activity recorded yet.</p>}
      </section>
    </Card>
    {editable && <Card wide className="card-draft">
      <h2>Mandatory courses</h2>
      <p className="field-hint">Select mandatory retakes first. They consume the student&apos;s available credit hours. Other courses stay unavailable until every offered mandatory course has been selected.</p>
      {mandatory.length === 0
        ? <p>{mandatorySelected > 0 ? 'All available mandatory courses are selected.' : 'No unselected mandatory courses are offered in this term.'}</p>
        : <div className="account-table-wrap"><table className="account-table"><thead><tr><th>Code</th><th>Course</th><th>Credit hours</th><th>Action</th></tr></thead><tbody>{mandatory.map((offering) => <tr key={offering.id}><th scope="row">{offering.course.code}</th><td>{offering.course.name}</td><td>{offering.course.creditHours}</td><td><Button size="sm" disabled={locked} onClick={() => mutate(() => addMandatoryDraftCourse(token, draft.id, offering.id), `${offering.course.code} added as a mandatory course.`)}>Add mandatory course</Button></td></tr>)}</tbody></table></div>}
      <h2>Eligible courses for {draft.term.label}</h2>
      <p className="field-hint">Other published, progression-eligible courses are shown here. Select all mandatory courses first; available credit hours and any active approved extra hours are enforced by the server.</p>
      {eligible.length === 0 ? <p>No other eligible courses are available for this student and term.</p> : <div className="account-table-wrap"><table className="account-table"><thead><tr><th>Code</th><th>Course</th><th>Credit hours</th><th>Prerequisites</th><th>Action</th></tr></thead><tbody>{eligible.map((offering) => <tr key={offering.id}><th scope="row">{offering.course.code}</th><td>{offering.course.name}</td><td>{offering.course.creditHours}</td><td>{offering.course.prerequisites.length ? offering.course.prerequisites.map((item) => item.code).join(', ') : 'None'}</td><td><Button size="sm" disabled={locked || mandatory.length > 0 || draft.creditHours.allowed === null || offering.course.creditHours > draft.creditHours.remaining} onClick={() => mutate(() => addDraftCourse(token, draft.id, offering.id), `${offering.course.code} added to draft.`)}>Add course</Button></td></tr>)}</tbody></table></div>}
    </Card>}
  </>}
  </main>
}

export default AdvisingScheduleDraftPage
