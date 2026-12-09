import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getPolicySandbox } from '../api/policySandboxApi'
import { termText } from '../utils/timeMachine'
import { CHANGE_RANGE, MAX_CREDIT_HOURS, ON_TIME_SEMESTER, applyChange, prepare } from '../utils/policySandbox'
import { openInTimeMachine } from '../utils/timeMachineHandoff'
import { hasSeenTour } from '../utils/guidedTour'
import GuidedTour from '../components/GuidedTour'
import TourIcon from '../components/TourIcon'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import './GraduationTimeMachinePage.css'
import './PolicySandboxPage.css'

const TOUR_ID = 'policy-sandbox'

const TOUR = [
  {
    target: '.ps-control',
    title: 'Move the rule',
    body: 'Raise or lower the credit-hour allowance per term for every advising student. It never goes above 34, probation still takes 25% off, and approved limits stay.',
  },
  {
    target: '.ps-results',
    title: 'Today and with the change',
    body: `How many students finish by their ${ON_TIME_SEMESTER}th semester under today’s rule, and how many would with the change. At 0 the two are the same.`,
  },
  {
    target: '.ps-movers',
    title: 'Who changes group',
    body: 'The students the change moves into on time, or out of it, with both dates. Open one in the Time Machine to check it.',
    placement: 'above',
  },
  {
    target: '.ps-limits',
    title: 'What this leaves out',
    body: 'Students that cannot be counted are listed here. The estimate ignores seat capacity, and nothing you try is saved or changes a rule.',
    placement: 'above',
  },
]

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const signed = (value) => (value > 0 ? `+${value}` : String(value))

