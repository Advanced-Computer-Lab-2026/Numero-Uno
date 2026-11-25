import { useEffect, useMemo, useRef, useState } from 'react'
import { getPendingWork } from '../api/pendingWorkApi'
import {
  GROUP_BY,
  formatDay,
  groupRequests,
  groupStudents,
  matchesSearch,
  matchesWaitingOn,
  statusTone,
  summarize,
} from '../utils/pendingWorkDisplay'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import EmptyState from '../components/ui/EmptyState'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import Skeleton from '../components/ui/Skeleton'
import './PendingWorkPage.css'

const WAITING_ON_OPTIONS = [
  { value: 'blocked', label: 'Anyone (blocked students only)' },
  { value: 'Coordinator', label: 'Coordinator' },
  { value: 'Advisor', label: 'Advisor' },
  { value: 'Advisor or Coordinator', label: 'Advisor or Coordinator' },
  { value: 'Student', label: 'Student' },
  { value: 'Another student', label: 'Another student (swap)' },
  { value: 'Administrator', label: 'Administrator' },
]

// Req 122: the Coordinator's pending-work dashboard. Every student's workflow status, the step blocking them and
// the requests awaiting action, grouped by student type, request type or Advisor. It is read-only on purpose:
// the statuses are worked out by the server from completed actions, so nobody can overwrite them here.
//   loading -> skeleton;  error -> Alert + Try again (401 logs out);  empty -> an Alert that explains why
function PendingWorkPage({ token, onSessionExpired }) {
  const headingRef = useRef(null)
  const [termId, setTermId] = useState('')
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [groupBy, setGroupBy] = useState('studentType')
  const [waitingOn, setWaitingOn] = useState('')
  const [search, setSearch] = useState('')

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    getPendingWork(token, termId)
      .then((data) => {
        if (!cancelled) setState({ status: 'loaded', data })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, termId, attempt, onSessionExpired])

  const reload = () => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }
  const changeTerm = (event) => {
    setState({ status: 'loading' })
    setTermId(event.target.value)
  }

  const students = useMemo(() => (state.status === 'loaded' ? state.data.students : []), [state])
  const shown = useMemo(
    () => students.filter((s) => matchesSearch(s, search) && matchesWaitingOn(s, waitingOn)),
    [students, search, waitingOn],
  )
  const totals = useMemo(() => summarize(students), [students])
  const filtersActive = Boolean(search.trim() || waitingOn)
  const clearFilters = () => {
    setSearch('')
    setWaitingOn('')
  }

  return (
    <main className="page page-top">
      <Card wide className="card-pending-work">
        <div className="pw-header">
          <div>
            <h1 ref={headingRef} tabIndex={-1}>
              Pending work
            </h1>
            <p className="subtitle">
              Where every student is in their scheduling workflow, what is holding them up and which requests are
              waiting for someone. Statuses come from the actions already taken, so they can't be edited here.
            </p>
          </div>
          {state.status === 'loaded' && (
            <Button variant="secondary" size="sm" onClick={reload}>
              Refresh
            </Button>
          )}
        </div>

        <div className="pw-controls" role="group" aria-label="Choose what to show">
          <SelectField
            id="pw-term"
            label="Academic term"
            value={termId || (state.status === 'loaded' ? state.data.term?.id ?? '' : '')}
            onChange={changeTerm}
            options={state.status === 'loaded' ? state.data.terms.map((t) => ({ value: t.id, label: t.label })) : []}
            disabled={state.status !== 'loaded' || state.data.terms.length === 0}
          />
          <SelectField
            id="pw-group-by"
            label="Group by"
            value={groupBy}
            onChange={(event) => setGroupBy(event.target.value)}
            options={GROUP_BY}
          />
          <SelectField
            id="pw-waiting-on"
            label="Waiting on"
            value={waitingOn}
            onChange={(event) => setWaitingOn(event.target.value)}
            options={WAITING_ON_OPTIONS}
            placeholder="Everyone"
          />
          <FormField
            id="pw-search"
            label="Search"
            type="search"
            placeholder="Student ID or name"
            maxLength={100}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {filtersActive && (
            <Button variant="secondary" className="pw-clear" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>

        {state.status === 'loading' && (
          <div role="status">
            <span className="visually-hidden">Loading pending work...</span>
            <div aria-hidden="true" className="pw-skeleton">
              <Skeleton height={72} />
              <Skeleton height={220} />
            </div>
          </div>
        )}

        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button variant="secondary" onClick={reload}>
              Try again
            </Button>
          </>
        )}

        {state.status === 'loaded' && !state.data.term && (
          <Alert tone="info">
            No academic term exists yet, so there is no workflow to show. An Administrator can create one on the
            Academic terms page.
          </Alert>
        )}

        {state.status === 'loaded' && state.data.term && (
          <>
            <dl className="pw-summary" aria-label={`Summary for ${state.data.term.label}`}>
              <div className="pw-stat">
                <dt>Students</dt>
                <dd>{totals.students}</dd>
              </div>
              <div className="pw-stat">
                <dt>Blocked students</dt>
                <dd>{totals.blocked}</dd>
              </div>
              <div className="pw-stat">
                <dt>Requests awaiting action</dt>
                <dd>{totals.requests}</dd>
              </div>
              <div className="pw-stat pw-stat-accent">
                <dt>Waiting on the Coordinator</dt>
                <dd>{totals.onCoordinator}</dd>
              </div>
            </dl>

            <StatusChart students={students} />

            <p className="pw-count" role="status">
              {filtersActive
                ? `${shown.length} of ${students.length} students match.`
                : `${students.length} ${students.length === 1 ? 'student' : 'students'} in ${state.data.term.label}.`}
            </p>

            {shown.length === 0 ? (
              students.length === 0 ? (
                <EmptyState title="No students yet">There are no active students yet.</EmptyState>
              ) : (
                <EmptyState icon="search" title="No matching students"
                  action={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>}>
                  No students match. Change or clear the filters to see more.
                </EmptyState>
              )
            ) : groupBy === 'requestType' ? (
              <RequestGroups students={shown} />
            ) : (
              <StudentGroups students={shown} groupBy={groupBy} />
            )}
          </>
        )}
      </Card>
    </main>
  )
}

