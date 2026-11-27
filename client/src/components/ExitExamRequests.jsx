import { useEffect, useRef, useState } from 'react'
import { createExitExamRequest, getExitExamRequests } from '../api/exitExamApi'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'
import { exitExamStatus } from '../utils/exitExamStatus'
import { formatDateTime } from '../utils/formatDate'
import './ExitExamRequests.css'

const REASON_MAX = 1000
// A request in one of these states stops a new one for the same course (the server applies the same rule).
const OPEN_STATUSES = ['pending', 'approved']

const formatTime = (value) => (value ? formatDateTime(value) : '—')

// Req 108: in an advising student's details, an Advisor requests an exit exam for the student's single
// remaining failed course and sees the requests made so far with their status.
function ExitExamRequests({ token, studentId, onSessionExpired }) {
  const [data, setData] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [reason, setReason] = useState('')
  const [submit, setSubmit] = useState({ status: 'idle' })
  const messageRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getExitExamRequests(token, studentId)
      .then((result) => {
        if (!cancelled) setData({ status: 'loaded', ...result })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setData({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, studentId, onSessionExpired, attempt])

  useEffect(() => {
    if (submit.status === 'done' || submit.status === 'error') messageRef.current?.focus()
  }, [submit.status])

  const reload = () => {
    setData({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  const send = async (event) => {
    event.preventDefault()
    if (!reason.trim()) {
      setSubmit({ status: 'error', message: 'Explain why the course cannot be placed in the next Winter, Spring or Summer term.' })
      return
    }
    setSubmit({ status: 'saving' })
    try {
      const { request } = await createExitExamRequest(token, studentId, {
        courseId: data.eligibility.course.id,
        reason,
      })
      setReason('')
      setSubmit({ status: 'done', message: `Exit exam requested for ${request.course.code}. It is waiting for the Coordinator's decision.` })
      reload()
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setSubmit({ status: 'error', message: error.message })
    }
  }

  const eligibility = data.eligibility
  const hasOpenRequest = (data.requests ?? []).some((item) => OPEN_STATUSES.includes(item.status))

  return (
    <section aria-label="Exit exam" className="exit-exam">
      <div className="exit-exam-heading">
        <h2 className="section-heading">Exit exam</h2>
        {data.status === 'loaded' && eligibility?.eligible && <Badge tone="success">Eligible</Badge>}
      </div>

      {data.status === 'loading' && <p>Loading exit-exam requests...</p>}

      {data.status === 'error' && (
        <>
          <Alert tone="error">{data.message}</Alert>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </>
      )}

      {submit.status === 'done' && (
        <Alert tone="success" ref={messageRef}>
          {submit.message}
        </Alert>
      )}

      {/* Why the form isn't shown. Skipped when a pending or approved request explains it already (its card says
          so), and right after a request is made (the green message says so). */}
      {data.status === 'loaded' && !eligibility.eligible && !hasOpenRequest && submit.status !== 'done' && (
        <Alert tone="info">{eligibility.message}</Alert>
      )}

      {data.status === 'loaded' && eligibility.eligible && (
        <form className="form exit-exam-form" onSubmit={send} noValidate>
          <div className="exit-exam-course">
            <div className="exit-exam-course-main">
              <span className="exit-exam-course-label">Only remaining failed course</span>
              <strong className="exit-exam-course-code">{eligibility.course.code}</strong>
              <span className="exit-exam-course-name">{eligibility.course.name}</span>
            </div>
            {eligibility.course.creditHours != null && (
              <span className="exit-exam-course-hours">{eligibility.course.creditHours} credit hours</span>
            )}
          </div>

          <div className="field exit-exam-field">
            <label htmlFor="exit-exam-reason">Reason</label>
            <p className="exit-exam-question" id="exit-exam-reason-question">
              Why can this course not be placed in the next Winter, Spring or Summer term?
            </p>
            <textarea
              id="exit-exam-reason"
              className="input"
              rows={3}
              maxLength={REASON_MAX}
              value={reason}
              aria-describedby="exit-exam-reason-question exit-exam-reason-count"
              aria-invalid={submit.status === 'error'}
              onChange={(event) => setReason(event.target.value)}
            />
            <p className="exit-exam-count" id="exit-exam-reason-count">
              {reason.length} / {REASON_MAX}
            </p>
          </div>

          {submit.status === 'error' && (
            <Alert tone="error" ref={messageRef}>
              {submit.message}
            </Alert>
          )}

          <div className="form-actions">
            <Button type="submit" disabled={submit.status === 'saving'}>
              {submit.status === 'saving' ? 'Requesting…' : 'Request exit exam'}
            </Button>
          </div>
        </form>
      )}

      {data.status === 'loaded' && data.requests.length > 0 && (
        <div className="exit-exam-requests">
          <h3 className="exit-exam-requests-title">
            {data.requests.length === 1 ? 'Request' : `Requests (${data.requests.length})`}
          </h3>
          <ul className="exit-exam-request-list">
            {[...data.requests]
              .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
              .map((item) => {
                const status = exitExamStatus(item.status)
                return (
                  <li key={item.id} className={`exit-exam-request is-${item.status}`}>
                    <div className="exit-exam-request-top">
                      <div className="exit-exam-request-course">
                        <strong>{item.course?.code ?? '—'}</strong>
                        <span>{item.course?.name}</span>
                      </div>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </div>

                    <p className="exit-exam-request-meta">
                      Requested {formatTime(item.createdAt)} by {item.requestedBy?.fullName ?? '—'}
                    </p>

                    <dl className="exit-exam-request-body">
                      <div>
                        <dt>Advisor&apos;s reason</dt>
                        <dd>{item.reason}</dd>
                      </div>
                      {/* Req 109: the Coordinator's note; a rejected course must be placed in a valid term. */}
                      <div>
                        <dt>Coordinator response</dt>
                        {item.response ? (
                          <dd>
                            {item.response.note}
                            <span className="exit-exam-request-by">
                              {item.response.decidedBy?.fullName ?? '—'} · {formatTime(item.response.decidedAt)}
                            </span>
                          </dd>
                        ) : (
                          <dd className="exit-exam-request-waiting">Awaiting the Coordinator&apos;s decision</dd>
                        )}
                      </div>
                    </dl>
                  </li>
                )
              })}
          </ul>
        </div>
      )}
    </section>
  )
}

export default ExitExamRequests



