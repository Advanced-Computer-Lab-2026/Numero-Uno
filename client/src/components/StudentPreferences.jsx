import { useEffect, useState } from 'react'
import { getStudentPreferences } from '../api/schedulingPreferenceApi'
import Alert from './ui/Alert'
import { describePreference, labelOf } from '../utils/preferenceTypes'

const formatDateTime = (value) =>
  value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

// Req 58: an advising student's latest scheduling preferences, ranked, with their last update time. Shown to
// Advisors and Coordinators on the academic records page, and meant to sit beside the draft-schedule builder
// (Req 62) too. Preferences are wishes only: a schedule must still follow every academic and scheduling rule,
// and a student without preferences can still receive a schedule.
function StudentPreferences({ token, studentId, onSessionExpired }) {
  // { status: 'loading' } | { status: 'loaded', term, preferences } | { status: 'error', message }
  const [state, setState] = useState({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    getStudentPreferences(token, studentId)
      .then(({ term, preferences }) => {
        if (!cancelled) setState({ status: 'loaded', term, preferences })
      })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired?.(err.message)
        else setState({ status: 'error', message: err.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, studentId, onSessionExpired])

  if (state.status === 'loading') return <p>Loading scheduling preferences…</p>
  if (state.status === 'error') return <Alert tone="error">{state.message}</Alert>

  const { term, preferences } = state

  if (!preferences) {
    return (
      <p>
        No scheduling preferences submitted{term ? ` for ${term.label}` : ''}. A schedule can still be created
        without them.
      </p>
    )
  }

  return (
    <>
      <p className="field-hint">
        {term.label} · last updated {formatDateTime(preferences.updatedAt)}. Satisfy these when feasible without
        breaking any academic or scheduling rule.
      </p>

      {preferences.items.length > 0 ? (
        <div className="account-table-wrap">
          <table className="account-table">
            <thead>
              <tr>
                <th>Priority</th>
                <th>Preference</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {preferences.items.map((item) => (
                <tr key={item.priority}>
                  <td>{item.priority}</td>
                  <td>{labelOf(item.type)}</td>
                  <td>{describePreference(item)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No ranked preferences, only a note.</p>
      )}

      {preferences.note && (
        <p className="preference-note">
          <strong>Student note:</strong> {preferences.note}
        </p>
      )}
    </>
  )
}

export default StudentPreferences