// Where every student stands, at a glance: one bar split by workflow status, coloured by what the status means
// (green done, amber waiting, red a problem, blue in progress, grey not started), with the counts in a legend.
const TONE_ORDER = ['success', 'accent', 'warning', 'error', 'neutral']
function StatusChart({ students }) {
  if (students.length === 0) return null
  const counts = new Map()
  for (const student of students) counts.set(student.workflowStatus, (counts.get(student.workflowStatus) ?? 0) + 1)
  const rows = [...counts.entries()]
    .map(([status, count]) => ({ status, count, tone: statusTone(status) }))
    .sort((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone) || b.count - a.count)
  return (
    <figure className="pw-chart">
      <figcaption>Workflow status of all {students.length} students</figcaption>
      <div className="pw-chart-bar" role="img"
        aria-label={rows.map((row) => `${row.status}: ${row.count}`).join(', ')}>
        {rows.map((row) => (
          <span key={row.status} className={`pw-chart-seg tone-${row.tone}`}
            style={{ flexGrow: row.count }} title={`${row.status}: ${row.count}`} />
        ))}
      </div>
      <ul className="pw-chart-legend" aria-hidden="true">
        {rows.map((row) => (
          <li key={row.status}>
            <span className={`pw-chart-dot tone-${row.tone}`} />
            {row.status} <strong>{row.count}</strong>
          </li>
        ))}
      </ul>
    </figure>
  )
}

function WaitingOn({ who }) {
  return who ? <span className="pw-waiting">Waiting on: {who}</span> : null
}

