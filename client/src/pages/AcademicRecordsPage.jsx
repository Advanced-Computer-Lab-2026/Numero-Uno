
import { useEffect, useState } from 'react'
import {
  getAcademicHistory,
  getMandatoryCourses,
  getTranscriptStudents,
} from '../api/advisingStudentApi'
import { createMandatoryCourseRemovalRequest } from '../api/mandatoryCourseRemovalApi'
import { initials } from '../utils/initials'
import AcademicHistory from '../components/AcademicHistory'
import StudentPreferences from '../components/StudentPreferences'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import FormField from '../components/ui/FormField'
import SelectField from '../components/ui/SelectField'
import { SearchField } from '../components/SearchControls'
import './AcademicRecordsPage.css'

const show = (value) =>
  value === null || value === undefined || value === '' ? '—' : value

const formatTerm = (term) =>
  term ? `${term.season} ${term.academicYear}` : '—'

const capitalize = (text) =>
  text ? text.charAt(0).toUpperCase() + text.slice(1) : '—'

const SESSION_LABELS = {
  regular: 'Regular',
  'first-makeup': 'First makeup',
  'second-makeup': 'Second makeup',
}

const prerequisiteCodes = (course) =>
  course.prerequisites?.length
    ? course.prerequisites.map((item) => item.code).join(', ')
    : 'None'

