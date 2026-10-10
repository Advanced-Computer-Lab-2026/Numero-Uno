import { useState } from 'react'
import Button from './ui/Button'

// Each table first shows this many courses; "Show more" reveals the rest.
const PAGE_SIZE = 5

const show = (value) => (value === null || value === undefined || value === '' ? '—' : value)

const formatTerm = (term) => (term ? [term.season, term.academicYear].filter(Boolean).join(' ') || '—' : '—')

// Newest term first: later academic year, then Summer, Spring, Winter within a year; then by course code.
const SEASON_ORDER = { Summer: 3, Spring: 2, Winter: 1 }
const termRank = (term) => (term ? Number(term.academicYear?.slice(0, 4) ?? 0) * 10 + (SEASON_ORDER[term.season] ?? 0) : 0)
const newestFirst = (a, b) => termRank(b.term) - termRank(a.term) || String(a.code).localeCompare(String(b.code))

const prerequisiteCodes = (course) =>
  course.prerequisites?.length ? course.prerequisites.map((item) => item.code).join(', ') : 'None'

// Req 54: one group of courses (completed, current or remaining). Completed courses also show their grade
// and term; every course shows its credit hours, prerequisites and offering seasons.
function CourseGroup({ id, title, courses = [], completed = false }) {
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? courses : courses.slice(0, PAGE_SIZE)
  const hidden = courses.length - visible.length

  return (
    <section className="history-group" aria-labelledby={id}>
      <h3 id={id}>
        {title} <span className="history-count">({courses.length})</span>
      </h3>

      {courses.length === 0 ? (
        <p className="field-hint">No courses to display.</p>
      ) : (
        <>
          <div className="account-table-wrap">
            <table className="account-table history-table">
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
                {visible.map((course, index) => (
                  <tr key={`${course.id ?? course.code}-${index}`}>
                    <td className="nowrap">{show(course.code)}</td>
                    <td>{show(course.name)}</td>
                    <td>{show(course.creditHours)}</td>
                    {completed && <td className="history-grade">{show(course.grade)}</td>}
                    {completed && <td className="nowrap">{formatTerm(course.term)}</td>}
                    <td>{prerequisiteCodes(course)}</td>
                    <td>{course.seasons?.length ? course.seasons.join(', ') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {courses.length > PAGE_SIZE && (
            <div className="history-more">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setExpanded((value) => !value)}
                aria-expanded={expanded}
                aria-controls={id}
              >
                {expanded ? 'Show less' : `Show ${hidden} more`}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

// Req 54: an advising student's academic history, a summary of counts, then the completed, current and
// remaining courses. Used by the Advisor's advising-students details and the academic records page.
// Give it a `key` of the student's id so the "Show more" state resets when another student is opened.
function AcademicHistory({ student, title = 'Academic history' }) {
  const history = student.academicHistory ?? {}
  const completed = [...(history.completedCourses ?? [])].sort(newestFirst)
  const current = history.currentCourses ?? []
  const remaining = history.remainingCourses ?? []

  return (
    <section className="academic-history" aria-labelledby="academic-history-heading">
      <h2 id="academic-history-heading">{title}</h2>

      <dl className="history-summary">
        {[
          ['Completed credit hours', student.completedHours],
          ['Completed courses', completed.length],
          ['Current courses', current.length],
          ['Remaining courses', remaining.length],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{show(value)}</dd>
          </div>
        ))}
      </dl>

      <CourseGroup id="history-completed" title="Completed courses" courses={completed} completed />
      <CourseGroup id="history-current" title="Current courses" courses={current} />
      <CourseGroup id="history-remaining" title="Remaining courses" courses={remaining} />
    </section>
  )
}

export default AcademicHistory
