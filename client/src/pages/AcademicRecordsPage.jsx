import { useEffect, useState } from 'react'
import { getAcademicHistory, getMandatoryCourses, getTranscriptStudents } from '../api/advisingStudentApi'
import StudentPreferences from '../components/StudentPreferences'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'

const show = (value) => (value === null || value === undefined || value === '' ? '—' : value)

const formatTerm = (term) => (term ? `${term.season} ${term.academicYear}` : '—')

const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : '—')

const SESSION_LABELS = { regular: 'Regular', 'first-makeup': 'First makeup', 'second-makeup': 'Second makeup' }

const prerequisiteCodes = (course) =>
  course.prerequisites?.length ? course.prerequisites.map((item) => item.code).join(', ') : 'None'

// Req 54: one table of courses; completed courses also show their grade and term.
function CourseTable({ courses, completed = false }) {
  if (!courses?.length) return <p>No courses to display.</p>

  return (
    <div className="account-table-wrap">
      <table className="account-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Course</th>
            <th>Credit hours</th>
            {completed && <th>Grade</th>}
            {completed && <th>Term</th>}
            <th>Prerequisites</th>
            <th>Offering seasons</th>
          </tr>
        </thead>
        <tbody>
          {courses.map((course, index) => (
            <tr key={`${course.id}-${index}`}>
              <td className="nowrap">{show(course.code)}</td>
              <td>{show(course.name)}</td>
              <td>{show(course.creditHours)}</td>
              {completed && <td>{show(course.grade)}</td>}
              {completed && <td className="nowrap">{formatTerm(course.term)}</td>}
              <td>{prerequisiteCodes(course)}</td>
              <td>{course.seasons?.length ? course.seasons.join(', ') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Req 61: failed and unattended courses the student must take again.
function MandatoryCandidates({ courses }) {
  if (!courses.length) return <p>No failed or unattended courses. This student has no mandatory-course candidates.</p>

  return (
    <div className="account-table-wrap">
      <table className="account-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Course</th>
            <th>Credit hours</th>
            <th>Semester</th>
            <th>Reason</th>
            <th>Last result</th>
            <th>Prerequisites</th>
            <th>Offering seasons</th>
          </tr>
        </thead>
        <tbody>
          {courses.map((course) => (
            <tr key={course.id}>
              <td className="nowrap">{course.code}</td>
              <td>{course.name}</td>
              <td>{show(course.creditHours)}</td>
              <td>{show(course.semester)}</td>
              <td>
                <span className={`status-badge status-${course.reason}`}>{capitalize(course.reason)}</span>
              </td>
              <td>
                {formatTerm(course.lastResult.term)}
                <br />
                <small>
                  {SESSION_LABELS[course.lastResult.examSession]}
                  {course.lastResult.grade ? ` · ${course.lastResult.grade}` : ''}
                </small>
              </td>
              <td>{prerequisiteCodes(course)}</td>
              <td>{course.seasons?.length ? course.seasons.join(', ') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Req 54, 58 and 61: an advising student's academic history, plus (for Advisors and Coordinators) the failed
// and unattended courses that are mandatory-course candidates and the student's scheduling preferences. Advising Students see only their own.
function AcademicRecordsPage({ user, token, onSessionExpired }) {
  const isAdvisingStudent = user?.role === 'advising_student'
  const isStaff = ['advisor', 'coordinator'].includes(user?.role)

  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState('')
  const [students, setStudents] = useState([])
  const [studentsLoading, setStudentsLoading] = useState(isStaff)
  const [selectedId, setSelectedId] = useState(isAdvisingStudent ? user.id : '')
  // { status: 'loading' } | { status: 'loaded', student, candidates } | { status: 'error', message }
  const [record, setRecord] = useState(null)

  // Advisors and Coordinators choose the student.
  useEffect(() => {
    if (!isStaff) return
    let cancelled = false

    getTranscriptStudents(token, submittedSearch)
      .then((data) => {
        if (!cancelled) setStudents(data.students ?? [])
      })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired?.(err.message)
        else setRecord({ status: 'error', message: err.message })
      })
      .finally(() => {
        if (!cancelled) setStudentsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [token, isStaff, submittedSearch, onSessionExpired])

  // Load the selected student's history and, for staff, their mandatory-course candidates.
  useEffect(() => {
    if (!selectedId) return
    let cancelled = false

    Promise.all([
      getAcademicHistory(token, selectedId),
      isStaff ? getMandatoryCourses(token, selectedId) : Promise.resolve({ courses: [] }),
    ])
      .then(([history, mandatory]) => {
        if (!cancelled) setRecord({ status: 'loaded', student: history.student, candidates: mandatory.courses })
      })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired?.(err.message)
        else setRecord({ status: 'error', message: err.message })
      })

    return () => {
      cancelled = true
    }
  }, [token, selectedId, isStaff, onSessionExpired])

  const selectStudent = (id) => {
    setSelectedId(id)
    setRecord(id ? { status: 'loading' } : null)
  }

  const submitSearch = (event) => {
    event.preventDefault()
    setStudentsLoading(true)
    setSubmittedSearch(search)
  }

  const student = record?.status === 'loaded' ? record.student : null
  const history = student?.academicHistory

  return (
    <main className="page page-top stacked-page">
      <Card wide className="card-records">
        <h1>Academic records</h1>
        <p className="subtitle">
          {isAdvisingStudent
            ? 'Your completed, current and remaining courses.'
            : 'Choose an advising student to view their academic history, mandatory-course candidates and scheduling preferences.'}
        </p>

        {isStaff && (
          <div className="form">
            <form className="form" role="search" onSubmit={submitSearch}>
              <FormField
                id="records-search"
                label="Search advising students"
                type="search"
                hint="Student ID (e.g. 64-12345), full name or GUC email."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <div className="form-actions">
                <Button type="submit" variant="secondary" disabled={studentsLoading}>
                  {studentsLoading ? 'Searching…' : 'Search'}
                </Button>
              </div>
            </form>

            <SelectField
              id="records-student"
              label="Advising student"
              value={selectedId}
              onChange={(event) => selectStudent(event.target.value)}
              disabled={studentsLoading}
              options={students.map((item) => ({
                value: item.id,
                label: `${item.fullName}${item.studentId ? ` (${item.studentId})` : ''}`,
              }))}
              placeholder={students.length ? 'Select a student' : 'No advising students found'}
            />
          </div>
        )}
      </Card>

      {(record?.status === 'loading' || (isAdvisingStudent && !record)) && (
        <Card wide className="card-records">
          <p>Loading academic records…</p>
        </Card>
      )}

      {record?.status === 'error' && (
        <Card wide className="card-records">
          <Alert tone="error">{record.message}</Alert>
        </Card>
      )}

      {student && (
        <Card wide className="card-records">
          <h2>{student.fullName}</h2>
          <dl className="advising-details">
            {[
              ['Student ID', student.studentId],
              ['Advisor', student.advisor?.fullName ?? 'Unassigned'],
              ['Major', student.major],
              ['GPA', student.gpa],
              ['Completed credit hours', student.completedHours],
              ['Current semester', student.currentSemester],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{show(value)}</dd>
              </div>
            ))}
          </dl>

          {isStaff && (
            <section className="records-section" aria-labelledby="mandatory-heading">
              <h3 id="mandatory-heading">Mandatory-course candidates ({record.candidates.length})</h3>
              <p className="field-hint">
                Failed and unattended courses are mandatory unless an approved removal applies.
              </p>
              <MandatoryCandidates courses={record.candidates} />
            </section>
          )}

          {isStaff && (
            <section className="records-section" aria-labelledby="preferences-heading">
              <h3 id="preferences-heading">Scheduling preferences</h3>
              <StudentPreferences
                key={student.id}
                token={token}
                studentId={student.id}
                onSessionExpired={onSessionExpired}
              />
            </section>
          )}

          <section className="records-section" aria-labelledby="completed-heading">
            <h3 id="completed-heading">Completed courses ({history?.completedCourses?.length ?? 0})</h3>
            <CourseTable courses={history?.completedCourses} completed />
          </section>

          <section className="records-section" aria-labelledby="current-heading">
            <h3 id="current-heading">Current courses ({history?.currentCourses?.length ?? 0})</h3>
            <CourseTable courses={history?.currentCourses} />
          </section>

          <section className="records-section" aria-labelledby="remaining-heading">
            <h3 id="remaining-heading">Remaining courses ({history?.remainingCourses?.length ?? 0})</h3>
            <CourseTable courses={history?.remainingCourses} />
          </section>
        </Card>
      )}
    </main>
  )
}

export default AcademicRecordsPage