// Req 61: failed and unattended courses the student must take again.
function MandatoryCandidates({ courses }) {
  if (!courses.length) {
    return (
      <p>
        No courses currently require mandatory inclusion. Approved removals
        are taken into account.
      </p>
    )
  }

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
                <span className={`status-badge status-${course.reason}`}>
                  {capitalize(course.reason)}
                </span>
              </td>
              <td>
                {formatTerm(course.lastResult.term)}
                <br />
                <small>
                  {SESSION_LABELS[course.lastResult.examSession]}
                  {course.lastResult.grade
                    ? ` · ${course.lastResult.grade}`
                    : ''}
                </small>
              </td>
              <td>{prerequisiteCodes(course)}</td>
              <td>
                {course.seasons?.length
                  ? course.seasons.join(', ')
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Req 54, 58 and 61: academic records and mandatory-course candidates.
const standingTone = (standing) => {
  if (/probation/i.test(standing)) return 'bad'
  if (/warning/i.test(standing)) return 'warn'
  if (/good/i.test(standing)) return 'good'
  return 'neutral'
}

function AcademicRecordsPage({ user, token, onSessionExpired }) {
  const isAdvisingStudent = user?.role === 'advising_student'
  const isStaff = ['advisor', 'coordinator'].includes(user?.role)

  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState({
    query: '',
    attempt: 0,
  })

  const [students, setStudents] = useState([])
  const [studentsLoading, setStudentsLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [selectedId, setSelectedId] = useState(
    isAdvisingStudent ? user.id : ''
  )

  const [record, setRecord] = useState(null)

  // Req64 removal-request form state.
  const [removalCourse, setRemovalCourse] = useState(null)
  const [removalReason, setRemovalReason] = useState('')
  const [removalGround, setRemovalGround] = useState('')
  const [relatedRemovalCourse, setRelatedRemovalCourse] = useState('')
  const [removalNotice, setRemovalNotice] = useState('')
  const [removalSubmitting, setRemovalSubmitting] = useState(false)

  // Reset the removal form whenever the selected student changes.
  const resetRemovalForm = () => {
    setRemovalCourse(null)
    setRemovalReason('')
    setRemovalGround('')
    setRelatedRemovalCourse('')
    setRemovalNotice('')
    setRemovalSubmitting(false)
  }

  // Advisors and Coordinators choose the student.
  useEffect(() => {
    if (!isStaff || submittedSearch.attempt === 0) return

    let cancelled = false

    getTranscriptStudents(token, submittedSearch.query)
      .then((data) => {
        if (cancelled) return

        const matches = data.students ?? []
        setStudents(matches)

        if (matches.length === 1) {
          setSelectedId(matches[0].id)
          setRecord({ status: 'loading' })
          resetRemovalForm()
        }
      })
      .catch((err) => {
        if (cancelled) return

        if (err.status === 401) {
          onSessionExpired?.(err.message)
        } else {
          setSearchError(err.message)
        }
      })
      .finally(() => {
        if (!cancelled) setStudentsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [token, isStaff, submittedSearch, onSessionExpired])

  // Load the selected student's history and mandatory-course candidates.
  useEffect(() => {
    if (!selectedId) return

    let cancelled = false

    Promise.all([
      getAcademicHistory(token, selectedId),
      isStaff
        ? getMandatoryCourses(token, selectedId)
        : Promise.resolve({ courses: [] }),
    ])
      .then(([history, mandatory]) => {
        if (!cancelled) {
          setRecord({
            status: 'loaded',
            student: history.student,
            candidates: mandatory.courses,
          })
        }
      })
      .catch((err) => {
        if (cancelled) return

        if (err.status === 401) {
          onSessionExpired?.(err.message)
        } else {
          setRecord({
            status: 'error',
            message: err.message,
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [token, selectedId, isStaff, onSessionExpired])

  const selectStudent = (id) => {
    if (id === selectedId) return

    setSelectedId(id)
    setRecord(id ? { status: 'loading' } : null)
    resetRemovalForm()
  }

  const submitSearch = (event) => {
    event.preventDefault()

    setStudentsLoading(true)
    setStudents([])
    setSearchError('')
    setSelectedId('')
    setRecord(null)
    resetRemovalForm()

    // A repeated query is still a new search.
    setSubmittedSearch((previous) => ({
      query: search.trim(),
      attempt: previous.attempt + 1,
    }))
  }

  const student = record?.status === 'loaded' ? record.student : null

  const canRequestRemoval =
    user?.role === 'advisor' &&
    student?.advisor?.id === user.id

  // Req64: submit a mandatory-course removal request.
  const submitRemoval = async (event) => {
    event.preventDefault()

    if (!student || !removalCourse || !removalGround) {
      setRemovalNotice('Please complete all required fields.')
      return
    }

    if (!removalReason.trim()) {
      setRemovalNotice('Please provide an explanation.')
      return
    }

    if (
      removalGround === 'deferral_pairs' &&
      (!relatedRemovalCourse ||
        relatedRemovalCourse === removalCourse)
    ) {
      setRemovalNotice(
        'Please select another mandatory course involved in the restricted pair.'
      )
      return
    }

    setRemovalSubmitting(true)
    setRemovalNotice('')

    try {
      await createMandatoryCourseRemovalRequest(token, {
        studentId: student.id,
        courseId: removalCourse,
        reason: removalReason.trim(),
        grounds: removalGround,
        relatedCourseId:
          removalGround === 'deferral_pairs'
            ? relatedRemovalCourse
            : undefined,
      })

      setRemovalNotice(
        'Mandatory-course removal request submitted to the Coordinator.'
      )

      setRemovalCourse(null)
      setRemovalReason('')
      setRemovalGround('')
      setRelatedRemovalCourse('')
    } catch (err) {
      if (err.status === 401) {
        onSessionExpired?.(err.message)
      } else {
        setRemovalNotice(err.message || 'Could not submit the request.')
      }
    } finally {
      setRemovalSubmitting(false)
    }
  }

  return (
    <main className="page page-top stacked-page">
      <Card wide className="card-records">
        <h1>Academic records</h1>

        {isStaff && (
          <div className="records-student-lookup">
            <form
              className="search-toolbar"
              role="search"
              onSubmit={submitSearch}
            >
              <SearchField
                id="records-search"
                label="Search advising students"
                placeholder="Student ID, full name or GUC email"
                hint="Search by student ID (e.g. 58-1001), name or GUC email. A single match opens automatically."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />

              <Button
                type="submit"
                loading={studentsLoading}
                loadingText="Searching…"
              >
                Search
              </Button>
            </form>

            {searchError && (
              <Alert tone="error">{searchError}</Alert>
            )}

            {submittedSearch.attempt > 0 && !searchError && (
              <p className="records-search-status" role="status">
                {studentsLoading
                  ? 'Searching for matching students…'
                  : students.length === 0
                    ? `No advising students found${
                        submittedSearch.query
                          ? ` for “${submittedSearch.query}”`
                          : ''
                      }. Check the ID, name or email and search again.`
                    : `${students.length} student${
                        students.length === 1 ? '' : 's'
                      } found${
                        submittedSearch.query
                          ? ` for “${submittedSearch.query}”`
                          : ''
                      }. ${
                        students.length === 1
                          ? `Showing academic records for ${students[0].fullName}.`
                          : students.length > 20
                            ? 'Showing the first 20. Refine your search or choose a student.'
                            : 'Choose a student below to view their records.'
                      }`}
              </p>
            )}

            {!studentsLoading &&
              !searchError &&
              students.length > 0 && (
                <ul
                  className="records-search-results"
                  aria-label="Matching advising students"
                >
                  {students.slice(0, 20).map((item) => (
                    <li key={item.id}>
                      <Button
                        variant="secondary"
                        aria-label={`View academic records for ${item.fullName} (${item.studentId || 'No student ID'})`}
                        aria-pressed={selectedId === item.id}
                        onClick={() => selectStudent(item.id)}
                      >
                        <span
                          className="records-result-avatar"
                          aria-hidden="true"
                        >
                          {initials(item.fullName)}
                        </span>

                        <span className="records-result-identity">
                          <strong>{item.fullName}</strong>
                          <span>
                            {[item.studentId, item.email]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>

                        <span className="records-result-action">
                          {selectedId === item.id
                            ? 'Selected ✓'
                            : 'View records →'}
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        )}
      </Card>

      {(record?.status === 'loading' ||
        (isAdvisingStudent && !record)) && (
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
          <header className="records-profile">
            <span className="records-avatar" aria-hidden="true">
              {initials(student.fullName)}
            </span>

            <div className="records-profile-text">
              <h2>{student.fullName}</h2>
              <p>
                {[student.studentId, student.email]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            {student.academicStanding && (
              <span
                className={`records-standing standing-${standingTone(
                  student.academicStanding
                )}`}
              >
                {student.academicStanding}
              </span>
            )}
          </header>

          <dl className="records-facts">
            {[
              ['Student ID', student.studentId],
              ['Advisor', student.advisor?.fullName ?? 'Unassigned'],
              ['Major', student.major],
              ['GPA', student.gpa],
              ['Current semester', student.currentSemester],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{show(value)}</dd>
              </div>
            ))}
          </dl>

          {isStaff && (
            <section
              className="records-section"
              aria-labelledby="mandatory-heading"
            >
              <h3 id="mandatory-heading">
                Mandatory-course candidates ({record.candidates.length})
              </h3>

              <p className="field-hint">
                Failed and unattended courses are mandatory unless an
                approved removal applies.
              </p>

              <MandatoryCandidates courses={record.candidates} />

              {user.role === 'advisor' &&
                record.candidates.length > 0 && (
                  <>
                    <h4>Request mandatory-course removal</h4>

                    {!canRequestRemoval ? (
                      <Alert tone="info">
                        {student.advisor
                          ? `Only the assigned Advisor, ${student.advisor.fullName}, can request mandatory-course removal for this student.`
                          : 'An Advisor must be assigned to this student before a mandatory-course removal request can be made.'}
                      </Alert>
                    ) : (
                      <>
                        <p className="field-hint">
                          Submit a valid ground and explanation. The
                          Coordinator makes the final decision.
                        </p>

                        {removalNotice && (
                          <Alert tone="info">{removalNotice}</Alert>
                        )}

                        <SelectField
                          id="removal-course"
                          label="Course to remove"
                          value={removalCourse || ''}
                          onChange={(event) => {
                            setRemovalCourse(event.target.value || null)
                            setRelatedRemovalCourse('')
                            setRemovalNotice('')
                          }}
                          options={record.candidates.map((course) => ({
                            value: course.id,
                            label: `${course.code} — ${course.name}`,
                          }))}
                          placeholder="Choose a mandatory course"
                        />

                        {removalCourse && (
                          <form
                            className="form"
                            onSubmit={submitRemoval}
                          >
                            <SelectField
                              id="removal-ground"
                              label="Ground for removal"
                              value={removalGround}
                              onChange={(event) => {
                                setRemovalGround(event.target.value)
                                setRelatedRemovalCourse('')
                                setRemovalNotice('')
                              }}
                              options={[
                                {
                                  value: 'first_makeup',
                                  label: 'Entitled to a first makeup',
                                },
                                {
                                  value: 'second_makeup',
                                  label: 'Entitled to a second makeup',
                                },
                                {
                                  value: 'deferral_hours',
                                  label: 'Completed more than 157 credit hours',
                                },
                                {
                                  value: 'deferral_pairs',
                                  label: 'Restricted CS/Math/Physics pair',
                                },
                              ]}
                              placeholder="Choose a ground"
                            />

                            {removalGround === 'deferral_pairs' && (
                              <>
                                <Alert tone="info">
                                  Select the other mandatory course involved
                                  in the restricted pair. The Coordinator
                                  will manually review this request because
                                  no official restricted-pair list has been
                                  provided.
                                </Alert>

                                <SelectField
                                  id="related-removal-course"
                                  label="Other mandatory course involved"
                                  value={relatedRemovalCourse}
                                  onChange={(event) => {
                                    setRelatedRemovalCourse(event.target.value)
                                    setRemovalNotice('')
                                  }}
                                  options={record.candidates
                                    .filter(
                                      (course) =>
                                        course.id !== removalCourse
                                    )
                                    .map((course) => ({
                                      value: course.id,
                                      label: `${course.code} — ${course.name}`,
                                    }))}
                                  placeholder="Choose the other mandatory course"
                                />
                              </>
                            )}

                            <FormField
                              id="removal-reason"
                              label="Explanation"
                              value={removalReason}
                              onChange={(event) =>
                                setRemovalReason(event.target.value)
                              }
                              maxLength={2000}
                              required
                            />

                            <Button
                              type="submit"
                              disabled={
                                removalSubmitting ||
                                !removalGround ||
                                !removalReason.trim() ||
                                (removalGround === 'deferral_pairs' &&
                                  !relatedRemovalCourse)
                              }
                              loading={removalSubmitting}
                              loadingText="Submitting…"
                            >
                              Submit request
                            </Button>
                          </form>
                        )}
                      </>
                    )}
                  </>
                )}
            </section>
          )}

          {isStaff && (
            <section
              className="records-section"
              aria-labelledby="preferences-heading"
            >
              <h3 id="preferences-heading">
                Scheduling preferences
              </h3>

              <StudentPreferences
                key={student.id}
                token={token}
                studentId={student.id}
                onSessionExpired={onSessionExpired}
              />
            </section>
          )}

          <AcademicHistory
            key={student.id}
            student={student}
          />
        </Card>
      )}
    </main>
  )
}

export default AcademicRecordsPage