function MoverList({ title, rows, tone, empty }) {
  return (
    <section className={`ps-group is-${tone}`} aria-labelledby={`ps-${tone}`}>
      <h3 id={`ps-${tone}`}>
        {title} <small>{rows.length}</small>
      </h3>
      {rows.length === 0 ? (
        <p className="tm-note">{empty}</p>
      ) : (
        <ul>
          {rows.map(({ student, limit, newLimit, today, changed, deadline }) => (
            <li key={student.id}>
              <div className="ps-who">
                <strong>{student.fullName}</strong>
                <span>
                  {[student.studentId, student.major, `Semester ${student.currentSemester}`].filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="ps-change">
                <span>
                  Limit {limit} → <strong>{newLimit}</strong> h
                </span>
                <span>
                  {today.finish ? termText(today.finish) : 'Cannot be estimated'} →{' '}
                  <strong>{changed.finish ? termText(changed.finish) : 'Cannot be estimated'}</strong>
                </span>
                <span className="ps-deadline">On time by {termText(deadline)}</span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Open ${student.fullName} in the Time Machine`}
                onClick={() => openInTimeMachine(student.id)}
              >
                Open in Time Machine
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Sandbox({ data }) {
  const [change, setChange] = useState(0)
  // Today's estimate for every student, worked out once; the change only re-runs students whose limit moves.
  const prepared = useMemo(() => prepare(data), [data])
  const result = useMemo(() => applyChange(prepared, data, change), [prepared, data, change])
  const total = prepared.counted.length
  const difference = result.onTimeChanged - result.onTimeToday
  const setClamped = (value) => setChange(Math.max(-CHANGE_RANGE, Math.min(CHANGE_RANGE, value)))

  return (
    <>
      <section className="ps-control" aria-labelledby="ps-control-title">
        <div className="ps-control-head">
          <h2 id="ps-control-title">Credit-hour allowance per term</h2>
          <output className="ps-value" htmlFor="ps-slider" aria-live="polite">
            {change === 0 ? 'No change' : `${signed(change)} hours`}
          </output>
        </div>
        <div className="ps-slider-row">
          <Button variant="secondary" size="sm" aria-label="Lower by 1 hour" onClick={() => setClamped(change - 1)} disabled={change <= -CHANGE_RANGE}>
            −
          </Button>
          <input
            id="ps-slider"
            type="range"
            min={-CHANGE_RANGE}
            max={CHANGE_RANGE}
            step="1"
            value={change}
            onChange={(event) => setChange(Number(event.target.value))}
            aria-label="Change to the credit-hour allowance, in hours per term"
            aria-valuetext={change === 0 ? 'No change' : `${signed(change)} hours`}
          />
          <Button variant="secondary" size="sm" aria-label="Raise by 1 hour" onClick={() => setClamped(change + 1)} disabled={change >= CHANGE_RANGE}>
            +
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setChange(0)} disabled={change === 0}>
            Reset
          </Button>
        </div>
        <p className="tm-note">
          Today: 34 hours in semesters 3–4, 30 in 5–6, 28 in 7 and 24 from 8. The change moves each of these, never above{' '}
          {MAX_CREDIT_HOURS}. Probation still takes 25% off, and a separately approved limit stays.
        </p>
      </section>

      <section className="ps-results" aria-labelledby="ps-results-title" aria-live="polite">
        <h2 id="ps-results-title" className="visually-hidden">
          Students on time
        </h2>
        <div className="ps-stat">
          <p className="tm-eyebrow">On time today</p>
          <p className="ps-number">
            <strong>{result.onTimeToday}</strong> of {total}
          </p>
        </div>
        <div className={`ps-stat is-changed${difference > 0 ? ' is-up' : difference < 0 ? ' is-down' : ''}`}>
          <p className="tm-eyebrow">On time with the change</p>
          <p className="ps-number">
            <strong>{result.onTimeChanged}</strong> of {total}
            <span className="ps-diff">
              {difference === 0 ? 'No difference' : `${signed(difference)} ${difference === 1 || difference === -1 ? 'student' : 'students'}`}
            </span>
          </p>
        </div>
        <p className="tm-note ps-results-note">
          On time means finishing by the {ON_TIME_SEMESTER}th semester.{' '}
          {change !== 0 && result.unchangedLimit > 0 && `${plural(result.unchangedLimit, 'student')} keep${result.unchangedLimit === 1 ? 's' : ''} the same limit (already at ${MAX_CREDIT_HOURS}, or an approved limit).`}
        </p>
      </section>

      <section className="ps-movers" aria-labelledby="ps-movers-title">
        <h2 id="ps-movers-title">Who changes group</h2>
        <div className="ps-groups">
          <MoverList
            title="Now on time"
            tone="up"
            rows={result.becomeOnTime}
            empty={change > 0 ? 'Nobody finishes in time only because of this change.' : 'Raise the allowance to see who it helps.'}
          />
          <MoverList
            title="Now late"
            tone="down"
            rows={result.becomeLate}
            empty={change < 0 ? 'Nobody is made late by this change.' : 'Lower the allowance to see who it would hold back.'}
          />
        </div>
      </section>

      <section className="ps-limits" aria-labelledby="ps-limits-title">
        <h2 id="ps-limits-title">What this leaves out</h2>
        <ul className="ps-notes">
          <li>The estimate ignores seat capacity: it assumes every course has room.</li>
          <li>Nothing here is saved, and no rule or record changes.</li>
        </ul>
        {prepared.notCounted.length > 0 && (
          <details className="ps-not-counted">
            <summary>{plural(prepared.notCounted.length, 'student')} cannot be counted</summary>
            <ul>
              {prepared.notCounted.map(({ student, reason }) => (
                <li key={student.id}>
                  <strong>{student.fullName}</strong>
                  {student.studentId ? ` (${student.studentId})` : ''}: {reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  )
}

function PolicySandboxPage({ user, token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [touring, setTouring] = useState(false)
  const launchRef = useRef(null)
  const closeTour = useCallback(() => {
    setTouring(false)
    launchRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    let cancelled = false
    getPolicySandbox(token)
      .then((data) => {
        if (cancelled) return
        setState({ status: 'loaded', data })
        if (!hasSeenTour(TOUR_ID, user?.id)) setTouring(true)
      })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired?.(err.message)
        else setState({ status: 'error', message: err.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired, user?.id])

  return (
    <main className="page page-top stacked-page tm-page ps-page">
      <Card wide>
        <div className="tm-header">
          <h1>Policy Sandbox</h1>
          <button ref={launchRef} type="button" className="tour-launch" onClick={() => setTouring(true)}>
            <TourIcon />
            Take the tour
          </button>
        </div>
        <p className="tm-intro">
          Try a different credit-hour allowance on every advising student and see how many would graduate on time.
          Nothing you try here is saved or changes a rule.
        </p>
      </Card>

      {state.status === 'loading' && (
        <Card wide>
          <p role="status" className="tm-note">Working out every student’s estimate…</p>
        </Card>
      )}
      {state.status === 'error' && (
        <Card wide>
          <Alert tone="error">{state.message}</Alert>
        </Card>
      )}
      {state.status === 'loaded' && (
        <Card wide className="tm-card">
          {state.data.students.length === 0 ? (
            <Alert tone="info">There are no advising students yet.</Alert>
          ) : (
            <Sandbox data={state.data} />
          )}
        </Card>
      )}
      <GuidedTour
        tourId={TOUR_ID}
        userId={user?.id}
        steps={state.status === 'loaded' ? TOUR : []}
        open={touring}
        onClose={closeTour}
      />
    </main>
  )
}

export default PolicySandboxPage
