import { useEffect, useRef, useState } from 'react'
import { getMyExitExamRequests } from '../api/exitExamApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ExitExamRequestCard from '../components/ExitExamRequestCard'
import { exitExamStatus } from '../utils/exitExamStatus'
import { formatDateTime } from '../utils/formatDate'
import './MyExitExamPage.css'

const formatTime = (value) => (value ? formatDateTime(value) : '—')

// What the decision means for the student's graduation plan, in plain words.
const MEANING = {
  pending: 'You will be notified as soon as the Coordinator decides.',
  approved: 'The course can be covered by an exit exam in your graduation plan.',
  rejected: 'The course must be placed in a Winter, Spring or Summer term of your graduation plan instead.',
}

const Icon = ({ children, size = 18 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)
const OUTCOME_ICON = {
  pending: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  approved: <path d="M20 6 9 17l-5-5" />,
  rejected: <path d="M18 6 6 18M6 6l12 12" />,
}

// The three steps every request goes through. A pending request has finished the first and is on the second.
function steps(request) {
  const decided = Boolean(request.response)
  return [
    { label: 'Requested', time: formatTime(request.createdAt), state: 'done' },
    { label: 'Under review', time: decided ? null : 'In progress', state: decided ? 'done' : 'current' },
    {
      label: decided ? exitExamStatus(request.status).label : 'Decision',
      time: decided ? formatTime(request.response.decidedAt) : null,
      state: decided ? `done is-${request.status}` : 'upcoming',
    },
  ]
}

// The newest request: the course, where the request is in its journey, what the outcome means, and who wrote what.
function RequestTracker({ request }) {
  const decided = Boolean(request.response)
  return (
    <section className={`exit-tracker is-${request.status}`} aria-label={`Exit-exam request for ${request.course?.code ?? 'a course'}`}>
      <header className="exit-tracker-head">
        <h2>
          {request.course?.code ?? '—'}
          <span> · {request.course?.name}</span>
        </h2>
        {request.course?.creditHours != null && <p>{request.course.creditHours} credit hours</p>}
      </header>

      <ol className="exit-tracker-steps" aria-label="Request progress">
        {steps(request).map((step) => (
          <li key={step.label} className={`exit-tracker-step ${step.state}`} aria-current={step.state === 'current' ? 'step' : undefined}>
            <span className="exit-tracker-dot" aria-hidden="true" />
            <span className="exit-tracker-step-label">{step.label}</span>
            {step.time && <span className="exit-tracker-step-time">{step.time}</span>}
          </li>
        ))}
      </ol>

      <p className="exit-tracker-outcome">
        <span className="exit-tracker-outcome-icon"><Icon>{OUTCOME_ICON[request.status]}</Icon></span>
        {MEANING[request.status]}
      </p>

      <dl className="exit-tracker-notes">
        <div>
          <dt>
            Advisor
            <span>{request.requestedBy?.fullName ?? '—'}</span>
          </dt>
          <dd>{request.reason}</dd>
        </div>
        <div>
          <dt>
            Coordinator
            <span>{decided ? request.response.decidedBy?.fullName ?? '—' : 'Not decided yet'}</span>
          </dt>
          <dd className={decided ? undefined : 'is-empty'}>
            {decided ? request.response.note : "The Coordinator's response will appear here."}
          </dd>
        </div>
      </dl>
    </section>
  )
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

  const [latest, ...earlier] = data.status === 'loaded' ? data.requests : []

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          My exit exam
        </h1>

        {data.status === 'loading' && <p>Loading your exit-exam requests...</p>}

        {data.status === 'error' && (
          <>
            <Alert tone="error">{data.message}</Alert>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </>
        )}

        {data.status === 'loaded' && !latest && <Alert tone="info">No exit exam has been requested for you.</Alert>}

        {latest && <RequestTracker request={latest} />}

        {earlier.length > 0 && (
          <section className="my-exit-exam-earlier" aria-labelledby="earlier-exit-exams">
            <h2 id="earlier-exit-exams">Earlier requests</h2>
            <div className="my-exit-exam-earlier-list">
              {earlier.map((request) => (
                <ExitExamRequestCard key={request.id} as="section" request={request} />
              ))}
            </div>
          </section>
        )}
      </Card>
    </main>
  )
}

export default MyExitExamPage
