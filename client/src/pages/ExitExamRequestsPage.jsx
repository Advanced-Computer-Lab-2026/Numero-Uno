import { useEffect, useRef, useState } from 'react'
import { decideExitExamRequest, getAllExitExamRequests } from '../api/exitExamApi'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import Modal from '../components/ui/Modal'
import '../components/ExitExamRequests.css'
import './ExitExamRequestsPage.css'
import { EXIT_EXAM_STATUS, exitExamStatus } from '../utils/exitExamStatus'
import { formatDateTime } from '../utils/formatDate'

const NOTE_MAX = 1000
const STATUS_OPTIONS = Object.entries(EXIT_EXAM_STATUS).map(([value, { label }]) => ({ value, label }))

const formatTime = (value) => (value ? formatDateTime(value) : '—')
const studentText = (student) => `${student.fullName ?? '—'} (${student.studentId ?? 'no ID'})`
const courseText = (course) => (course ? `${course.code} – ${course.name}` : '—')
// "Salma Wael" -> "SW", for the review popup's avatar.
const initials = (name = '') =>
  String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('')

// Req 109: a Coordinator sees every exit-exam request (pending ones first) and approves or rejects a pending one
// with a response note. Approval lets the course be covered by an exit exam in the student's graduation plan;
// after a rejection the Advisor must place the course in a valid term.
function ExitExamRequestsPage({ token, onSessionExpired }) {
  const [status, setStatus] = useState('pending')
  const [data, setData] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [selected, setSelected] = useState(null)
  const [note, setNote] = useState('')
  const [submit, setSubmit] = useState({ status: 'idle' })
  const [done, setDone] = useState(null)
  const headingRef = useRef(null)
  const messageRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    getAllExitExamRequests(token, status)
      .then(({ requests }) => {
        if (!cancelled) setData({ status: 'loaded', requests })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setData({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, status, attempt, onSessionExpired])

  useEffect(() => {
    if (done || submit.status === 'error') messageRef.current?.focus()
  }, [done, submit.status])

  const reload = () => {
    setData({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  const changeStatus = (event) => {
    setStatus(event.target.value)
    setSelected(null)
    setData({ status: 'loading' })
  }

  const open = (request) => {
    setSelected(request)
    setNote('')
    setSubmit({ status: 'idle' })
    setDone(null)
  }

  // The popup puts focus back on the Review button that opened it.
  const close = () => {
    setSelected(null)
  }

  const send = async (decision) => {
    if (!note.trim()) {
      setSubmit({ status: 'error', message: 'Write a response note for the Advisor and the student.' })
      return
    }
    setSubmit({ status: 'saving', decision })
    try {
      const { request } = await decideExitExamRequest(token, selected.id, { decision, note })
      setSelected(null)
      setSubmit({ status: 'idle' })
      setDone(
        `${request.course?.code ?? 'The'} exit-exam request for ${request.student.fullName} was ${exitExamStatus(request.status).label.toLowerCase()}.`,
      )
      reload()
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else {
        setSubmit({ status: 'error', message: error.message })
        // Someone else may have decided it meanwhile: show the current list.
        if (error.status === 409) reload()
      }
    }
  }

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          Exit-exam requests
        </h1>

        <div className="advising-filters">
          <SelectField
            id="exit-exam-status"
            label="Status"
            value={status}
            onChange={changeStatus}
            options={STATUS_OPTIONS}
            placeholder="All statuses"
          />
        </div>

        {done && (
          <Alert tone="success" ref={messageRef}>
            {done}
          </Alert>
        )}

        {data.status === 'loading' && <p>Loading exit-exam requests...</p>}

        {data.status === 'error' && (
          <>
            <Alert tone="error">{data.message}</Alert>
            <Button variant="secondary" onClick={reload}>
              Try again
            </Button>
          </>
        )}

        {data.status === 'loaded' && data.requests.length === 0 && (
          status === 'pending' ? (
            <EmptyState icon="check" title="All caught up"
              action={<Button variant="secondary" size="sm" onClick={() => setStatus('')}>Show all requests</Button>}>
              No exit-exam requests are waiting for a decision.
            </EmptyState>
          ) : (
            <EmptyState icon="search" title="Nothing here">No exit-exam requests match.</EmptyState>
          )
        )}

        {data.status === 'loaded' && data.requests.length > 0 && (
          <div className="account-table-wrap">
            <p className="catalogue-count" aria-live="polite">
              {data.requests.length} request(s)
            </p>
            <table className="account-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Course</th>
                  <th>Advisor&apos;s reason</th>
                  <th>Requested by</th>
                  <th>Requested</th>
                  <th>Status</th>
                  <th>Response</th>
                </tr>
              </thead>
              <tbody>
                {data.requests.map((request) => {
                  const shown = exitExamStatus(request.status)
                  return (
                    <tr key={request.id}>
                      <th scope="row">{studentText(request.student)}</th>
                      <td>{courseText(request.course)}</td>
                      <td>{request.reason}</td>
                      <td>{request.requestedBy?.fullName ?? '—'}</td>
                      <td>{formatTime(request.createdAt)}</td>
                      <td>
                        <Badge tone={shown.tone}>{shown.label}</Badge>
                      </td>
                      <td>
                        {request.response ? (
                          <>
                            {request.response.note}
                            <br />
                            <small>
                              {request.response.decidedBy?.fullName ?? '—'} · {formatTime(request.response.decidedAt)}
                            </small>
                          </>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => open(request)}
                            aria-label={`Review the exit-exam request for ${request.student.fullName}`}
                          >
                            Review
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && (
        <Modal
          eyebrow="Review exit-exam request"
          title={selected.student?.fullName ?? 'Student'}
          avatar={initials(selected.student?.fullName)}
          subtitle={selected.student?.studentId ? <span>{selected.student.studentId}</span> : null}
          aside={<Badge tone={exitExamStatus(selected.status).tone}>{exitExamStatus(selected.status).label}</Badge>}
          closeLabel="Close review"
          onClose={() => {
            if (submit.status !== 'saving') close()
          }}
        >
          <div className="exit-review">
            <div className="exit-exam-course">
              <div className="exit-exam-course-main">
                <span className="exit-exam-course-label">Course for the exit exam</span>
                <strong className="exit-exam-course-code">{selected.course?.code ?? '—'}</strong>
                <span className="exit-exam-course-name">{selected.course?.name}</span>
              </div>
              {selected.course?.creditHours != null && (
                <span className="exit-exam-course-hours">{selected.course.creditHours} credit hours</span>
              )}
            </div>

            <p className="exit-review-meta">
              Requested {formatTime(selected.createdAt)} by {selected.requestedBy?.fullName ?? '—'}
              {selected.requestedBy?.email && <span> · {selected.requestedBy.email}</span>}
            </p>

            <figure className="exit-review-reason">
              <figcaption>Advisor&apos;s reason</figcaption>
              <blockquote>{selected.reason}</blockquote>
            </figure>

            <form className="form exit-review-form" onSubmit={(event) => event.preventDefault()} noValidate>
              <div className="field exit-exam-field">
                <label htmlFor="exit-exam-note">Response note</label>
                <p className="exit-exam-question" id="exit-exam-note-hint">
                  The Advisor and the student will see this note.
                </p>
                <textarea
                  id="exit-exam-note"
                  className="input"
                  rows={3}
                  maxLength={NOTE_MAX}
                  value={note}
                  aria-describedby="exit-exam-note-hint exit-exam-note-count"
                  aria-invalid={submit.status === 'error'}
                  onChange={(event) => setNote(event.target.value)}
                />
                <p className="exit-exam-count" id="exit-exam-note-count">
                  {note.length} / {NOTE_MAX}
                </p>
              </div>

              {submit.status === 'error' && (
                <Alert tone="error" ref={messageRef}>
                  {submit.message}
                </Alert>
              )}

              <div className="exit-review-actions">
                <Button variant="link" onClick={close} disabled={submit.status === 'saving'}>
                  Cancel
                </Button>
                <Button variant="destructive" onClick={() => send('reject')} disabled={submit.status === 'saving'}>
                  {submit.status === 'saving' && submit.decision === 'reject' ? 'Rejecting…' : 'Reject'}
                </Button>
                <Button onClick={() => send('approve')} disabled={submit.status === 'saving'}>
                  {submit.status === 'saving' && submit.decision === 'approve' ? 'Approving…' : 'Approve'}
                </Button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </main>
  )
}

export default ExitExamRequestsPage
