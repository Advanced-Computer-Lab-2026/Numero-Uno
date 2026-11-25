import { useEffect, useRef, useState } from 'react'
import { createExitExamRequest, getExitExamRequests } from '../api/exitExamApi'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'
import { exitExamStatus } from '../utils/exitExamStatus'
import { formatDateTime } from '../utils/formatDate'

const REASON_MAX = 1000

const courseText = (course) => (course ? `${course.code} – ${course.name}` : '—')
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

  return (
    <section aria-label="Exit exam">
      <h2 className="section-heading">Exit exam</h2>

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

      {data.status === 'loaded' && !eligibility.eligible && <Alert tone="info">{eligibility.message}</Alert>}

      {data.status === 'loaded' && eligibility.eligible && (
        <form className="form" onSubmit={send} noValidate>
          <p className="subtitle">
            The student has exactly one remaining failed course. Request an exit exam if it cannot be repeated
            before graduation.
          </p>

          <dl className="advising-details">
            <div>
              <dt>Course</dt>
              <dd>{courseText(eligibility.course)}</dd>
            </div>
            <div>
              <dt>Credit hours</dt>
              <dd>{eligibility.course.creditHours ?? '—'}</dd>
            </div>
          </dl>

          <div className="field">
            <label htmlFor="exit-exam-reason">Why can it not be placed in the next Winter, Spring or Summer term?</label>
            <textarea
              id="exit-exam-reason"
              className="input"
              rows={3}
              maxLength={REASON_MAX}
              value={reason}
              aria-describedby="exit-exam-reason-hint"
              aria-invalid={submit.status === 'error'}
              onChange={(event) => setReason(event.target.value)}
            />
            <p className="field-hint" id="exit-exam-reason-hint">
              For example: the course is not offered in those terms, or no valid placement remains. {reason.length}/
              {REASON_MAX} characters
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
        <div className="account-table-wrap">
          <table className="account-table">
            <caption className="catalogue-count">Exit-exam requests for this student</caption>
            <thead>
              <tr>
                <th>Requested</th>
                <th>Course</th>
                <th>Reason</th>
                <th>Requested by</th>
                <th>Status</th>
                <th>Coordinator response</th>
              </tr>
            </thead>
            <tbody>
              {data.requests.map((item) => {
                const status = exitExamStatus(item.status)
                return (
                  <tr key={item.id}>
                    <td>{formatTime(item.createdAt)}</td>
                    <td>{courseText(item.course)}</td>
                    <td>{item.reason}</td>
                    <td>{item.requestedBy?.fullName ?? '—'}</td>
                    <td>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </td>
                    {/* Req 109: the Coordinator's note; a rejected course must be placed in a valid term. */}
                    <td>
                      {item.response ? (
                        <>
                          {item.response.note}
                          <br />
                          <small>
                            {item.response.decidedBy?.fullName ?? '—'} · {formatTime(item.response.decidedAt)}
                          </small>
                        </>
                      ) : (
                        'Awaiting decision'
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export default ExitExamRequests



