import { useEffect, useState } from 'react'
import { getScheduleActivity, getStudentScheduleActivity } from '../api/scheduleActivityApi'
import { activityAction, formatActivityDay, formatActivityTime } from '../utils/activityDisplay'
import { roleLabel } from '../utils/roles'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'
import Skeleton from './ui/Skeleton'

// Req 123: the automatically recorded history of schedule processing and reopening actions, read-only.
// With a `studentId` it shows that advising student's entries (used inside a student's details);
// without one it shows every advising student's (the global history page).
//   loading -> skeleton
//   empty   -> an info Alert that says entries are recorded automatically
//   error   -> an error Alert + "Try again"; a 401 logs the user out
function ScheduleActivityHistory({ token, studentId, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    const load = studentId ? getStudentScheduleActivity(token, studentId) : getScheduleActivity(token)
    load
      .then(({ entries, total }) => {
        if (!cancelled) setState({ status: 'loaded', entries, total })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, studentId, attempt, onSessionExpired])

  const retry = () => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  if (state.status === 'loading') {
    return (
      <div role="status">
        <span className="visually-hidden">Loading schedule activity...</span>
        <div aria-hidden="true">
          <Skeleton height={160} />
        </div>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <>
        <Alert tone="error">{state.message}</Alert>
        <Button variant="secondary" onClick={retry}>
          Try again
        </Button>
      </>
    )
  }

  if (state.entries.length === 0) {
    return (
      <Alert tone="info">
        {studentId
          ? "No schedule activity has been recorded for this student yet. An entry is added automatically each time the student's schedule is processed or reopened."
          : 'No schedule activity has been recorded yet. An entry is added automatically each time an advising schedule is processed or reopened.'}
      </Alert>
    )
  }

  return (
    <>
      <p className="activity-count">
        {state.total > state.entries.length
          ? `Showing the newest ${state.entries.length} of ${state.total} entries.`
          : `${state.total} ${state.total === 1 ? 'entry' : 'entries'}, newest first.`}
      </p>
      <div className="account-table-wrap">
        <table className="account-table activity-table">
          <thead>
            <tr>
              <th scope="col">Date and time</th>
              <th scope="col">Student ID</th>
              <th scope="col">Action</th>
              <th scope="col">Schedule version</th>
              <th scope="col">Staff member</th>
              <th scope="col">Role</th>
              <th scope="col">Reopening reason</th>
            </tr>
          </thead>
          <tbody>
            {state.entries.map((entry) => {
              const action = activityAction(entry.action)
              return (
                <tr key={entry.id}>
                  <td className="activity-nowrap">
                    <time dateTime={entry.createdAt}>
                      {formatActivityDay(entry.createdAt)}
                      <span className="details-meta">{formatActivityTime(entry.createdAt)}</span>
                    </time>
                  </td>
                  <td className="activity-nowrap">
                    {entry.student.studentId || '—'}
                    <span className="details-meta">{entry.student.fullName}</span>
                  </td>
                  <td>
                    <Badge tone={action.tone}>{action.label}</Badge>
                  </td>
                  <td>Version {entry.scheduleVersion}</td>
                  <td>
                    {entry.staff.fullName}
                    <span className="details-meta">{entry.staff.email}</span>
                  </td>
                  <td className="activity-nowrap">{roleLabel(entry.staff.role)}</td>
                  <td className="activity-reason">{entry.reason || '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

export default ScheduleActivityHistory
