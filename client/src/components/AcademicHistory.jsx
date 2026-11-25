import { useState } from 'react'
import Button from './ui/Button'
import './AcademicHistory.css'

// Each table first shows this many courses; "Show more" reveals the rest.
const PAGE_SIZE = 5

const show = (value) => (value === null || value === undefined || value === '' ? '—' : value)

const formatTerm = (term) => (term ? [term.season, term.academicYear].filter(Boolean).join(' ') || '—' : '—')

// Newest term first: later academic year, then Summer, Spring, Winter within a year; then by course code.
const SEASON_ORDER = { Summer: 3, Spring: 2, Winter: 1 }
const termRank = (term) => (term ? Number(term.academicYear?.slice(0, 4) ?? 0) * 10 + (SEASON_ORDER[term.season] ?? 0) : 0)
const newestFirst = (a, b) => termRank(b.term) - termRank(a.term) || String(a.code).localeCompare(String(b.code))

// A grade's badge colour by its letter: A green, B blue, C amber, D orange, F red.
const gradeTone = (grade) => {
  const letter = String(grade ?? '').trim().charAt(0).toUpperCase()
  return { A: 'a', B: 'b', C: 'c', D: 'd', F: 'f' }[letter] ?? 'none'
}

// The three kinds of course, each with its own colour (matching its summary card) and icon.
const GROUPS = {
  completed: { tone: 'completed', icon: <path d="M20 6 9 17l-5-5" /> },
  current: { tone: 'current', icon: <><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z" /><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z" /></> },
  remaining: { tone: 'remaining', icon: <><path d="M4 22V4" /><path d="M4 4h13l-2 4 2 4H4" /></> },
}

const Icon = ({ children, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
)

// Req 54: one group of courses (completed, current or remaining). Completed courses also show their grade
// and term; every course shows its credit hours, prerequisites and offering seasons.
function CourseGroup({ id, title, kind, courses = [] }) {
  const [expanded, setExpanded] = useState(false)
  const completed = kind === 'completed'
  const visible = expanded ? courses : courses.slice(0, PAGE_SIZE)
  const hidden = courses.length - visible.length
  const { tone, icon } = GROUPS[kind]

  return (
    <section className={`history-group tone-${tone}`} aria-labelledby={id}>
      <div className="history-group-head">
        <span className="history-group-icon"><Icon size={16}>{icon}</Icon></span>
        <h3 id={id}>
          {title} <span className="history-count">({courses.length})</span>
        </h3>
      </div>

      {courses.length === 0 ? (
        <p className="history-empty">No courses to display.</p>
      ) : (
        <div className="history-table-card">
          <div className="account-table-wrap">
            <table className="account-table history-table">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Course</th>
                  <th scope="col" className="num">Credit hours</th>
                  {completed && <th scope="col">Grade</th>}
                  {completed && <th scope="col">Term</th>}
                  <th scope="col">Prerequisites</th>
                  <th scope="col">Offering seasons</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((course, index) => (
                  <tr key={`${course.id ?? course.code}-${index}`}>
                    <td className="nowrap history-code">{show(course.code)}</td>
                    <td className="history-name">{show(course.name)}</td>
                    <td className="num"><span className="history-hours">{show(course.creditHours)}</span></td>
                    {completed && (
                      <td>
                        <span className={`history-grade grade-${gradeTone(course.grade)}`}>{show(course.grade)}</span>
                      </td>
                    )}
                    {completed && <td className="nowrap history-muted">{formatTerm(course.term)}</td>}
                    <td>
                      {course.prerequisites?.length ? (
                        <span className="history-chips">
                          {course.prerequisites.map((item) => (
                            <span key={item.code} className="history-chip">{item.code}</span>
                          ))}
                        </span>
                      ) : (
                        <span className="history-muted">None</span>
                      )}
                    </td>
                    <td>
                      {course.seasons?.length ? (
                        <span className="history-chips">
                          {course.seasons.map((season) => (
                            <span key={season} className={`history-season season-${String(season).toLowerCase()}`}>{season}</span>
                          ))}
                        </span>
                      ) : (
                        <span className="history-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {courses.length > PAGE_SIZE && (
            <div className="history-more">
              <span className="history-more-note">
                Showing {visible.length} of {courses.length}
              </span>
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
        </div>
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
  const totalCourses = completed.length + current.length + remaining.length
  // Progress through the curriculum, by courses: completed out of all the student's courses.
  const progress = totalCourses > 0 ? Math.round((completed.length / totalCourses) * 100) : 0

  return (
    <section className="academic-history" aria-labelledby="academic-history-heading">
      <h2 id="academic-history-heading">{title}</h2>

      <dl className="history-summary">
        <div className="history-stat history-stat-hero">
          <dt>
            <span className="history-stat-icon"><Icon><path d="M22 10 12 5 2 10l10 5 10-5Z" /><path d="M6 12v5c3 2 9 2 12 0v-5" /></Icon></span>
            Completed credit hours
          </dt>
          <dd>
            <span className="history-stat-value">{show(student.completedHours)}</span>
            <span className="history-stat-unit">credit hours earned</span>
          </dd>
          {totalCourses > 0 && (
            <dd className="history-progress">
              <span className="history-progress-label">
                Degree progress <strong>{progress}%</strong>
              </span>
              <span className="history-progress-track" role="progressbar" aria-label="Degree progress by courses"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                <span className="history-progress-fill" style={{ width: `${progress}%` }} />
              </span>
            </dd>
          )}
        </div>
        {[
          ['completed', 'Completed courses', completed.length, 'Passed and done'],
          ['current', 'Current courses', current.length, 'Being taken this term'],
          ['remaining', 'Remaining courses', remaining.length, 'Still to take'],
        ].map(([kind, label, value, caption]) => (
          <div key={kind} className={`history-stat tone-${kind}`}>
            <dt>
              <span className="history-stat-icon"><Icon>{GROUPS[kind].icon}</Icon></span>
              {label}
            </dt>
            <dd>
              <span className="history-stat-value">{show(value)}</span>
              <span className="history-stat-unit">{caption}</span>
            </dd>
          </div>
        ))}
      </dl>

      <CourseGroup id="history-completed" title="Completed courses" kind="completed" courses={completed} />
      <CourseGroup id="history-current" title="Current courses" kind="current" courses={current} />
      <CourseGroup id="history-remaining" title="Remaining courses" kind="remaining" courses={remaining} />
    </section>
  )
}

export default AcademicHistory
