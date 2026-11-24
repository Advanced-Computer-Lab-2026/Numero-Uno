import { useEffect, useRef, useState } from 'react'
import {
  decideSlotChangeRequest,
  getSlotChangeRequestDetail,
  listSlotChangeRequests,
} from '../api/slotChangeRequestApi'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import {
  formatRequestTime,
  slotChangeStatusTone,
  slotText,
} from '../utils/slotChangeDisplay'
import { formatDeadline } from '../utils/termDisplay'

const EMPTY_FILTERS = {
  search: '',
  status: '',
  advisor: '',
  course: '',
  submittedFrom: '',
  submittedTo: '',
}

const COMPONENT_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }
const MAX_RESPONSE_NOTE = 1000

const seatSummary = (slot) => {
  if (slot?.remainingCapacity == null || slot?.maxCapacity == null) return '—'
  return `${slot.remainingCapacity} remaining (${slot.assignedStudentCount}/${slot.maxCapacity} assigned)`
}

// Req 43-48 (Advisor & Coordinator):
//   Req 43: view advising-student slot-change requests (Advisor: assigned students; Coordinator: all)
//   Req 44: search by student ID, student name or course code
//   Req 45: filter by request status, Advisor, course and submission date range
//   Req 46: select a request from displayed results to open its details (and return to the same results)
//   Req 47: compare current slot with available alternatives, remaining seats and timetable clashes
//   Req 48: approve (choosing exact replacement slot) or reject with optional response note
function StaffSlotChangeRequestsPage({ user, token, onSessionExpired }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [applied, setApplied] = useState(EMPTY_FILTERS)
  const [state, setState] = useState({ status: 'loading' })
  const [options, setOptions] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [listStale, setListStale] = useState(false)

  // Req 46-48: selected request detail state
  const [selectedId, setSelectedId] = useState(null)
  const [detail, setDetail] = useState({ status: 'idle' })
  const [detailVersion, setDetailVersion] = useState(0)
  const [selectedSlotId, setSelectedSlotId] = useState('')
  const [responseNote, setResponseNote] = useState('')
  const [submitting, setSubmitting] = useState(null) // 'approve' | 'reject' | null
  const [decisionNotice, setDecisionNotice] = useState(null) // { tone, message } | null

  const headingRef = useRef(null)
  const detailHeadingRef = useRef(null)
  const noticeRef = useRef(null)

  const rangeError =
    filters.submittedFrom && filters.submittedTo && filters.submittedFrom > filters.submittedTo
      ? 'Submitted from must be on or before submitted to.'
      : ''

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (selectedId && detail.status === 'loaded') {
      detailHeadingRef.current?.focus()
    }
  }, [selectedId, detail.status])

  useEffect(() => {
    if (decisionNotice) noticeRef.current?.focus()
  }, [decisionNotice])

  useEffect(() => {
    let cancelled = false
    listSlotChangeRequests(token, applied)
      .then(({ requests, filterOptions }) => {
        if (cancelled) return
        setOptions(filterOptions)
        setState({ status: 'loaded', requests })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, applied, reloadKey, onSessionExpired])

  useEffect(() => {
    if (!selectedId) return undefined
    let cancelled = false
    getSlotChangeRequestDetail(token, selectedId)
      .then((data) => {
        if (cancelled) return
        setDetail({ status: 'loaded', ...data })
        // Keep current selection if it is still selectable; otherwise clear it.
        setSelectedSlotId((prev) =>
          data.alternatives.some((alt) => alt.id === prev && alt.selectable) ? prev : '',
        )
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setDetail({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, selectedId, detailVersion, onSessionExpired])

  const apply = (next) => {
    setFilters(next)
    if (next.submittedFrom && next.submittedTo && next.submittedFrom > next.submittedTo) return
    setState({ status: 'loading' })
    setApplied(next)
  }

  const setFilter = (name) => (event) => apply({ ...filters, [name]: event.target.value })

  const submitSearch = (event) => {
    event.preventDefault()
    if (rangeError) return
    setState({ status: 'loading' })
    setApplied(filters)
  }

  const clearAll = () => {
    setFilters(EMPTY_FILTERS)
    setState({ status: 'loading' })
    setApplied(EMPTY_FILTERS)
  }

  const openRequest = (id) => {
    setDecisionNotice(null)
    setSelectedSlotId('')
    setResponseNote('')
    setDetail({ status: 'loading' })
    setSelectedId(id)
  }

  const backToResults = () => {
    setSelectedId(null)
    setDetail({ status: 'idle' })
    setDecisionNotice(null)
    setSelectedSlotId('')
    setResponseNote('')
    if (listStale) {
      setListStale(false)
      setState({ status: 'loading' })
      setReloadKey((k) => k + 1)
    }
  }

  const handleDecision = async (decision) => {
    if (!selectedId || submitting) return
    if (decision === 'approve' && !selectedSlotId) {
      setDecisionNotice({ tone: 'error', message: 'Choose an available replacement slot before approving.' })
      return
    }
    setSubmitting(decision)
    setDecisionNotice(null)
    try {
      const updated = await decideSlotChangeRequest(token, selectedId, {
        decision,
        ...(decision === 'approve' ? { replacementSlotId: selectedSlotId } : {}),
        note: responseNote,
      })
      setDetail({ status: 'loaded', ...updated })
      setSelectedSlotId('')
      setResponseNote('')
      setListStale(true)
      setDecisionNotice({
        tone: 'success',
        message:
          decision === 'approve'
            ? 'Slot-change request approved. The student schedule and both slot capacities were updated.'
            : 'Slot-change request rejected. The student schedule was left unchanged.',
      })
    } catch (error) {
      if (error.status === 401) {
        onSessionExpired(error.message)
        return
      }
      setDecisionNotice({ tone: 'error', message: error.message })
      // Refresh live seats/clashes/status after a 409 conflict so the user immediately sees why it failed.
      if (error.status === 409) {
        setDetailVersion((v) => v + 1)
      }
    } finally {
      setSubmitting(null)
    }
  }

  const filtersActive = Object.values(filters).some((value) => value.trim())
  const isCoordinator = user?.role === 'coordinator'

  const statusOptions = (options?.statuses ?? ['Pending', 'Approved', 'Rejected', 'Withdrawn']).map((value) => ({
    value,
    label: value,
  }))
  const advisorOptions = (options?.advisors ?? []).map((advisor) => ({
    value: advisor.id,
    label: advisor.id === user?.id ? `${advisor.fullName} (Me)` : advisor.fullName,
  }))
  const courseOptions = (options?.courses ?? []).map((course) => ({
    value: course.id,
    label: `${course.code} — ${course.name}`,
  }))

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          Slot-change requests
        </h1>
        <p className="subtitle">
          {isCoordinator
            ? 'All advising-student slot-change requests across Advisors.'
            : 'Slot-change requests from your assigned advising students.'}
        </p>

        {selectedId ? (
          <section aria-label="Slot-change request details">
            <Button variant="link" onClick={backToResults}>
              Back to results
            </Button>

            {detail.status === 'loading' && <p role="status">Loading request details...</p>}

            {detail.status === 'error' && (
              <>
                <Alert tone="error">{detail.message}</Alert>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDetail({ status: 'loading' })
                    setDetailVersion((v) => v + 1)
                  }}
                >
                  Try again
                </Button>
              </>
            )}

            {detail.status === 'loaded' && (
              <>
                <h2 ref={detailHeadingRef} tabIndex={-1}>
                  {detail.request.student?.fullName ?? 'Student'} —{' '}
                  {detail.request.course
                    ? `${detail.request.course.code} (${COMPONENT_LABELS[detail.request.componentType] ?? detail.request.componentType})`
                    : detail.request.componentType}
                </h2>

                {decisionNotice && (
                  <Alert tone={decisionNotice.tone} ref={noticeRef}>
                    {decisionNotice.message}
                  </Alert>
                )}

                <dl className="advising-details">
                  <div>
                    <dt>Student</dt>
                    <dd>
                      {detail.request.student?.fullName ?? '—'}
                      {detail.request.student?.studentId ? ` (${detail.request.student.studentId})` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>Advisor</dt>
                    <dd>{detail.request.advisor?.fullName ?? 'Unassigned'}</dd>
                  </div>
                  <div>
                    <dt>Term</dt>
                    <dd>{detail.request.term ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Schedule status</dt>
                    <dd>{detail.draftStatus ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Advising deadline</dt>
                    <dd>{detail.advisingDeadline ? formatDeadline(detail.advisingDeadline) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Request status</dt>
                    <dd>
                      <Badge tone={slotChangeStatusTone(detail.request.status)}>{detail.request.status}</Badge>
                    </dd>
                  </div>
                  <div>
                    <dt>Submitted</dt>
                    <dd>{formatRequestTime(detail.request.createdAt)}</dd>
                  </div>
                  <div>
                    <dt>Student preference note</dt>
                    <dd>{detail.request.note || '—'}</dd>
                  </div>
                </dl>

                {detail.request.response && (
                  <section className="records-section" aria-label="Recorded decision">
                    <h3>Recorded decision</h3>
                    <dl className="advising-details">
                      <div>
                        <dt>Decided by</dt>
                        <dd>{detail.request.response.respondedBy?.fullName ?? '—'}</dd>
                      </div>
                      <div>
                        <dt>Decided at</dt>
                        <dd>{formatRequestTime(detail.request.response.respondedAt)}</dd>
                      </div>
                      <div>
                        <dt>Response note</dt>
                        <dd>{detail.request.response.note || '—'}</dd>
                      </div>
                      {detail.request.replacementSlot && (
                        <div>
                          <dt>Replacement slot</dt>
                          <dd>{slotText(detail.request.replacementSlot)}</dd>
                        </div>
                      )}
                    </dl>
                  </section>
                )}

                <section className="records-section" aria-label="Current slot">
                  <h3>Current slot</h3>
                  <dl className="advising-details">
                    <div>
                      <dt>Assigned slot</dt>
                      <dd>{detail.currentSlot ? slotText(detail.currentSlot) : '—'}</dd>
                    </div>
                    <div>
                      <dt>Seats</dt>
                      <dd>{seatSummary(detail.currentSlot)}</dd>
                    </div>
                  </dl>
                </section>

                <section className="records-section" aria-label="Available alternatives">
                  <h3>Available alternatives ({detail.alternatives.length})</h3>
                  {detail.alternatives.length === 0 ? (
                    <Alert tone="info">No alternative slots exist for this course component.</Alert>
                  ) : (
                    <div className="account-table-wrap">
                      <table className="account-table">
                        <thead>
                          <tr>
                            {detail.canDecide && <th>Select</th>}
                            <th>Group</th>
                            <th>Day &amp; time</th>
                            <th>Room</th>
                            <th>Remaining seats</th>
                            <th>Timetable clash</th>
                            <th>Availability</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.alternatives.map((alt) => (
                            <tr key={alt.id}>
                              {detail.canDecide && (
                                <td>
                                  <input
                                    type="radio"
                                    name="replacementSlot"
                                    value={alt.id}
                                    checked={selectedSlotId === alt.id}
                                    disabled={!alt.selectable || submitting !== null}
                                    aria-label={`Select group ${alt.groupNumber} (${alt.day} ${alt.startTime}-${alt.endTime})`}
                                    onChange={() => setSelectedSlotId(alt.id)}
                                  />
                                </td>
                              )}
                              <th scope="row">
                                {COMPONENT_LABELS[alt.type] ?? alt.type} {alt.groupNumber}
                              </th>
                              <td>
                                {alt.day} {alt.startTime}–{alt.endTime}
                              </td>
                              <td>{alt.room}</td>
                              <td>{seatSummary(alt)}</td>
                              <td>
                                {alt.clash ? (
                                  <Badge tone="error">Clashes with {alt.clash}</Badge>
                                ) : (
                                  <Badge tone="success">No clash</Badge>
                                )}
                              </td>
                              <td>
                                {alt.selectable ? (
                                  <Badge tone="success">Available</Badge>
                                ) : alt.full ? (
                                  <Badge tone="warning">Full</Badge>
                                ) : (
                                  <Badge tone="error">Clash</Badge>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {detail.scheduleSlots?.length > 0 && (
                  <section className="records-section" aria-label="Student other scheduled slots">
                    <h3>Student&apos;s other scheduled slots</h3>
                    <ul>
                      {detail.scheduleSlots.map((entry, idx) => (
                        <li key={`${entry.course.id}-${entry.slot.id}-${idx}`}>
                          <strong>{entry.course.code}</strong> — {slotText(entry.slot)}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {detail.canDecide ? (
                  <section className="records-section" aria-label="Decision">
                    <h3>Approve or reject request</h3>
                    <p className="field-hint">
                      To approve, select one available replacement slot above. The schedule stays Ready for Student
                      Review until all pending requests are resolved and processed.
                    </p>
                    <div className="field">
                      <label htmlFor="slot-change-response-note">Response note (optional)</label>
                      <textarea
                        id="slot-change-response-note"
                        className="input"
                        rows={3}
                        maxLength={MAX_RESPONSE_NOTE}
                        value={responseNote}
                        onChange={(event) => setResponseNote(event.target.value)}
                      />
                    </div>
                    <div className="form-actions">
                      <Button
                        type="button"
                        disabled={!selectedSlotId || submitting !== null}
                        loading={submitting === 'approve'}
                        loadingText="Approving..."
                        onClick={() => handleDecision('approve')}
                      >
                        Approve request
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={submitting !== null}
                        loading={submitting === 'reject'}
                        loadingText="Rejecting..."
                        onClick={() => handleDecision('reject')}
                      >
                        Reject request
                      </Button>
                    </div>
                  </section>
                ) : (
                  detail.cannotDecideReason && (
                    <Alert tone="info">{detail.cannotDecideReason}</Alert>
                  )
                )}
              </>
            )}
          </section>
        ) : (
          <>
            <form className="form" role="search" onSubmit={submitSearch}>
              <FormField
                id="slot-change-search"
                label="Search"
                type="search"
                hint="Student ID (e.g. 61-4301), student name or course code (e.g. CSEN 401)."
                value={filters.search}
                onChange={(event) => setFilters({ ...filters, search: event.target.value })}
              />
              <Button type="submit" variant="secondary" disabled={Boolean(rangeError)}>
                Search
              </Button>
            </form>

            <div className="advising-filters">
              <SelectField
                id="slot-change-status"
                label="Request status"
                value={filters.status}
                onChange={setFilter('status')}
                options={statusOptions}
                placeholder="All statuses"
              />

              <SelectField
                id="slot-change-advisor"
                label="Advisor"
                value={filters.advisor}
                onChange={setFilter('advisor')}
                options={advisorOptions}
                placeholder="All advisors"
              />

              <SelectField
                id="slot-change-course"
                label="Course"
                value={filters.course}
                onChange={setFilter('course')}
                options={courseOptions}
                placeholder="All courses"
              />

              <FormField
                id="slot-change-from"
                label="Submitted from"
                type="date"
                value={filters.submittedFrom}
                onChange={setFilter('submittedFrom')}
              />

              <FormField
                id="slot-change-to"
                label="Submitted to"
                type="date"
                value={filters.submittedTo}
                onChange={setFilter('submittedTo')}
              />
            </div>

            {rangeError && <Alert tone="error">{rangeError}</Alert>}

            {filtersActive && (
              <Button variant="link" onClick={clearAll}>
                Clear search and filters
              </Button>
            )}

            {state.status === 'loading' && <p role="status">Loading slot-change requests...</p>}

            {state.status === 'error' && (
              <>
                <Alert tone="error">{state.message}</Alert>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setState({ status: 'loading' })
                    setReloadKey((k) => k + 1)
                  }}
                >
                  Try again
                </Button>
              </>
            )}

            {state.status === 'loaded' && state.requests.length === 0 && (
              <Alert tone="info">
                {filtersActive
                  ? 'No slot-change requests match your search or filters.'
                  : 'There are no slot-change requests yet.'}
              </Alert>
            )}

            {state.status === 'loaded' && state.requests.length > 0 && (
              <div className="account-table-wrap">
                <p className="catalogue-count" aria-live="polite">
                  {state.requests.length} slot-change request(s)
                </p>
                <table className="account-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Advisor</th>
                      <th>Course &amp; slot</th>
                      <th>Status</th>
                      <th>Submitted</th>
                      <th>Note &amp; response</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.requests.map((item) => (
                      <tr key={item.id}>
                        <th scope="row">
                          {item.student?.fullName ?? 'Unknown student'}
                          {item.student?.studentId && (
                            <>
                              <br />
                              <small>{item.student.studentId}</small>
                            </>
                          )}
                        </th>
                        <td>{item.advisor?.fullName ?? 'Unassigned'}</td>
                        <td>
                          <strong>{item.course ? `${item.course.code} — ${item.course.name}` : 'Course'}</strong>
                          <br />
                          <span>
                            {COMPONENT_LABELS[item.componentType] ?? item.componentType}
                            {item.currentSlot ? ` · ${slotText(item.currentSlot)}` : ''}
                          </span>
                          {item.term && (
                            <>
                              <br />
                              <small>{item.term}</small>
                            </>
                          )}
                        </td>
                        <td>
                          <Badge tone={slotChangeStatusTone(item.status)}>{item.status}</Badge>
                        </td>
                        <td>{formatRequestTime(item.createdAt)}</td>
                        <td>
                          {item.note && <p>{item.note}</p>}
                          {item.replacementSlot && (
                            <p>
                              <strong>Replacement:</strong> {slotText(item.replacementSlot)}
                            </p>
                          )}
                          {item.response?.note && (
                            <p>
                              <strong>Response:</strong> {item.response.note}
                            </p>
                          )}
                          {!item.note && !item.replacementSlot && !item.response?.note && '—'}
                        </td>
                        <td>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openRequest(item.id)}
                            aria-label={`Open request for ${item.student?.fullName ?? 'student'} (${item.course?.code ?? 'course'})`}
                          >
                            Open
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Card>
    </main>
  )
}

export default StaffSlotChangeRequestsPage
