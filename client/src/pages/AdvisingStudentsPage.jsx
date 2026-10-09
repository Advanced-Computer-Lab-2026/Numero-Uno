
import { useEffect, useRef, useState } from 'react'
import { getAdvisingStudent, getAdvisingStudents } from '../api/advisingStudentApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'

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
const formatTime = (value) => (value ? new Date(value).toLocaleString() : '—')

const formatTerm = (term) => {
  if (!term) return '—'
  return [term.season, term.academicYear].filter(Boolean).join(' ') || '—'
}

const CourseTable = ({ courses, completed = false }) => {
  if (!courses?.length) {
    return <p className="subtitle">No courses to display.</p>
  }

  return (
    <div className="account-table-wrap">
      <table className="account-table">
        <thead>
          <tr>
            <th>Course code</th>
            <th>Course name</th>
            <th>Credit hours</th>
            {completed && <th>Grade</th>}
            <th>Prerequisites</th>
            <th>Offering seasons</th>
            {completed && <th>Academic term</th>}
          </tr>
        </thead>
        <tbody>
          {courses.map((course, index) => (
            <tr key={`${course.id ?? course.code}-${index}`}>
              <td>{show(course.code)}</td>
              <td>{show(course.name)}</td>
              <td>{show(course.creditHours)}</td>
              {completed && <td>{show(course.grade)}</td>}
              <td>
                {course.prerequisites?.length
                  ? course.prerequisites
                      .map((prerequisite) => prerequisite.code)
                      .join(', ')
                  : 'None listed'}
              </td>
              <td>
                {course.seasons?.length
                  ? course.seasons.join(', ')
                  : '—'}
              </td>
              {completed && <td>{formatTerm(course.term)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Req 50-53 and 54 (Advisor):
// Search and filter advising students, view student details and academic history.
function AdvisingStudentsPage({ user, token, onSessionExpired }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  // The filters last sent to the server; typing does not reload until submitted.
  const [applied, setApplied] = useState(EMPTY_FILTERS)
  const [state, setState] = useState({ status: 'loading' })
  const [options, setOptions] = useState(null)
  const [detail, setDetail] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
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
    setDetail(null)
    headingRef.current?.focus()
  }

  const filtersActive = Object.values(filters).some((value) => value.trim())

  const advisorOptions = (options?.advisors ?? []).map((advisor) => ({
    value: advisor.id,
    label:
      advisor.id === user.id
        ? `${advisor.fullName} (My assigned students)`
        : advisor.fullName,
  }))

  const academicHistory = detail?.status === 'loaded'
    ? detail.student.academicHistory
    : null

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>Advising students</h1>

        <p className="subtitle">
          All advising students, including those assigned to other Advisors.
          Choose yourself in the Advisor filter to see only your assigned students.
        </p>

        <form className="form" role="search" onSubmit={submitSearch}>
          <FormField
            id="student-search"
            label="Search"
            type="search"
            hint="Student ID (e.g. 64-12345), full name or GUC email."
            value={filters.search}
            onChange={(event) =>
              setFilters({ ...filters, search: event.target.value })
            }
          />

          <Button type="submit" variant="secondary">Search</Button>
        </form>

        <div className="advising-filters">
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
        </div>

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
                  ['Advisor', detail.student.advisor?.fullName ?? 'Unassigned'],
                  ['Advising reason', detail.student.advisingReason],
                  ['Workflow status', detail.student.scheduleStatus],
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

              {/* Req 54: academic history */}
              <section
                className="academic-history"
                aria-labelledby="academic-history-heading"
              >
                <h2 id="academic-history-heading">Academic History</h2>

                <div className="advising-details">
                  <div>
                    <dt>Completed credit hours</dt>
                    <dd>{show(detail.student.completedHours)}</dd>
                  </div>

                  <div>
                    <dt>Completed courses</dt>
                    <dd>
                      {academicHistory?.completedCourses?.length ?? 0}
                    </dd>
                  </div>

                  <div>
                    <dt>Current courses</dt>
                    <dd>
                      {academicHistory?.currentCourses?.length ?? 0}
                    </dd>
                  </div>

                  <div>
                    <dt>Remaining courses</dt>
                    <dd>
                      {academicHistory?.remainingCourses?.length ?? 0}
                    </dd>
                  </div>
                </div>

                <h3>Completed Courses</h3>
                <CourseTable
                  courses={academicHistory?.completedCourses}
                  completed
                />

                <h3>Current Courses</h3>
                <CourseTable courses={academicHistory?.currentCourses} />

                <h3>Remaining Courses</h3>
                <CourseTable courses={academicHistory?.remainingCourses} />
              </section>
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
