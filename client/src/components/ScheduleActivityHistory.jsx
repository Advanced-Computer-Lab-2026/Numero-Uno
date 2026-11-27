import { useEffect, useState } from 'react'
import { getScheduleActivity, getStudentScheduleActivity } from '../api/scheduleActivityApi'
import { activityAction, formatActivityDay, formatActivityTime } from '../utils/activityDisplay'
import { activityCsv, activityFileName, downloadCsv } from '../utils/activityExport'
import { roleLabel } from '../utils/roles'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'
import EmptyState from './ui/EmptyState'
import FormField from './ui/FormField'
import SelectField from './ui/SelectField'
import Skeleton from './ui/Skeleton'

const NO_FILTERS = { action: '', from: '', to: '', search: '' }

// The server refuses longer search text (Req 125), so the box does not accept it.
const MAX_SEARCH_LENGTH = 100

const ACTION_OPTIONS = [
  { value: 'processed', label: 'Processed' },
  { value: 'reopened', label: 'Reopened' },
]

// Req 123: the automatically recorded history of schedule processing and reopening actions, read-only.
// With a `studentId` it shows that advising student's entries (used inside a student's details);
// without one it shows every advising student's (the global history page).
//   loading -> skeleton
//   empty   -> an info Alert that says entries are recorded automatically
//   error   -> an error Alert + "Try again"; a 401 logs the user out
//
// Req 124: with `filterable`, a filter bar narrows the list by action type and date range. A change applies
// straight away; the dates are whole days in the viewer's own time zone, both ends included.
//
// Req 125: `filterable` also adds a search box for a student ID or a staff member's name or GUC email. It is
// applied with the Search button or Enter (not on every keystroke) and combines with the filters.
//
// Req 126: "Export CSV" saves the entries currently shown (after any search and filters, in the same order)
// as a file. It is offered wherever the table is, so one student's history can be exported too.
function ScheduleActivityHistory({ token, studentId, filterable = false, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [filters, setFilters] = useState(NO_FILTERS)
  // What is typed in the search box; it becomes filters.search when the search is submitted.
  const [searchText, setSearchText] = useState('')
  // The file name of the last export, to confirm it on screen; cleared when the list changes.
  const [exported, setExported] = useState(null)

  // YYYY-MM-DD strings sort the same way as the days they name.
  const rangeError =
    filters.from && filters.to && filters.from > filters.to ? 'The end date must not be before the start date.' : ''
  const filtersActive = Object.values(filters).some(Boolean)

  useEffect(() => {
    // An impossible range is explained next to the field instead of being sent.
    if (rangeError) return undefined
    let cancelled = false
    const load = studentId
      ? getStudentScheduleActivity(token, studentId, filters)
      : getScheduleActivity(token, filters)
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
  }, [token, studentId, filters, rangeError, attempt, onSessionExpired])

  const retry = () => {
    setExported(null)
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  const changeFilters = (next) => {
    setExported(null)
    setState({ status: 'loading' })
    setFilters(next)
  }
  const setFilter = (name) => (event) => changeFilters({ ...filters, [name]: event.target.value })

  const applySearch = (text) => {
    const search = text.trim()
    if (search !== filters.search) changeFilters({ ...filters, search })
  }
  const submitSearch = (event) => {
    event.preventDefault()
    applySearch(searchText)
  }
  const typeSearch = (event) => {
    setSearchText(event.target.value)
    // Emptying the box (or its built-in clear button) ends the search without another click.
    if (event.target.value === '') applySearch('')
  }
  const exportShown = () => {
    // For one student's history every entry is that student's, so the file is named after their ID.
    const fileName = activityFileName({ studentId: studentId ? state.entries[0].student.studentId : undefined })
    downloadCsv(fileName, activityCsv(state.entries))
    setExported({ fileName, count: state.entries.length })
  }

  const clearAll = () => {
    setSearchText('')
    changeFilters(NO_FILTERS)
  }

  return (
    <>
      {filterable && (
        <form className="activity-search" role="search" onSubmit={submitSearch}>
          <FormField
            id="activity-search"
            label="Search"
            type="search"
            hint="Student ID or name (e.g. 58-1001), or a staff member's name or GUC email."
            maxLength={MAX_SEARCH_LENGTH}
            value={searchText}
            onChange={typeSearch}
          />
          <Button type="submit" variant="secondary" className="activity-search-button">
            Search
          </Button>
        </form>
      )}

      {filterable && (
        <div className="activity-filters" role="group" aria-label="Filter the history">
          <SelectField
            id="activity-action"
            label="Action type"
            value={filters.action}
            onChange={setFilter('action')}
            options={ACTION_OPTIONS}
            placeholder="All actions"
          />
          <FormField
            id="activity-from"
            label="From date"
            type="date"
            value={filters.from}
            max={filters.to || undefined}
            onChange={setFilter('from')}
          />
          <FormField
            id="activity-to"
            label="To date"
            type="date"
            value={filters.to}
            min={filters.from || undefined}
            onChange={setFilter('to')}
            error={rangeError}
          />
          {filtersActive && (
            <Button variant="secondary" className="activity-clear" onClick={clearAll}>
              Clear search and filters
            </Button>
          )}
        </div>
      )}

      {rangeError ? (
        <Alert tone="warning">Choose an end date on or after the start date to see the history.</Alert>
      ) : (
        <>
          {state.status === 'loading' && (
            <div role="status">
              <span className="visually-hidden">Loading schedule activity...</span>
              <div aria-hidden="true">
                <Skeleton height={160} />
              </div>
            </div>
          )}

          {state.status === 'error' && (
            <>
              <Alert tone="error">{state.message}</Alert>
              <Button variant="secondary" onClick={retry}>
                Try again
              </Button>
            </>
          )}

          {state.status === 'loaded' && state.entries.length === 0 && (
            <EmptyState icon={filtersActive ? 'search' : 'inbox'} title={filtersActive ? 'No matching activity' : 'No activity yet'}
              action={filtersActive ? <Button variant="secondary" size="sm" onClick={clearAll}>Clear filters</Button> : null}>
              {filtersActive
                ? filters.search
                  ? `No entries match "${filters.search}"${filters.action || filters.from || filters.to ? ' with these filters' : ''}. Search looks in the student ID and the staff member's name and GUC email.`
                  : 'No entries match these filters. Change or clear the filters to see more.'
                : studentId
                  ? "No schedule activity has been recorded for this student yet. An entry is added automatically each time the student's schedule is processed or reopened."
                  : 'No schedule activity has been recorded yet. An entry is added automatically each time an advising schedule is processed or reopened.'}
            </EmptyState>
          )}

          {state.status === 'loaded' && state.entries.length > 0 && (
            <>
              <div className="activity-toolbar">
                <p className="activity-count" role="status">
                  {state.total > state.entries.length
                    ? `Showing the newest ${state.entries.length} of ${state.total} ${filtersActive ? 'matching ' : ''}entries.`
                    : `${state.total} ${filtersActive ? 'matching ' : ''}${state.total === 1 ? 'entry' : 'entries'}, newest first.`}
                </p>
                <Button variant="secondary" size="sm" onClick={exportShown}>
                  Export CSV
                </Button>
              </div>
              {exported && (
                <p className="activity-exported" role="status">
                  Exported {exported.count} {exported.count === 1 ? 'entry' : 'entries'} to {exported.fileName}.
                </p>
              )}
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
          )}
        </>
      )}
    </>
  )
}

export default ScheduleActivityHistory
