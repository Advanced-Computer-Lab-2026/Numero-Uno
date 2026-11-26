import { useEffect, useRef, useState } from 'react'
import { getAdvisingStudent, getAdvisingStudents, sendProbationWarning } from '../api/advisingStudentApi'
import { FilterPanel, SearchField } from '../components/SearchControls'
import AcademicHistory from '../components/AcademicHistory'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import SelectField from '../components/ui/SelectField'
import StudentWeeklySchedule from '../components/StudentWeeklySchedule'
import ExitExamRequests from '../components/ExitExamRequests'
import { formatDateTime } from '../utils/formatDate'

const EMPTY_FILTERS = {
  search: '',
  advisor: '',
  major: '',
  advisingReason: '',
  scheduleStatus: '',
  pendingRequestType: '',
}

const toOptions = (values) => values.map((value) => ({ value, label: value }))
const show = (value) => value ?? '—'
const formatTime = (value) => (value ? formatDateTime(value) : '—')

// Req 50-53, 54, and 118 (Advisor):
// Search and filter advising students, view student details and academic history,
// and send a probation warning email after two consecutive probation semesters.
function AdvisingStudentsPage({ user, token, onSessionExpired }) {
  const [moreFilters, setMoreFilters] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  // The filters last sent to the server; typing does not reload until submitted.
  const [applied, setApplied] = useState(EMPTY_FILTERS)
  const [state, setState] = useState({ status: 'loading' })
  const [options, setOptions] = useState(null)
  const [detail, setDetail] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [warningState, setWarningState] = useState({ status: 'idle' })
  const headingRef = useRef(null)
  const detailRef = useRef(null)

  useEffect(() => {
    let cancelled = false

    getAdvisingStudents(token, applied)
      .then(({ students, filterOptions }) => {
        if (cancelled) return
        setOptions(filterOptions)
        setState({ status: 'loaded', students })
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

  useEffect(() => {
    if (detail) detailRef.current?.focus()
  }, [detail])

  const startLoading = () => setState({ status: 'loading' })

  const apply = (next) => {
    setFilters(next)
    setApplied(next)
    startLoading()
  }

  const setFilter = (name) => (event) =>
    apply({ ...filters, [name]: event.target.value })

  const submitSearch = (event) => {
    event.preventDefault()
    setApplied(filters)
    startLoading()
  }

  const open = async (student) => {
    setWarningState({ status: 'idle' })
    setDetail({ status: 'loading', name: student.fullName })

    try {
      const { student: details } = await getAdvisingStudent(token, student.id)
      setDetail({ status: 'loaded', student: details })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setDetail({ status: 'error', message: error.message })
    }
  }

  const closeDetail = () => {
    setWarningState({ status: 'idle' })
    setDetail(null)
    headingRef.current?.focus()
  }

  const canSendProbationWarning = ['advisor', 'coordinator'].includes(
    String(user?.role ?? '').toLowerCase(),
  )

  const handleSendProbationWarning = async (studentId) => {
    setWarningState({ status: 'sending' })
    try {
      const { student: updated, delivery } = await sendProbationWarning(token, studentId)
      setDetail({ status: 'loaded', student: updated })
      setWarningState({
        status: 'sent',
        message: `Probation warning email sent to ${updated.email}.`,
        previewUrl: delivery?.previewUrl ?? null,
      })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setWarningState({ status: 'error', message: error.message })
    }
  }

  const filtersActive = Object.values(filters).some((value) => value.trim())

  const advisorOptions = (options?.advisors ?? []).map((advisor) => ({
    value: advisor.id,
    label:
      advisor.id === user.id
        ? `${advisor.fullName} (My assigned students)`
        : advisor.fullName,
  }))

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>Advising students</h1>

        <p className="subtitle">
          All advising students, including those assigned to other Advisors.
          Choose yourself in the Advisor filter to see only your assigned students.
        </p>

        <form className="search-toolbar" role="search" onSubmit={submitSearch}>
          <SearchField
            id="student-search"
            label="Search"
            placeholder="Search by student ID, name or GUC email"
            type="search"
            hint="Student ID (e.g. 64-12345), full name or GUC email."
            value={filters.search}
            onChange={(event) =>
              setFilters({ ...filters, search: event.target.value })
            }
          />

          <Button type="submit">Search</Button>
        </form>

        <div className="search-quick-filters">
          <SelectField
            id="filter-advisor"
            label="Advisor"
            value={filters.advisor}
            onChange={setFilter('advisor')}
            options={advisorOptions}
            placeholder="All advisors"
          />

          <SelectField
            id="filter-major"
            label="Major"
            value={filters.major}
            onChange={setFilter('major')}
            options={toOptions(options?.majors ?? [])}
            placeholder="All majors"
          />
          <Button variant="secondary" onClick={() => setMoreFilters(true)}>More filters{[filters.advisingReason, filters.scheduleStatus, filters.pendingRequestType].filter(Boolean).length ? ` (${[filters.advisingReason, filters.scheduleStatus, filters.pendingRequestType].filter(Boolean).length})` : ''}</Button>
        </div>

        {moreFilters && <FilterPanel title="Filter advising students" onClose={() => setMoreFilters(false)} onClear={() => apply(EMPTY_FILTERS)}>

          <SelectField
            id="filter-reason"
            label="Advising reason"
            value={filters.advisingReason}
            onChange={setFilter('advisingReason')}
            options={toOptions(options?.advisingReasons ?? [])}
            placeholder="All reasons"
          />

          <SelectField
            id="filter-status"
            label="Schedule status"
            value={filters.scheduleStatus}
            onChange={setFilter('scheduleStatus')}
            options={toOptions(options?.scheduleStatuses ?? [])}
            placeholder="All statuses"
          />

          <SelectField
            id="filter-request"
            label="Pending request type"
            value={filters.pendingRequestType}
            onChange={setFilter('pendingRequestType')}
            options={toOptions(options?.pendingRequestTypes ?? [])}
            placeholder="All request types"
          />
        </FilterPanel>}

        {filtersActive && (
          <Button
            variant="link"
            onClick={() => apply(EMPTY_FILTERS)}
          >
            Clear search and filters
          </Button>
        )}

        {state.status === 'loading' && (
          <p>Loading advising students...</p>
        )}

        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button onClick={() => setReloadKey((key) => key + 1)}>
              Try again
            </Button>
          </>
        )}

        {state.status === 'loaded' && state.students.length === 0 && (
          <p>
            {filtersActive
              ? 'No advising students match your search or filters.'
              : 'There are no advising students yet.'}
          </p>
        )}

        {state.status === 'loaded' && state.students.length > 0 && (
          <div className="account-table-wrap">
            <p className="catalogue-count" aria-live="polite">
              {state.students.length} advising student(s)
            </p>

            <table className="account-table advising-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Advisor</th>
                  <th>Workflow status</th>
                  <th>Blocking step</th>
                  <th>Last updated</th>
                </tr>
              </thead>

              <tbody>
                {state.students.map((student) => (
                  <tr key={student.id}>
                    <th scope="row">
                      <Button
                        variant="link"
                        onClick={() => open(student)}
                        aria-label={`Open ${student.fullName}`}
                      >
                        {student.fullName}
                      </Button>
                    </th>

                    <td>{show(student.studentId)}</td>
                    <td>
                      {student.advisor
                        ? student.advisor.fullName
                        : 'Unassigned'}
                    </td>
                    <td>{show(student.scheduleStatus)}</td>
                    <td>{show(student.blockingStep)}</td>
                    <td>{formatTime(student.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {detail && (
        <Card wide>
          <h2 ref={detailRef} tabIndex={-1}>
            {detail.status === 'loaded'
              ? detail.student.fullName
              : detail.name}
          </h2>

          {detail.status === 'loading' && (
            <p>Loading student details...</p>
          )}

          {detail.status === 'error' && (
            <Alert tone="error">{detail.message}</Alert>
          )}

          {detail.status === 'loaded' && (
            <>
              <dl className="advising-details">
                {[
                  ['Student ID', detail.student.studentId],
                  ['GUC email', detail.student.email],
                  ['Major', detail.student.major],
                  ['Current semester', detail.student.currentSemester],
                  ['GPA', detail.student.gpa],
                  ['Academic standing', detail.student.academicStanding],
                  ['Consecutive probation semesters', detail.student.consecutiveProbationSemesters ?? 0],
                  [
                    'Probation warning email',
                    detail.student.probationWarningSentAt
                      ? `Sent on ${formatTime(detail.student.probationWarningSentAt)}`
                      : detail.student.probationWarningEligible
                        ? 'Eligible (not sent yet)'
                        : 'Not applicable',
                  ],
                  ['Advisor', detail.student.advisor?.fullName ?? 'Unassigned'],
                  ['Advising reason', detail.student.advisingReason],
                  ['Credit-hour allowance', detail.student.creditHourAllowance?.hours == null ? 'Not available' : `${detail.student.creditHourAllowance.hours} hours${detail.student.creditHourAllowance.probation ? ' (25% probation reduction)' : ''}`],
                  ['Workflow status', detail.student.scheduleStatus],
                  ['Bachelor-project eligibility', detail.student.bachelorProjectEligibility ? `${detail.student.bachelorProjectEligibility.status} — ${detail.student.bachelorProjectEligibility.reason}` : 'Not available'],
                  ['Blocking step', detail.student.blockingStep],
                  ['Pending request type', detail.student.pendingRequestType],
                  ['Last updated', formatTime(detail.student.updatedAt)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{show(value)}</dd>
                  </div>
                ))}
              </dl>

              {/* Req 118: probation warning email after two consecutive probation semesters */}
              {canSendProbationWarning &&
                detail.student.probationWarningEligible &&
                !detail.student.probationWarningSentAt && (
                  <div style={{ margin: '1rem 0' }}>
                    <Button
                      onClick={() => handleSendProbationWarning(detail.student.id)}
                      disabled={warningState.status === 'sending'}
                    >
                      {warningState.status === 'sending'
                        ? 'Sending warning email...'
                        : 'Send probation warning email'}
                    </Button>
                  </div>
                )}

              {warningState.status === 'sent' && (
                <Alert tone="success">
                  {warningState.message}
                  {warningState.previewUrl && (
                    <>
                      {' '}
                      <a href={warningState.previewUrl} target="_blank" rel="noreferrer">
                        Open email preview
                      </a>
                    </>
                  )}
                </Alert>
              )}

              {warningState.status === 'error' && (
                <Alert tone="error">{warningState.message}</Alert>
              )}

              {/* Req 54: academic history */}
              <AcademicHistory key={detail.student.id} student={detail.student} />

              {/* Req 31: the selected student's weekly schedule */}
              <StudentWeeklySchedule
                key={`schedule-${detail.student.id}`}
                token={token}
                studentId={detail.student.id}
                onSessionExpired={onSessionExpired}
              />

              {/* Req 108: request an exit exam for the single remaining failed course */}
              <ExitExamRequests
                key={`exit-exam-${detail.student.id}`}
                token={token}
                studentId={detail.student.id}
                onSessionExpired={onSessionExpired}
              />
            </>
          )}

          <Button variant="secondary" onClick={closeDetail}>
            Close details
          </Button>
        </Card>
      )}
    </main>
  )
}

export default AdvisingStudentsPage
