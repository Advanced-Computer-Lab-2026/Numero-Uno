import { useEffect, useRef, useState } from 'react'
import { getStudentDetails, getStudentFilters, getStudents } from '../api/userApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import ScheduleActivityHistory from '../components/ScheduleActivityHistory'
import StudentWeeklySchedule from '../components/StudentWeeklySchedule'
import { roleLabel } from '../utils/roles'

const EMPTY_FILTERS = {
  search: '',
  role: '',
  advisor: '',
  major: '',
  currentSemester: '',
  academicStanding: '',
  scheduleStatus: '',
  blockingStep: '',
  isActive: '',
}

const SEMESTERS = Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }))
const ACCOUNT_STATUSES = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
]

const toOptions = (values) => values.map((value) => ({ value, label: value }))
const show = (value) => value ?? '—'
const formatTime = (value) => (value ? new Date(value).toLocaleString() : '—')

// Req 6-9 (Coordinator, Administrator): every GUC student with their scheduling workflow status. Search by
// student ID, name or email, combine any filters, and open a student to see all their details.
function StudentsDirectoryPage({ token, onSessionExpired }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  // The filters last sent to the server; typing in the search box does not reload until submitted.
  const [applied, setApplied] = useState(EMPTY_FILTERS)
  const [state, setState] = useState({ status: 'loading' })
  const [options, setOptions] = useState(null)
  const [detail, setDetail] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const headingRef = useRef(null)
  const detailHeadingRef = useRef(null)
  const returnFocus = useRef(null) // the student's button, focused again after "Back to students"

  useEffect(() => {
    let cancelled = false
    getStudentFilters(token)
      .then(({ filters: values }) => {
        if (!cancelled) setOptions(values)
      })
      .catch((error) => {
        if (!cancelled && error.status === 401) onSessionExpired(error.message)
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired])

  useEffect(() => {
    let cancelled = false
    getStudents(token, applied)
      .then(({ students }) => {
        if (!cancelled) setState({ status: 'loaded', students })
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
    if (detail) detailHeadingRef.current?.focus()
    else if (returnFocus.current) {
      document.getElementById(returnFocus.current)?.focus()
      returnFocus.current = null
    } else headingRef.current?.focus()
  }, [detail])

  const apply = (next) => {
    setFilters(next)
    setApplied(next)
    setState({ status: 'loading' })
  }
  const setFilter = (name) => (event) => apply({ ...filters, [name]: event.target.value })
  const submitSearch = (event) => {
    event.preventDefault()
    setApplied(filters)
    setState({ status: 'loading' })
  }
  const retry = () => {
    setState({ status: 'loading' })
    setReloadKey((key) => key + 1)
  }

  const open = async (student) => {
    returnFocus.current = `open-student-${student.id}`
    setDetail({ status: 'loading', name: student.fullName })
    try {
      const { student: details } = await getStudentDetails(token, student.id)
      setDetail({ status: 'loaded', student: details })
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setDetail({ status: 'error', name: student.fullName, message: error.message })
    }
  }

  if (detail) {
    const { student } = detail
    return (
      <main className="page page-top">
        <Card wide>
          <Button variant="link" className="back-link" onClick={() => setDetail(null)}>
            ← Back to students
          </Button>
          <h1 ref={detailHeadingRef} tabIndex={-1}>
            {detail.status === 'loaded' ? student.fullName : detail.name}
          </h1>
          {detail.status === 'loading' && <p>Loading student details...</p>}
          {detail.status === 'error' && <Alert tone="error">{detail.message}</Alert>}
          {detail.status === 'loaded' && (
            <dl className="advising-details">
              {[
                ['Student ID', student.studentId],
                ['GUC email', student.email],
                ['Student type', roleLabel(student.role)],
                ['Account status', student.isActive ? 'Active' : 'Inactive'],
                ['Faculty', student.faculty],
                ['Major', student.major],
                ['Current semester', student.currentSemester],
                ['Study group', student.studyGroup],
                ['GPA', student.gpa],
                ['Academic standing', student.academicStanding],
                ['Enrollment status', student.enrollmentStatus],
                ['Advisor', student.advisor ? `${student.advisor.fullName} (${student.advisor.email})` : 'Unassigned'],
                ['Advising reason', student.advisingReason],
                ...(student.role === 'advising_student' ? [['Credit-hour allowance', student.creditHourAllowance?.hours == null ? 'Not available' : `${student.creditHourAllowance.hours} hours${student.creditHourAllowance.probation ? ' (25% probation reduction)' : ''}`]] : []),
                ['Workflow status', student.scheduleStatus],
                ...(student.role === 'advising_student' ? [['Bachelor-project eligibility', student.bachelorProjectEligibility ? `${student.bachelorProjectEligibility.status} — ${student.bachelorProjectEligibility.reason}` : 'Not available']] : []),
                ['Blocking step', student.blockingStep],
                ['Pending request type', student.pendingRequestType],
                ['Last updated', formatTime(student.updatedAt)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{show(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {/* Req 31: the selected student's weekly schedule (read-only) */}
          {detail.status === 'loaded' && (
            <StudentWeeklySchedule key={student.id} token={token} studentId={student.id} onSessionExpired={onSessionExpired} />
          )}
          {/* Req 123 & 126: the selected advising student's schedule processing and reopening history (read-only, exportable) */}
          {detail.status === 'loaded' && student.role === 'advising_student' && (
            <section aria-label="Schedule activity">
              <h2 className="section-heading">Schedule activity</h2>
              <ScheduleActivityHistory key={student.id} token={token} studentId={student.id} onSessionExpired={onSessionExpired} />
            </section>
          )}
        </Card>
      </main>
    )
  }

  const filtersActive = Object.values(filters).some((value) => value.trim())

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          Students
        </h1>
        <p className="subtitle">Every GUC student, with their current scheduling workflow status.</p>

        <form className="form" role="search" onSubmit={submitSearch}>
          <FormField
            id="directory-search"
            label="Search"
            type="search"
            hint="Student ID (e.g. 58-1001), full name or GUC email."
            value={filters.search}
            onChange={(event) => setFilters({ ...filters, search: event.target.value })}
          />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>

        <div className="advising-filters">
          <SelectField
            id="directory-type"
            label="Student type"
            value={filters.role}
            onChange={setFilter('role')}
            options={(options?.studentTypes ?? []).map((role) => ({ value: role, label: roleLabel(role) }))}
            placeholder="All types"
          />
          <SelectField
            id="directory-advisor"
            label="Advisor"
            value={filters.advisor}
            onChange={setFilter('advisor')}
            options={(options?.advisors ?? []).map((advisor) => ({ value: advisor.id, label: advisor.fullName }))}
            placeholder="All advisors"
          />
          <SelectField
            id="directory-major"
            label="Major"
            value={filters.major}
            onChange={setFilter('major')}
            options={toOptions(options?.majors ?? [])}
            placeholder="All majors"
          />
          <SelectField
            id="directory-semester"
            label="Current semester"
            value={filters.currentSemester}
            onChange={setFilter('currentSemester')}
            options={SEMESTERS}
            placeholder="All semesters"
          />
          <SelectField
            id="directory-standing"
            label="Academic standing"
            value={filters.academicStanding}
            onChange={setFilter('academicStanding')}
            options={toOptions(options?.academicStandings ?? [])}
            placeholder="All standings"
          />
          <SelectField
            id="directory-status"
            label="Workflow status"
            value={filters.scheduleStatus}
            onChange={setFilter('scheduleStatus')}
            options={toOptions(options?.scheduleStatuses ?? [])}
            placeholder="All statuses"
          />
          <SelectField
            id="directory-blocking"
            label="Blocking step"
            value={filters.blockingStep}
            onChange={setFilter('blockingStep')}
            options={toOptions(options?.blockingSteps ?? [])}
            placeholder="All steps"
          />
          <SelectField
            id="directory-account"
            label="Account status"
            value={filters.isActive}
            onChange={setFilter('isActive')}
            options={ACCOUNT_STATUSES}
            placeholder="All accounts"
          />
        </div>

        {filtersActive && (
          <Button variant="link" onClick={() => apply(EMPTY_FILTERS)}>
            Clear search and filters
          </Button>
        )}

        {state.status === 'loading' && <p>Loading students...</p>}
        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button onClick={retry}>Try again</Button>
          </>
        )}
        {state.status === 'loaded' && state.students.length === 0 && (
          <p>{filtersActive ? 'No students match your search or filters.' : 'There are no students yet.'}</p>
        )}
        {state.status === 'loaded' && state.students.length > 0 && (
          <div className="account-table-wrap">
            <p className="catalogue-count" aria-live="polite">
              {state.students.length} student{state.students.length === 1 ? '' : 's'}
            </p>
            <table className="account-table advising-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Type</th>
                  <th>Major</th>
                  <th>Semester</th>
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
                        id={`open-student-${student.id}`}
                        variant="link"
                        onClick={() => open(student)}
                        aria-label={`Open ${student.fullName}`}
                      >
                        {student.fullName}
                      </Button>
                      <span className="details-meta">{student.email}</span>
                    </th>
                    <td>{show(student.studentId)}</td>
                    <td>{roleLabel(student.role)}</td>
                    <td>{show(student.major)}</td>
                    <td>{show(student.currentSemester)}</td>
                    <td>{student.advisor ? student.advisor.fullName : 'Unassigned'}</td>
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
    </main>
  )
}

export default StudentsDirectoryPage
