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
import { SearchField } from '../components/SearchControls'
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
          </div>
          {state.status === 'loaded' && (
            <Button variant="secondary" size="sm" onClick={reload}>
              Refresh
            </Button>
          )}
        </div>

        <div className="pw-controls" role="group" aria-label="Choose what to show">
          <SearchField
            id="pw-search"
            label="Search"
            placeholder="Student ID or name"
            maxLength={100}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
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
          {filtersActive && (
            <Button variant="link" className="pw-clear" onClick={clearFilters}>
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
              <Stat tone="neutral" icon={ICONS.students} label="Students" value={totals.students} caption="Active this term" />
              <Stat tone="warning" icon={ICONS.blocked} label="Blocked students" value={totals.blocked}
                caption={totals.students ? `${Math.round((totals.blocked / totals.students) * 100)}% of all students` : 'None'} />
              <Stat tone="accent" icon={ICONS.requests} label="Requests awaiting action" value={totals.requests} caption="Across every request type" />
              <Stat tone="hero" icon={ICONS.coordinator} label="Waiting on the Coordinator" value={totals.onCoordinator} caption="Requests for you to decide" />
            </dl>

            {students.length > 0 && (
              <div className="pw-insights">
                <BarList title="Workflow status" rows={countBy(students.map((s) => s.workflowStatus))} tone={statusTone} />
                <BarList title="Waiting on" rows={countBy(students.map((s) => s.waitingOn ?? 'Nobody (on track)'))}
                  tone={(who) => (who.startsWith('Nobody') ? 'success' : who === 'Coordinator' ? 'hero' : 'warning')} />
                <BarList title="Requests by type" rows={countBy(students.flatMap((s) => s.requests.map((r) => r.type)))}
                  tone={() => 'accent'} empty="No requests awaiting action." />
              </div>
            )}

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

const Icon = ({ children }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)
const ICONS = {
  students: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c-.5-2.6-2-4.3-4-5" /></>,
  blocked: <><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></>,
  requests: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h4" /></>,
  coordinator: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
}

// One headline number, in the same card style as the Academic history summary.
function Stat({ tone, icon, label, value, caption }) {
  return (
    <div className={`pw-stat tone-${tone}`}>
      <dt>
        <span className="pw-stat-icon"><Icon>{icon}</Icon></span>
        {label}
      </dt>
      <dd>
        <span className="pw-stat-value">{value}</span>
        <span className="pw-stat-caption">{caption}</span>
      </dd>
    </div>
  )
}

// [value, value, ...] -> [{ label, count }] with the biggest first.
function countBy(values) {
  const counts = new Map()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

// A ranked list of horizontal bars: label, bar scaled to the largest count, count. Read-only.
function BarList({ title, rows, tone, empty = 'Nothing to show.' }) {
  const max = Math.max(1, ...rows.map((row) => row.count))
  return (
    <figure className="pw-panel">
      <figcaption>{title}</figcaption>
      {rows.length === 0 ? (
        <p className="pw-none">{empty}</p>
      ) : (
        <ul className="pw-bars" aria-label={rows.map((row) => `${row.label}: ${row.count}`).join(', ')}>
          {rows.map((row) => (
            <li key={row.label} className={`tone-${tone(row.label)}`} aria-hidden="true">
              <span className="pw-bar-label">{row.label}</span>
              <span className="pw-bar-count">{row.count}</span>
              <span className="pw-bar-track"><span className="pw-bar-fill" style={{ width: `${(row.count / max) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  )
}

// A group name as a safe element id ("Advising Student" -> "advising-student"), so aria-labelledby finds it.
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Student groups (Advising / Normal Student, or one per Advisor) show this many students first; requests groups
// show more, since there are fewer of them. "Show more" reveals the rest, "Show fewer" folds them back.
const STUDENTS_SHOWN = 3
const REQUESTS_SHOWN = 10

function WaitingOn({ who }) {
  return who ? <span className="pw-waiting">Waiting on {who}</span> : null
}

// A titled group with its table. Long groups show the first `shown` rows and a "Show more" button.
function Group({ id, title, meta, rows, shown, children }) {
  const [all, setAll] = useState(false)
  const visible = all ? rows : rows.slice(0, shown)
  return (
    <section className="pw-group" aria-labelledby={id}>
      <h2 id={id} className="pw-group-title">
        {title}
        <span className="pw-group-meta">{meta}</span>
      </h2>
      {children(visible)}
      {rows.length > shown && (
        <div className="pw-show-more">
          <Button variant="secondary" size="sm" onClick={() => setAll((value) => !value)}>
            {all ? 'Show fewer' : `Show more (${rows.length - shown} more)`}
          </Button>
        </div>
      )}
    </section>
  )
}

function StudentGroups({ students, groupBy }) {
  return groupStudents(students, groupBy).map((group) => {
    const blocked = group.students.filter((s) => s.waitingOn).length
    return (
      <Group key={group.key} id={`pw-group-${slug(group.key)}`} title={group.label} rows={group.students} shown={STUDENTS_SHOWN}
        meta={`${group.students.length} ${group.students.length === 1 ? 'student' : 'students'}, ${blocked} blocked`}>
        {(rows) => (
          <div className="account-table-wrap pw-table-wrap">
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
                {rows.map((student) => (
                  <tr key={student.id}>
                    <td data-label="Student">
                      <span className="pw-student">{student.fullName}</span>
                      <span className="pw-student-id">{student.studentId ?? '—'}</span>
                    </td>
                    {groupBy !== 'studentType' && <td data-label="Type">{student.studentType}</td>}
                    {groupBy !== 'advisor' && (
                      <td data-label="Advisor" title={student.advisor?.email}>
                        {student.advisor ? student.advisor.fullName : <span className="pw-none">—</span>}
                      </td>
                    )}
                    <td data-label="Workflow status">
                      <Badge tone={statusTone(student.workflowStatus)}>{student.workflowStatus}</Badge>
                      {student.group && <span className="pw-student-id">Group {student.group}</span>}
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
                            <li key={`${item.type}-${item.id}`} title={`Waiting on ${item.waitingOn}`}>
                              {item.type}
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
        )}
      </Group>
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
    <Group key={group.key} id={`pw-req-${slug(group.key)}`} title={group.label} rows={group.requests} shown={REQUESTS_SHOWN}
      meta={`${group.requests.length} awaiting action, oldest first`}>
      {(rows) => (
        <div className="account-table-wrap pw-table-wrap">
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
              {rows.map((item) => (
                <tr key={`${item.type}-${item.id}`}>
                  <td data-label="Student">
                    <span className="pw-student">{item.student.fullName}</span>
                    <span className="pw-student-id">
                      {item.student.studentId ?? '—'} · {item.student.studentType}
                    </span>
                  </td>
                  <td data-label="Advisor">{item.student.advisor?.fullName ?? '—'}</td>
                  <td data-label="Status">
                    <Badge tone="warning">{item.status}</Badge>
                  </td>
                  <td data-label="Waiting on">
                    <span className="pw-waiting is-inline">{item.waitingOn}</span>
                  </td>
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
      )}
    </Group>
  ))
}

export default PendingWorkPage
