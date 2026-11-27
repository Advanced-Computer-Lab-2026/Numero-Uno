import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { getEligibleSwapGroups, getRegisteredCourses, getWeeklySchedule } from '../api/scheduleTemplateApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Skeleton from '../components/ui/Skeleton'
import WeekCalendar from '../components/WeekCalendar'
import { SLOT_TYPES, slotText } from '../utils/templateRules'

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

// An Advising Student's schedule (Req 80, 81) belongs to no study group, so its summary has no group part.
const scheduleSummary = (week) => [week.term, week.group && groupText(week.group), week.status].filter(Boolean).join(' · ')

const groupText = (group) => `${group.major} · Semester ${group.semester} · Group ${group.studyGroup}`

// Req 33: the lecture, tutorial and lab group of one registered course.
function CourseSlots({ course, onClose }) {
  const titleId = useId()
  const ref = useRef(null)

  useEffect(() => {
    ref.current?.focus()
  }, [course])

  return (
    <section className="schedule-course-slots" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
      <h3 id={titleId}>
        {course.code} {course.name}
      </h3>
      <dl className="details">
        {SLOT_TYPES.map((type) => (
          <Fragment key={type}>
            <dt>{TYPE_LABELS[type]}</dt>
            <dd>{course[type] ? slotText(course[type]) : 'None'}</dd>
          </Fragment>
        ))}
      </dl>
      <Button size="sm" variant="secondary" onClick={onClose} className="no-print">
        Close
      </Button>
    </section>
  )
}

// Req 31-34, 49: a student's processed standard schedule (the published template of their study group, Req 30),
// their registered courses with each one's assigned slots, and, for normal students, the groups they could swap
// into (same term, exactly the same courses). The page can be printed or saved as a PDF from the browser.
function MySchedulePage({ user, token, onSessionExpired, active = true, refreshVersion = 0 }) {
  const isNormalStudent = user.role === 'normal_student'
  const [snapshot, setData] = useState({ status: 'loading' })
  // Known changes invalidate the saved schedule. Otherwise keep it visible during background revalidation.
  const data = snapshot.status === 'loaded' && snapshot.refreshVersion !== refreshVersion
    ? { status: 'loading' } : snapshot
  const [attempt, setAttempt] = useState(0)
  const [selectedCode, setSelectedCode] = useState(null)
  const headingRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    Promise.all([
      getWeeklySchedule(token),
      getRegisteredCourses(token),
      isNormalStudent ? getEligibleSwapGroups(token) : Promise.resolve({ eligibleGroups: [] }),
    ])
      .then(([week, registered, swaps]) => {
        if (!cancelled) setData({ status: 'loaded', week, registered, groups: swaps.eligibleGroups, refreshVersion })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setData({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, isNormalStudent, onSessionExpired, attempt, active, refreshVersion])

  const retry = () => {
    setData({ status: 'loading' })
    setAttempt((value) => value + 1)
  }

  const { week, registered, groups } = data
  const selected = registered?.courses.find((course) => course.code === selectedCode)

  return (
    <main className="page page-top">
      <Card wide className="card-catalogue schedule-print">
        <div className="page-heading">
          <h1 ref={headingRef} tabIndex={-1}>
            My schedule
          </h1>
          {data.status === 'loaded' && week.canPrint && (
            <div className="page-actions no-print">
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                Print or save as PDF
              </Button>
            </div>
          )}
        </div>

        {data.status === 'loading' && <Skeleton />}
        {data.status === 'error' && (
          <>
            <Alert tone="error">{data.message}</Alert>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </>
        )}

        {data.status === 'loaded' && !week.term && (
          <Alert tone="info">
            {isNormalStudent
              ? "You haven't been assigned to a study group yet. Your schedule appears here once the Coordinator assigns you."
              : 'Your schedule appears here once your Advisor marks it ready for your review.'}
          </Alert>
        )}

        {data.status === 'loaded' && week.term && (
          <>
            <p className="subtitle">
              {scheduleSummary(week)}
            </p>
            {week.bachelorProject && <p><strong>Bachelor Project:</strong> {week.bachelorProject.season}</p>}

            <h2 className="section-heading">Weekly schedule</h2>
            <WeekCalendar slots={week.schedule.slots} />

            <h2 className="section-heading">Registered courses</h2>
            <p>
              {registered.courses.length} course{registered.courses.length === 1 ? '' : 's'},{' '}
              {registered.totalCreditHours} credit hours in total.
            </p>
            <div className="account-table-wrap">
              <table className="course-table">
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Credit hours</th>
                    <th>
                      <span className="visually-hidden">Slots</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {registered.courses.map((course) => (
                    <tr key={course.code}>
                      <th scope="row">
                        {course.code} {course.name}
                      </th>
                      <td>{course.creditHours}</td>
                      <td className="course-table-actions no-print">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setSelectedCode(course.code)}
                          aria-label={`View the slots of ${course.code}`}
                        >
                          View slots
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {selected && <CourseSlots course={selected} onClose={() => setSelectedCode(null)} />}

            {isNormalStudent && (
              <div className="no-print">
                <h2 className="section-heading">Groups you could swap into</h2>
                {groups.length === 0 ? (
                  <p className="subtitle">No other group in {week.term} has exactly your courses.</p>
                ) : (
                  groups.map((group) => (
                    <section key={group.id} className="schedule-swap-group" aria-label={`Group ${group.group.studyGroup}`}>
                      <h3>{groupText(group.group)}</h3>
                      <div className="account-table-wrap">
                        <table className="course-table">
                          <thead>
                            <tr>
                              <th>Course</th>
                              {SLOT_TYPES.map((type) => (
                                <th key={type}>{TYPE_LABELS[type]}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {group.courses.map((course) => (
                              <tr key={course.code}>
                                <th scope="row">{course.code}</th>
                                {SLOT_TYPES.map((type) => (
                                  <td key={type}>{course[type] ? slotText(course[type]) : '—'}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </Card>
    </main>
  )
}

export default MySchedulePage