function StudentGroups({ students, groupBy }) {
  return groupStudents(students, groupBy).map((group) => {
    const blocked = group.students.filter((s) => s.waitingOn).length
    return (
      <section key={group.key} className="pw-group" aria-labelledby={`pw-group-${group.key}`}>
        <h2 id={`pw-group-${group.key}`} className="pw-group-title">
          {group.label}
          <span className="pw-group-meta">
            {group.students.length} {group.students.length === 1 ? 'student' : 'students'}, {blocked} blocked
          </span>
        </h2>
        <div className="account-table-wrap">
          <table className="account-table pw-table stack-on-mobile">
            <thead>
              <tr>
                <th scope="col">Student</th>
                {groupBy !== 'studentType' && <th scope="col">Type</th>}
                {groupBy !== 'advisor' && <th scope="col">Advisor</th>}
                <th scope="col">Workflow status</th>
                <th scope="col">Blocking step</th>
                <th scope="col">Requests awaiting action</th>
              </tr>
            </thead>
            <tbody>
              {group.students.map((student) => (
                <tr key={student.id}>
                  <td data-label="Student">
                    {student.studentId ?? '—'}
                    <span className="details-meta">{student.fullName}</span>
                  </td>
                  {groupBy !== 'studentType' && <td data-label="Type">{student.studentType}</td>}
                  {groupBy !== 'advisor' && (
                    <td data-label="Advisor">
                      {student.advisor ? (
                        <>
                          {student.advisor.fullName}
                          <span className="details-meta">{student.advisor.email}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  )}
                  <td data-label="Workflow status">
                    <Badge tone={statusTone(student.workflowStatus)}>{student.workflowStatus}</Badge>
                    {student.group && <span className="details-meta">Group {student.group}</span>}
                  </td>
                  <td data-label="Blocking step" className="pw-blocking">
                    {student.blockingStep ? (
                      <>
                        {student.blockingStep}
                        <WaitingOn who={student.waitingOn} />
                      </>
                    ) : (
                      <span className="pw-none">Nothing blocking</span>
                    )}
                  </td>
                  <td data-label="Requests awaiting action">
                    {student.requests.length === 0 ? (
                      <span className="pw-none">None</span>
                    ) : (
                      <ul className="pw-request-list">
                        {student.requests.map((item) => (
                          <li key={`${item.type}-${item.id}`}>
                            <strong>{item.type}</strong>
                            <span className="details-meta">Waiting on: {item.waitingOn}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )
  })
}

function RequestGroups({ students }) {
  const groups = groupRequests(students)
  if (groups.length === 0) {
    return (
      <Alert tone="success">
        No requests are awaiting action for these students. Switch &quot;Group by&quot; to Student type or Advisor to
        see every student&apos;s status.
      </Alert>
    )
  }
  return groups.map((group) => (
    <section key={group.key} className="pw-group" aria-labelledby={`pw-req-${group.key}`}>
      <h2 id={`pw-req-${group.key}`} className="pw-group-title">
        {group.label}
        <span className="pw-group-meta">
          {group.requests.length} awaiting action, oldest first
        </span>
      </h2>
      <div className="account-table-wrap">
        <table className="account-table pw-table stack-on-mobile">
          <thead>
            <tr>
              <th scope="col">Student</th>
              <th scope="col">Advisor</th>
              <th scope="col">Status</th>
              <th scope="col">Waiting on</th>
              <th scope="col">Since</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {group.requests.map((item) => (
              <tr key={`${item.type}-${item.id}`}>
                <td data-label="Student">
                  {item.student.studentId ?? '—'}
                  <span className="details-meta">
                    {item.student.fullName} · {item.student.studentType}
                  </span>
                </td>
                <td data-label="Advisor">{item.student.advisor?.fullName ?? '—'}</td>
                <td data-label="Status">
                  <Badge tone="warning">{item.status}</Badge>
                </td>
                <td data-label="Waiting on">{item.waitingOn}</td>
                <td data-label="Since" className="pw-nowrap">
                  {formatDay(item.submittedAt)}
                </td>
                <td data-label="Details" className="pw-blocking">
                  {item.summary}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  ))
}

export default PendingWorkPage
