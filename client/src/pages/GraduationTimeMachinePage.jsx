import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getTimeMachine, getTranscriptStudents } from '../api/advisingStudentApi'
import { initials } from '../utils/initials'
import { useDragScroll } from '../utils/useDragScroll'
import {
  COLUMN_LIMIT,
  canFail,
  dependantsOf,
  foldColumn,
  estimateGraduation,
  mapStatuses,
  passTermOf,
  prerequisitesOf,
  termText,
  termsLater,
} from '../utils/timeMachine'
import GuidedTour from '../components/GuidedTour'
import { hasSeenTour } from '../utils/guidedTour'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { SearchField } from '../components/SearchControls'
import './AcademicRecordsPage.css'
import './GraduationTimeMachinePage.css'

const STATUS_LABELS = {
  completed: 'Completed',
  current: 'Taking now',
  available: 'Available',
  locked: 'Locked',
  failed: 'Failed',
}

const LEGEND = [
  ['completed', 'Completed'],
  ['current', 'Taking now'],
  ['available', 'Available next'],
  ['locked', 'Locked: a prerequisite is missing'],
  ['failed', 'Failed'],
  ['affected', 'Hit by a what-if'],
]

const TOUR_ID = 'graduation-time-machine'

// The guided tour, one part of the page at a time. `you` is the student when they open their own record.
const recordTour = (isStudent) => [
  {
    target: '.tm-finish-main',
    title: isStudent ? 'Your graduation date' : 'The graduation date',
    body: isStudent
      ? 'This is when you are expected to graduate if you pass everything from now on.'
      : 'This is when the student is expected to graduate if they pass everything from now on.',
  },
  {
    target: '.tm-legend',
    title: 'Read the colours',
    body: 'Green is passed, blue is being taken now, violet can be taken next, grey dashed is locked by a missing prerequisite, and red is failed.',
  },
  {
    target: '.tm-map-scroll',
    title: 'The prerequisite map',
    body: 'Every course of the major, by semester. Point at a course to light up what it needs and what it unlocks. Hold the mouse and drag the map sideways to see later semesters.',
    placement: 'above',
  },
  {
    target: '.tm-course:not(.is-completed) .tm-fail',
    title: 'Try “I fail this”',
    body: 'Press it on any course that is not passed yet. The courses that need it turn red and the date moves. You can fail several at once.',
    placement: 'right',
  },
  {
    target: '.tm-finish-side',
    title: 'See what it costs',
    body: 'After a what-if, the old date is crossed out and the new one says how many terms later. Remove one course with ×, or press Reset to go back to the real record.',
  },
  {
    target: '.tm-terms',
    title: 'Term by term',
    body: 'The estimate, placed term by term within the credit-hour limit. Nothing you try here is ever saved.',
    placement: 'above',
  },
]

const SEARCH_TOUR = [
  {
    target: '.tm-page .records-student-lookup',
    title: 'Pick a student first',
    body: 'Search by student ID, name or GUC email. Their map and graduation estimate open below, and the tour shows you around them.',
  },
]

function TourIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6" />
      <path d="M12 17h.01" />
    </svg>
  )
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// Advisors and Coordinators pick the advising student first; an Advising Student always sees their own record.
function StudentPicker({ token, selectedId, onSelect, onSessionExpired }) {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState(null)
  const [searching, setSearching] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const query = search.trim()
    setSearching(true)
    setResult(null)
    try {
      const { students = [] } = await getTranscriptStudents(token, query)
      setResult({ query, students })
      if (students.length === 1) onSelect(students[0].id)
    } catch (err) {
      if (err.status === 401) onSessionExpired?.(err.message)
      else setResult({ query, error: err.message })
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="records-student-lookup">
      <form className="search-toolbar" role="search" onSubmit={submit}>
        <SearchField
          id="time-machine-search"
          label="Search advising students"
          placeholder="Student ID, full name or GUC email"
          hint="Search by student ID (e.g. 58-1001), name or GUC email. A single match opens automatically."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button type="submit" loading={searching} loadingText="Searching…">
          Search
        </Button>
      </form>
      {result?.error && <Alert tone="error">{result.error}</Alert>}
      {result && !result.error && (
        <p className="records-search-status" role="status">
          {result.students.length === 0
            ? `No advising students found${result.query ? ` for “${result.query}”` : ''}.`
            : `${plural(result.students.length, 'student')} found.${result.students.length > 1 ? ' Choose one below.' : ''}`}
        </p>
      )}
      {result?.students?.length > 1 && (
        <ul className="records-search-results" aria-label="Matching advising students">
          {result.students.slice(0, 20).map((item) => (
            <li key={item.id}>
              <Button
                variant="secondary"
                aria-label={`Open the Time Machine for ${item.fullName} (${item.studentId || 'No student ID'})`}
                aria-pressed={selectedId === item.id}
                onClick={() => onSelect(item.id)}
              >
                <span className="records-result-avatar" aria-hidden="true">
                  {initials(item.fullName)}
                </span>
                <span className="records-result-identity">
                  <strong>{item.fullName}</strong>
                  <span>{[item.studentId, item.email].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="records-result-action">{selectedId === item.id ? 'Selected' : 'Open →'}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Lines from each prerequisite to the course that needs it, for the courses in `chain`. Positions are measured
// from the cards after layout, relative to the map's inner grid.
function useLinks(gridRef, courses, chain) {
  const [links, setLinks] = useState([])

  useEffect(() => {
    const grid = gridRef.current
    if (!grid || !chain) return undefined
    let frame = requestAnimationFrame(function measure() {
      const box = grid.getBoundingClientRect()
      const at = (id) => grid.querySelector(`[data-course="${id}"]`)?.getBoundingClientRect()
      const next = []
      for (const course of courses) {
        if (!chain.has(course.id)) continue
        for (const prerequisite of course.prerequisites) {
          if (!chain.has(prerequisite)) continue
          const from = at(prerequisite)
          const to = at(course.id)
          if (!from || !to) continue
          next.push({
            key: `${prerequisite}-${course.id}`,
            x1: from.right - box.left,
            y1: from.top + from.height / 2 - box.top,
            x2: to.left - box.left,
            y2: to.top + to.height / 2 - box.top,
          })
        }
      }
      setLinks(next)
      frame = null
    })
    return () => frame && cancelAnimationFrame(frame)
  }, [gridRef, courses, chain])

  return chain ? links : []
}

function CourseCard({ course, status, affected, failing, focused, dimmed, before, after, estimateStuck, onFocus, onToggle }) {
  const delayed = Boolean(before && after) && after.index > before.index
  return (
    <li
      className={[
        'tm-course',
        `is-${status}`,
        affected ? 'is-affected' : '',
        failing ? 'is-what-if' : '',
        focused ? 'is-focused' : '',
        dimmed ? 'is-dimmed' : '',
      ].filter(Boolean).join(' ')}
      data-course={course.id}
      // While the map is being dragged, passing over a card does not light up its chain.
      onMouseEnter={(event) => !event.buttons && onFocus(course.id)}
      onMouseLeave={() => onFocus(null)}
    >
      <button
        type="button"
        className="tm-course-main"
        onFocus={() => onFocus(course.id)}
        onBlur={() => onFocus(null)}
        aria-label={`${course.code} ${course.name}: ${STATUS_LABELS[status]}${affected ? ', hit by a what-if' : ''}. Show its prerequisite chain.`}
      >
        <span className="tm-course-top">
          <strong>{course.code}</strong>
          <span className="tm-course-hours">{course.creditHours} h</span>
        </span>
        <span className="tm-course-name">{course.name}</span>
        <span className="tm-course-status">
          {failing && status !== 'failed' ? 'What-if: fails once' : STATUS_LABELS[status]}
          {course.grade && status === 'completed' ? ` · ${course.grade}` : ''}
        </span>
        {status !== 'completed' && status !== 'current' && (
          <span className={`tm-course-when${delayed ? ' is-late' : ''}`}>
            {!after
              ? estimateStuck ? 'Cannot be placed' : course.type === 'elective' ? 'Not picked in the estimate' : ''
              : delayed
                ? <>Passes <s>{before.label}</s> {after.label}</>
                : `Passes ${after.label}`}
          </span>
        )}
      </button>
      {canFail(course) && (
        <button
          type="button"
          className={`tm-fail${failing ? ' is-on' : ''}`}
          aria-pressed={failing}
          onClick={() => onToggle(course.id)}
        >
          {failing ? 'Undo' : 'I fail this'}
        </button>
      )}
    </li>
  )
}

function TimeMachine({ data }) {
  const [whatIf, setWhatIf] = useState(() => new Set())
  const [focus, setFocus] = useState(null)
  // Map columns opened with "Show more", by column key.
  const [unfolded, setUnfolded] = useState(() => new Set())
  const toggleColumn = (key) =>
    setUnfolded((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const gridRef = useRef(null)
  const scrollRef = useRef(null)
  useDragScroll(scrollRef)
  const { courses } = data

  const { creditLimit, currentTerm, electivesRequired } = data
  const baseline = useMemo(
    () => estimateGraduation({ courses, creditLimit, currentTerm, electivesRequired }),
    [courses, creditLimit, currentTerm, electivesRequired],
  )
  const scenario = useMemo(
    () => estimateGraduation({ courses, whatIf, creditLimit, currentTerm, electivesRequired }),
    [courses, whatIf, creditLimit, currentTerm, electivesRequired],
  )
  const statuses = useMemo(() => mapStatuses(courses, whatIf), [courses, whatIf])
  const affected = useMemo(() => dependantsOf(courses, whatIf), [courses, whatIf])
  const passBefore = useMemo(() => passTermOf(baseline), [baseline])
  const passAfter = useMemo(() => passTermOf(scenario), [scenario])

  const chain = useMemo(() => {
    if (!focus) return null
    const ids = new Set([focus, ...prerequisitesOf(courses, focus), ...dependantsOf(courses, new Set([focus]))])
    return ids
  }, [courses, focus])
  const links = useLinks(gridRef, courses, chain)

  const toggle = (id) =>
    setWhatIf((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const later = termsLater(baseline.finish, scenario.finish)
  const failedCourses = courses.filter((course) => whatIf.has(course.id))
  const columns = useMemo(() => {
    const groups = new Map()
    for (const course of courses) {
      const key = course.type === 'elective' ? 'electives' : course.semester ?? 'other'
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(course)
    }
    const order = [...groups.keys()].sort((a, b) => (a === 'electives') - (b === 'electives') || a - b)
    return order.map((key) => ({ key, courses: groups.get(key) }))
  }, [courses])

  const labelFor = (estimate, index) => (index === undefined ? undefined : { index, label: termText(estimate.terms[index]) })
  const cardTimes = (course) => ({
    before: labelFor(baseline, passBefore.get(course.id)),
    after: labelFor(scenario, passAfter.get(course.id)),
  })
  const counts = [...statuses.values()].reduce((all, status) => ({ ...all, [status]: (all[status] ?? 0) + 1 }), {})

  return (
    <>
      <section className={`tm-finish${whatIf.size ? ' is-scenario' : ''}${later > 0 ? ' is-late' : ''}`} aria-live="polite">
        <div className="tm-finish-main">
          <p className="tm-eyebrow">{whatIf.size ? 'Estimated graduation, in this what-if' : 'Estimated graduation'}</p>
          <p className="tm-finish-term">
            {whatIf.size > 0 && later !== 0 && baseline.finish && (
              <>
                <s className="tm-finish-before">{termText(baseline.finish)}</s>
                <span className="tm-arrow" aria-hidden="true">→</span>
              </>
            )}
            <strong>{scenario.finish ? termText(scenario.finish) : 'Cannot be estimated'}</strong>
            {whatIf.size > 0 && later !== null && (
              <span className={`tm-change${later > 0 ? ' is-late' : ''}`}>
                {later > 0 ? `+${plural(later, 'term')} later` : 'No delay'}
              </span>
            )}
          </p>
          {scenario.stuck.length > 0 && (
            <p className="tm-note">These can never be placed with the current rules: {scenario.stuck.join(', ')}.</p>
          )}
          <p className="tm-note">
            An estimate: {scenario.terms.length ? plural(scenario.terms.length, 'more term') : 'no more terms'}, up to{' '}
            {data.creditLimit} credit hours each{data.creditLimitKnown ? '' : ' (the student’s allowance is unknown, so the 34-hour ceiling is used)'},
            following prerequisites and the seasons each course is offered in. Nothing here is saved.
          </p>
        </div>
        <div className="tm-finish-side">
          {failedCourses.length > 0 ? (
            <>
              <p className="tm-eyebrow">What-if</p>
              <ul className="tm-scenario" aria-label="Courses failed in this what-if">
                {failedCourses.map((course) => (
                  <li key={course.id}>
                    <span>{course.code} fails</span>
                    <button type="button" onClick={() => toggle(course.id)} aria-label={`Remove ${course.code} from the what-if`}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <p className="tm-note">{plural(affected.size, 'course')} that need{affected.size === 1 ? 's' : ''} {failedCourses.length === 1 ? 'it' : 'them'} {affected.size === 1 ? 'is' : 'are'} highlighted.</p>
              <Button variant="secondary" onClick={() => setWhatIf(new Set())}>
                Reset to the real record
              </Button>
            </>
          ) : (
            <p className="tm-hint">
              Press <strong>I fail this</strong> on any course that is not passed yet to see what it would cost. Point at a
              course to see its prerequisite chain.
            </p>
          )}
        </div>
      </section>

      <section className="tm-map" aria-labelledby="tm-map-title">
        <div className="tm-map-head">
          <h2 id="tm-map-title">Prerequisite map</h2>
          <ul className="tm-legend" aria-label="Legend">
            {LEGEND.map(([key, label]) => (
              <li key={key} className={`is-${key}`}>
                <span aria-hidden="true" />
                {label}
                {counts[key] !== undefined && <small>{counts[key]}</small>}
                {key === 'affected' && affected.size > 0 && <small>{affected.size}</small>}
              </li>
            ))}
          </ul>
        </div>
        <p className="tm-drag-hint">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12" />
            <path d="M11 11.5v-2a1.5 1.5 0 0 1 3 0V12" />
            <path d="M14 10.5a1.5 1.5 0 0 1 3 0V12" />
            <path d="M17 11.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L4.3 15a1.5 1.5 0 0 1 2.5-1.7L8 15" />
          </svg>
          Hold and drag the map to move left and right.
        </p>
        <div className="tm-map-scroll" ref={scrollRef}>
          <div className="tm-grid" ref={gridRef}>
            <svg className="tm-links" aria-hidden="true">
              {links.map((link) => {
                const middle = (link.x1 + link.x2) / 2
                return (
                  <path
                    key={link.key}
                    d={`M${link.x1},${link.y1} C${middle},${link.y1} ${middle},${link.y2} ${link.x2},${link.y2}`}
                  />
                )
              })}
            </svg>
            {columns.map((column) => {
              const open = unfolded.has(column.key)
              const { shown, hidden } = open
                ? { shown: column.courses, hidden: 0 }
                : foldColumn(column.courses, { statuses, whatIf, affected, picked: passAfter })
              const name = column.key === 'electives' ? 'electives' : `semester ${column.key} courses`
              return (
              <section key={column.key} className="tm-column" aria-label={column.key === 'electives' ? 'Electives' : `Semester ${column.key}`}>
                <h3>
                  {column.key === 'electives' ? (
                    <>Electives <small>{data.electivesRequired} needed</small></>
                  ) : column.key === 'other' ? 'Other' : `Semester ${column.key}`}
                </h3>
                <ul>
                  {shown.map((course) => {
                    const { before, after } = cardTimes(course)
                    return (
                      <CourseCard
                        key={course.id}
                        course={course}
                        status={statuses.get(course.id)}
                        affected={affected.has(course.id)}
                        failing={whatIf.has(course.id)}
                        focused={focus === course.id}
                        dimmed={Boolean(chain) && !chain.has(course.id)}
                        before={before}
                        after={after}
                        estimateStuck={scenario.stuck.includes(course.code)}
                        onFocus={setFocus}
                        onToggle={toggle}
                      />
                    )
                  })}
                </ul>
                {column.courses.length > COLUMN_LIMIT && (
                  <button
                    type="button"
                    className="tm-more"
                    aria-expanded={open}
                    aria-label={open ? `Show fewer ${name}` : `Show ${hidden} more ${name}`}
                    onClick={() => toggleColumn(column.key)}
                  >
                    {open ? 'Show fewer' : `Show ${hidden} more`}
                  </button>
                )}
              </section>
              )
            })}
          </div>
        </div>
      </section>

      <section className="tm-terms" aria-labelledby="tm-terms-title">
        <h2 id="tm-terms-title">Term by term{whatIf.size ? ', in this what-if' : ''}</h2>
        {scenario.terms.length === 0 ? (
          <p className="tm-note">Nothing left to take after {termText(data.currentTerm)}.</p>
        ) : (
          <ol className="tm-term-list">
            {scenario.terms.map((term) => (
              <li key={termText(term)} className={term.courses.length ? '' : 'is-empty'}>
                <p className="tm-term-name">
                  <strong>{termText(term)}</strong>
                  <span>
                    {term.hours} / {data.creditLimit} h
                  </span>
                </p>
                <span className="tm-term-bar" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, (term.hours / data.creditLimit) * 100)}%` }} />
                </span>
                {term.courses.length ? (
                  <ul>
                    {term.courses.map((course) => (
                      <li
                        key={course.id}
                        className={[
                          course.failsHere ? 'is-fails' : '',
                          affected.has(course.id) || whatIf.has(course.id) ? 'is-affected' : '',
                        ].filter(Boolean).join(' ')}
                      >
                        {course.code}
                        {course.failsHere && <small> fails, retaken later</small>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="tm-note">Nothing can be taken: waiting for prerequisites or the right season.</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  )
}

function GraduationTimeMachinePage({ user, token, onSessionExpired }) {
  const isStudent = user?.role === 'advising_student'
  const [selectedId, setSelectedId] = useState(isStudent ? user.id : '')
  const [state, setState] = useState(isStudent ? { status: 'loading' } : null)
  const [touring, setTouring] = useState(false)
  const launchRef = useRef(null)
  const closeTour = useCallback(() => {
    setTouring(false)
    launchRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!selectedId) return undefined
    let cancelled = false
    getTimeMachine(token, selectedId)
      .then((data) => {
        if (cancelled) return
        setState({ status: 'loaded', data })
        // The first time this user opens a record here, the tour starts by itself.
        if (!hasSeenTour(TOUR_ID, user?.id)) setTouring(true)
      })
      .catch((err) => {
        if (cancelled) return
        if (err.status === 401) onSessionExpired?.(err.message)
        else setState({ status: 'error', message: err.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, selectedId, onSessionExpired, user?.id])

  const select = (id) => {
    if (id === selectedId) return
    setSelectedId(id)
    setState({ status: 'loading' })
  }

  const student = state?.status === 'loaded' ? state.data.student : null

  return (
    <main className="page page-top stacked-page tm-page">
      <Card wide>
        <div className="tm-header">
          <h1>Graduation Time Machine</h1>
          <button ref={launchRef} type="button" className="tour-launch" onClick={() => setTouring(true)}>
            <TourIcon />
            Take the tour
          </button>
        </div>
        <p className="tm-intro">
          {isStudent
            ? 'See which courses each course unlocks, and what failing one would do to your graduation date.'
            : 'See which courses each course unlocks for a student, and what failing one would do to their graduation date.'}{' '}
          Nothing you try here changes any record.
        </p>
        {!isStudent && (
          <StudentPicker token={token} selectedId={selectedId} onSelect={select} onSessionExpired={onSessionExpired} />
        )}
      </Card>

      {state?.status === 'loading' && (
        <Card wide>
          <p role="status" className="tm-note">Loading the record…</p>
        </Card>
      )}
      {state?.status === 'error' && (
        <Card wide>
          <Alert tone="error">{state.message}</Alert>
        </Card>
      )}
      {student && (
        <Card wide className="tm-card">
          <div className="tm-student">
            <span className="records-result-avatar" aria-hidden="true">{initials(student.fullName)}</span>
            <div>
              <h2>{student.fullName}</h2>
              <p>
                {[student.studentId, student.major, student.currentSemester && `Semester ${student.currentSemester}`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          {state.data.courses.length === 0 ? (
            <Alert tone="info">This student has no major on their profile yet, so there is no curriculum to show.</Alert>
          ) : (
            <TimeMachine key={student.id} data={state.data} />
          )}
        </Card>
      )}
      <GuidedTour
        tourId={TOUR_ID}
        userId={user?.id}
        steps={student ? recordTour(isStudent) : isStudent ? [] : SEARCH_TOUR}
        open={touring}
        onClose={closeTour}
      />
    </main>
  )
}

export default GraduationTimeMachinePage
