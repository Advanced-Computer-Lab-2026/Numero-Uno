import { useEffect, useRef, useState } from 'react'
import { getMyPreferences, saveMyPreferences } from '../api/schedulingPreferenceApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']

const TYPES = [
  { value: 'day-off', label: 'Desired day off', kind: 'day' },
  { value: 'preferred-day', label: 'Preferred day', kind: 'day' },
  { value: 'avoided-day', label: 'Avoided day', kind: 'day' },
  { value: 'preferred-time', label: 'Preferred time range', kind: 'time' },
  { value: 'avoided-time', label: 'Avoided time range', kind: 'time' },
  { value: 'preferred-group', label: 'Preferred group', kind: 'group' },
]

const kindOf = (type) => TYPES.find((item) => item.value === type)?.kind

const MAX_ITEMS = 20
const MAX_NOTE = 500

let nextKey = 1
const blankItem = () => ({ key: nextKey++, type: 'day-off', day: 'Saturday', startTime: '08:15', endTime: '10:00', groupNumber: '' })

// Saved items -> editable rows (every field present so switching the type keeps sensible defaults).
const toRows = (items = []) => items.map((item) => ({ ...blankItem(), ...item, groupNumber: item.groupNumber ?? '' }))

// Editable rows -> what the API expects: only the fields the type uses, in priority order.
const toPayload = (rows) =>
  rows.map(({ type, day, startTime, endTime, groupNumber }) => {
    const kind = kindOf(type)
    if (kind === 'day') return { type, day }
    if (kind === 'time') return { type, startTime, endTime }
    return { type, groupNumber: Number(groupNumber) }
  })

const formatDateTime = (value) =>
  value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'

