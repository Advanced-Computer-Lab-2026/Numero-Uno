import { useEffect, useRef, useState } from 'react'
import { listSlotChangeRequests } from '../api/slotChangeRequestApi'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import {
  formatRequestTime,
  slotChangeStatusTone,
  slotText,
} from '../utils/slotChangeDisplay'

const EMPTY_FILTERS = {
  search: '',
  status: '',
  advisor: '',
  course: '',
  submittedFrom: '',
  submittedTo: '',
}

const COMPONENT_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

// Req 43-45 (Advisor & Coordinator):
//   Req 43: view advising-student slot-change requests (Advisor: assigned students; Coordinator: all)
//   Req 44: search by student ID, student name or course code
//   Req 45: filter by request status, Advisor, course and submission date range
function StaffSlotChangeRequestsPage({ user, token, onSessionExpired }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [applied, setApplied] = useState(EMPTY_FILTERS)
  const [state, setState] = useState({ status: 'loading' })
  const [options, setOptions] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const headingRef = useRef(null)

  const rangeError =
    filters.submittedFrom && filters.submittedTo && filters.submittedFrom > filters.submittedTo
      ? 'Submitted from must be on or before submitted to.'
      : ''

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    listSlotChangeRequests(token, applied)
      .then(({ requests, filterOptions }) => {
        if (cancelled) return
        setOptions(filterOptions)
        setState({ status: 'loaded', requests })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, applied, reloadKey, onSessionExpired])

  const apply = (next) => {
    setFilters(next)
    if (next.submittedFrom && next.submittedTo && next.submittedFrom > next.submittedTo) return
    setState({ status: 'loading' })
    setApplied(next)
  }

  const setFilter = (name) => (event) => apply({ ...filters, [name]: event.target.value })

  const submitSearch = (event) => {
    event.preventDefault()
    if (rangeError) return
    setState({ status: 'loading' })
    setApplied(filters)
  }

  const clearAll = () => {
    setFilters(EMPTY_FILTERS)
    setState({ status: 'loading' })
    setApplied(EMPTY_FILTERS)
  }

  const filtersActive = Object.values(filters).some((value) => value.trim())
  const isCoordinator = user?.role === 'coordinator'

  const statusOptions = (options?.statuses ?? ['Pending', 'Approved', 'Rejected', 'Withdrawn']).map((value) => ({
    value,
    label: value,
  }))
  const advisorOptions = (options?.advisors ?? []).map((advisor) => ({
    value: advisor.id,
    label: advisor.id === user?.id ? `${advisor.fullName} (Me)` : advisor.fullName,
  }))
  const courseOptions = (options?.courses ?? []).map((course) => ({
    value: course.id,
    label: `${course.code} — ${course.name}`,
  }))

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          Slot-change requests
        </h1>
        <p className="subtitle">
          {isCoordinator
            ? 'All advising-student slot-change requests across Advisors.'
            : 'Slot-change requests from your assigned advising students.'}
        </p>

        <form className="form" role="search" onSubmit={submitSearch}>
          <FormField
            id="slot-change-search"
            label="Search"
            type="search"
            hint="Student ID (e.g. 61-4301), student name or course code (e.g. CSEN 401)."
            value={filters.search}
            onChange={(event) => setFilters({ ...filters, search: event.target.value })}
          />
          <Button type="submit" variant="secondary" disabled={Boolean(rangeError)}>
            Search
          </Button>
        </form>

        <div className="advising-filters">
          <SelectField
            id="slot-change-status"
            label="Request status"
            value={filters.status}
            onChange={setFilter('status')}
            options={statusOptions}
            placeholder="All statuses"
          />

          <SelectField
            id="slot-change-advisor"
            label="Advisor"
            value={filters.advisor}
            onChange={setFilter('advisor')}
            options={advisorOptions}
            placeholder="All advisors"
          />

          <SelectField
            id="slot-change-course"
            label="Course"
            value={filters.course}
            onChange={setFilter('course')}
            options={courseOptions}
            placeholder="All courses"
          />

          <FormField
            id="slot-change-from"
            label="Submitted from"
            type="date"
            value={filters.submittedFrom}
            onChange={setFilter('submittedFrom')}
          />

          <FormField
            id="slot-change-to"
            label="Submitted to"
            type="date"
            value={filters.submittedTo}
            onChange={setFilter('submittedTo')}
          />
        </div>

        {rangeError && <Alert tone="error">{rangeError}</Alert>}

        {filtersActive && (
          <Button variant="link" onClick={clearAll}>
            Clear search and filters
          </Button>
        )}

        {state.status === 'loading' && <p role="status">Loading slot-change requests...</p>}

        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button
              variant="secondary"
              onClick={() => {
                setState({ status: 'loading' })
                setReloadKey((k) => k + 1)
              }}
            >
              Try again
            </Button>
          </>
        )}

        {state.status === 'loaded' && state.requests.length === 0 && (
          <Alert tone="info">
            {filtersActive
              ? 'No slot-change requests match your search or filters.'
              : 'There are no slot-change requests yet.'}
          </Alert>
        )}

        {state.status === 'loaded' && state.requests.length > 0 && (
          <div className="account-table-wrap">
            <p className="catalogue-count" aria-live="polite">
              {state.requests.length} slot-change request(s)
            </p>
            <table className="account-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Advisor</th>
                  <th>Course &amp; slot</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Note &amp; response</th>
                </tr>
              </thead>
              <tbody>
                {state.requests.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      {item.student?.fullName ?? 'Unknown student'}
                      {item.student?.studentId && (
                        <>
                          <br />
                          <small>{item.student.studentId}</small>
                        </>
                      )}
                    </th>
                    <td>{item.advisor?.fullName ?? 'Unassigned'}</td>
                    <td>
                      <strong>{item.course ? `${item.course.code} — ${item.course.name}` : 'Course'}</strong>
                      <br />
                      <span>
                        {COMPONENT_LABELS[item.componentType] ?? item.componentType}
                        {item.currentSlot ? ` · ${slotText(item.currentSlot)}` : ''}
                      </span>
                      {item.term && (
                        <>
                          <br />
                          <small>{item.term}</small>
                        </>
                      )}
                    </td>
                    <td>
                      <Badge tone={slotChangeStatusTone(item.status)}>{item.status}</Badge>
                    </td>
                    <td>{formatRequestTime(item.createdAt)}</td>
                    <td>
                      {item.note && <p>{item.note}</p>}
                      {item.replacementSlot && (
                        <p>
                          <strong>Replacement:</strong> {slotText(item.replacementSlot)}
                        </p>
                      )}
                      {item.response?.note && (
                        <p>
                          <strong>Response:</strong> {item.response.note}
                        </p>
                      )}
                      {!item.note && !item.replacementSlot && !item.response?.note && '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </main>
  )
}

export default StaffSlotChangeRequestsPage
