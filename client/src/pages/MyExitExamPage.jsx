import { useEffect, useRef, useState } from 'react'
import { getMyExitExamRequests } from '../api/exitExamApi'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { exitExamStatus } from '../utils/exitExamStatus'
import { formatDateTime } from '../utils/formatDate'

const formatTime = (value) => (value ? formatDateTime(value) : '—')

// What each status means for the student, in plain words.
const MEANING = {
  pending: 'Your Advisor asked for an exit exam. The Coordinator has not decided yet.',
  approved: 'The course can be covered by an exit exam in your graduation plan.',
  rejected: 'The course must be placed in a Winter, Spring or Summer term of your graduation plan instead.',
}

// Req 115: an Advising Student sees the exit-exam requests their Advisor submitted for them, with each request's
// status and the Coordinator's response. Read-only: only Advisors request and only Coordinators decide.
function MyExitExamPage({ token, onSessionExpired }) {
  const [data, setData] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const headingRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    getMyExitExamRequests(token)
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
  }, [token, attempt, onSessionExpired])

  const retry = () => {
    setData({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          My exit exam
        </h1>
        <p className="subtitle">
          When you have one remaining failed course that cannot be repeated before graduation, your Advisor may ask for
          an exit exam. The Coordinator approves or rejects it.
        </p>

        {data.status === 'loading' && <p>Loading your exit-exam requests...</p>}

        {data.status === 'error' && (
          <>
            <Alert tone="error">{data.message}</Alert>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </>
        )}

        {data.status === 'loaded' && data.requests.length === 0 && (
          <Alert tone="info">No exit exam has been requested for you.</Alert>
        )}

        {data.status === 'loaded' &&
          data.requests.map((request, index) => {
            const shown = exitExamStatus(request.status)
            return (
              <section
                key={request.id}
                className="exit-exam-request"
                aria-label={`Exit-exam request for ${request.course?.code ?? 'a course'}`}
              >
                <h2 className="section-heading">
                  {request.course ? `${request.course.code} – ${request.course.name}` : 'Course'}{' '}
                  <Badge tone={shown.tone}>{shown.label}</Badge>
                  {index === 0 && data.requests.length > 1 && <small> (latest)</small>}
                </h2>
                <p>{MEANING[request.status]}</p>

                <dl className="advising-details">
                  {[
                    ['Credit hours', request.course?.creditHours],
                    ['Requested by', request.requestedBy?.fullName],
                    ['Requested on', formatTime(request.createdAt)],
                    ["Advisor's reason", request.reason],
                    ['Coordinator response', request.response ? request.response.note : 'Awaiting decision'],
                    ['Decided by', request.response?.decidedBy?.fullName],
                    ['Decided on', request.response ? formatTime(request.response.decidedAt) : null],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value ?? '—'}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )
          })}
      </Card>
    </main>
  )
}

export default MyExitExamPage