// Req 57: an Advising Student submits or updates ranked scheduling preferences before the advising deadline.
function SchedulingPreferencesPage({ token, onSessionExpired }) {
  // { status: 'loading' } | { status: 'loaded', term, updatedAt } | { status: 'error', message }
  const [state, setState] = useState({ status: 'loading' })
  const [rows, setRows] = useState([])
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const feedbackRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getMyPreferences(token)
      .then(({ term, preferences }) => {
        if (cancelled) return
        setState({ status: 'loaded', term, updatedAt: preferences?.updatedAt ?? null })
        setRows(toRows(preferences?.items))
        setNote(preferences?.note ?? '')
      })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired?.(err.message)
        else setState({ status: 'error', message: err.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired])

  useEffect(() => {
    if (feedback) feedbackRef.current?.focus()
  }, [feedback])

  const term = state.status === 'loaded' ? state.term : null
  const readOnly = !term || term.deadlinePassed

  const updateRow = (key, field, value) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)))

  const moveRow = (index, step) =>
    setRows((current) => {
      const next = [...current]
      ;[next[index], next[index + step]] = [next[index + step], next[index]]
      return next
    })

  const removeRow = (key) => setRows((current) => current.filter((row) => row.key !== key))

  const handleSubmit = async (event) => {
    event.preventDefault()
    setSaving(true)
    setFeedback(null)
    try {
      const { preferences } = await saveMyPreferences(token, { items: toPayload(rows), note })
      setRows(toRows(preferences.items))
      setNote(preferences.note)
      setState((current) => ({ ...current, updatedAt: preferences.updatedAt }))
      setFeedback({ tone: 'success', message: 'Your scheduling preferences were saved.' })
    } catch (err) {
      if (err.status === 401) onSessionExpired?.(err.message)
      else setFeedback({ tone: 'error', message: err.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="page page-top stacked-page">
      <Card wide className="card-records">
        <h1>Scheduling preferences</h1>
        <p className="subtitle">
          Tell your Advisor how you would like your schedule. Rank your preferences: the first one matters most.
          Preferences are not guaranteed and never override mandatory courses, prerequisites, published offerings,
          capacity, timetable clashes or credit-hour limits.
        </p>

        {state.status === 'loading' && <p>Loading your preferences…</p>}
        {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}

        {state.status === 'loaded' && !term && (
          <Alert tone="info">There is no academic term to submit preferences for yet.</Alert>
        )}

        {term && (
          <>
            <dl className="advising-details">
              <div>
                <dt>Academic term</dt>
                <dd>{term.label}</dd>
              </div>
              <div>
                <dt>Advising deadline</dt>
                <dd>{formatDateTime(term.advisingDeadline)}</dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd>{state.updatedAt ? formatDateTime(state.updatedAt) : 'Not submitted yet'}</dd>
              </div>
            </dl>

            {term.deadlinePassed && (
              <Alert tone="warning">
                The advising deadline has passed, so your preferences can no longer be changed.
              </Alert>
            )}

            {feedback && (
              <Alert tone={feedback.tone} ref={feedbackRef}>
                {feedback.message}
              </Alert>
            )}

            <form className="form" onSubmit={handleSubmit}>
              <fieldset className="fieldset" disabled={readOnly || saving}>
                <legend>Preferences in priority order</legend>

                {rows.length === 0 && <p className="field-hint">No preferences added yet.</p>}

                <ol className="preference-list">
                  {rows.map((row, index) => {
                    const kind = kindOf(row.type)
                    const id = `pref-${row.key}`
                    return (
                      <li key={row.key} className="preference-row">
                        <span className="preference-rank" aria-hidden="true">
                          {index + 1}
                        </span>

                        <div className="field">
                          <label htmlFor={`${id}-type`}>Type</label>
                          <select
                            id={`${id}-type`}
                            className="input"
                            value={row.type}
                            onChange={(event) => updateRow(row.key, 'type', event.target.value)}
                          >
                            {TYPES.map((type) => (
                              <option key={type.value} value={type.value}>
                                {type.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {kind === 'day' && (
                          <div className="field">
                            <label htmlFor={`${id}-day`}>Day</label>
                            <select
                              id={`${id}-day`}
                              className="input"
                              value={row.day}
                              onChange={(event) => updateRow(row.key, 'day', event.target.value)}
                            >
                              {DAYS.map((day) => (
                                <option key={day} value={day}>
                                  {day}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {kind === 'time' && (
                          <>
                            <div className="field">
                              <label htmlFor={`${id}-start`}>From</label>
                              <input
                                id={`${id}-start`}
                                type="time"
                                value={row.startTime}
                                onChange={(event) => updateRow(row.key, 'startTime', event.target.value)}
                              />
                            </div>
                            <div className="field">
                              <label htmlFor={`${id}-end`}>To</label>
                              <input
                                id={`${id}-end`}
                                type="time"
                                value={row.endTime}
                                onChange={(event) => updateRow(row.key, 'endTime', event.target.value)}
                              />
                            </div>
                          </>
                        )}

                        {kind === 'group' && (
                          <div className="field">
                            <label htmlFor={`${id}-group`}>Group number</label>
                            <input
                              id={`${id}-group`}
                              type="number"
                              min="1"
                              max="99"
                              value={row.groupNumber}
                              onChange={(event) => updateRow(row.key, 'groupNumber', event.target.value)}
                            />
                          </div>
                        )}

                        <div className="preference-actions">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => moveRow(index, -1)}
                            disabled={index === 0}
                            aria-label={`Move preference ${index + 1} up`}
                          >
                            ↑
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => moveRow(index, 1)}
                            disabled={index === rows.length - 1}
                            aria-label={`Move preference ${index + 1} down`}
                          >
                            ↓
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => removeRow(row.key)}
                            aria-label={`Remove preference ${index + 1}`}
                          >
                            Remove
                          </Button>
                        </div>
                      </li>
                    )
                  })}
                </ol>

                <div className="form-actions">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setRows((current) => [...current, blankItem()])}
                    disabled={rows.length >= MAX_ITEMS}
                  >
                    Add preference
                  </Button>
                </div>

                <div className="field">
                  <label htmlFor="preference-note">Note (optional)</label>
                  <textarea
                    id="preference-note"
                    className="input"
                    rows={3}
                    maxLength={MAX_NOTE}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                  <p className="field-hint">
                    {note.length}/{MAX_NOTE} characters
                  </p>
                </div>

                <div className="form-actions">
                  <Button type="submit" disabled={saving}>
                    {saving ? 'Saving…' : state.updatedAt ? 'Update preferences' : 'Submit preferences'}
                  </Button>
                </div>
              </fieldset>
            </form>
          </>
        )}
      </Card>
    </main>
  )
}

export default SchedulingPreferencesPage
