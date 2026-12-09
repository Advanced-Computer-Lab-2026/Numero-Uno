import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getTimeMachine } from '../api/advisingStudentApi'
import { initials } from '../utils/initials'
import { trackProgress, tracksFor } from '../utils/careerTracks'
import { estimateGraduation, mapStatuses, passTermOf, prerequisitesOf, termText, termsLater } from '../utils/timeMachine'
import { useDragScroll } from '../utils/useDragScroll'
import { usePrerequisiteLinks } from '../utils/usePrerequisiteLinks'
import { hasSeenTour } from '../utils/guidedTour'
import GuidedTour from '../components/GuidedTour'
import AdvisingStudentPicker from '../components/AdvisingStudentPicker'
import TourIcon from '../components/TourIcon'
import Alert from '../components/ui/Alert'
import Card from '../components/ui/Card'
import './AcademicRecordsPage.css'
import './GraduationTimeMachinePage.css'
import './CareerExplorerPage.css'

const TOUR_ID = 'career-explorer'

const STATUS_LABELS = {
  completed: 'Completed',
  current: 'Taking now',
  available: 'Available',
  locked: 'Locked',
  failed: 'Failed',
}

const STATE_LABELS = { completed: 'Done', current: 'Taking now', ready: 'Ready', failed: 'Retake', locked: 'Locked' }
const OPEN_STATES = new Set(['ready', 'completed', 'current'])

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

const recordTour = (isStudent) => [
  {
    target: '.ce-tracks',
    title: 'Pick a career track',
    body: `Each card is a direction ${isStudent ? 'you' : 'the student'} can take with the electives, like AI or Mobile. The one with the most electives open right now is picked first.`,
  },
  {
    target: '.ce-summary',
    title: 'What is open, what is locked',
    body: 'Every elective of the track: ready to take, being taken, done, or locked with the course it still needs.',
  },
  {
    target: '.ce-finish',
    title: 'What the track costs',
    body: 'The two electives the estimate would take for this track, and the graduation date with them next to the normal one.',
  },
  {
    target: '.ce-map',
    title: 'The path to the track',
    body: 'Only the track’s electives and the courses that lead to them, joined by their prerequisite lines. Drag sideways to see more. Nothing here is ever saved.',
    placement: 'above',
  },
]

const SEARCH_TOUR = [
  {
    target: '.ce-page .records-student-lookup',
    title: 'Pick a student first',
    body: 'Search by student ID, name or GUC email. Their career tracks open below, and the tour shows you around them.',
  },
]

function PathCard({ course, status, passes }) {
  return (
    <li className={`tm-course is-${status}`} data-course={course.id}>
      <div className="tm-course-main">
        <span className="tm-course-top">
          <strong>{course.code}</strong>
          <span className="tm-course-hours">{course.creditHours} h</span>
        </span>
        <span className="tm-course-name">{course.name}</span>
        <span className="tm-course-status">
          {STATUS_LABELS[status]}
          {course.grade && status === 'completed' ? ` · ${course.grade}` : ''}
        </span>
        {passes && <span className="tm-course-when">Passes {passes}</span>}
      </div>
    </li>
  )
}

// Picks the track with the most electives open now, so the page shows something useful straight away.
function bestTrack(tracks, courses, statuses) {
  let best = null
  for (const track of tracks) {
    const open = trackProgress(track, courses, statuses).filter((item) => OPEN_STATES.has(item.state)).length
    if (!best || open > best.open) best = { id: track.id, open }
  }
  return best?.id ?? null
}

function CareerExplorer({ data }) {
  const { courses, creditLimit, currentTerm, electivesRequired } = data
  const statuses = useMemo(() => mapStatuses(courses), [courses])
  const tracks = useMemo(() => tracksFor(courses), [courses])
  const [trackId, setTrackId] = useState(() => bestTrack(tracks, courses, statuses))
  const track = tracks.find((item) => item.id === trackId) ?? null
  const trackIds = useMemo(() => new Set(track?.courses.map((course) => course.id)), [track])

  const baseline = useMemo(
    () => estimateGraduation({ courses, creditLimit, currentTerm, electivesRequired }),
    [courses, creditLimit, currentTerm, electivesRequired],
  )
  const withTrack = useMemo(
    () => track && estimateGraduation({ courses, creditLimit, currentTerm, electivesRequired, preferredElectives: trackIds }),
    [courses, creditLimit, currentTerm, electivesRequired, track, trackIds],
  )
  const passes = useMemo(() => (withTrack ? passTermOf(withTrack) : new Map()), [withTrack])

  // The path: the track's electives and every course they need, by semester, with the electives last.
  const chain = useMemo(
    () => (track ? new Set([...trackIds].flatMap((id) => [id, ...prerequisitesOf(courses, id)])) : null),
    [courses, track, trackIds],
  )
  const columns = useMemo(() => {
    if (!chain) return []
    const groups = new Map()
    for (const course of courses) {
      if (!chain.has(course.id)) continue
      const key = trackIds.has(course.id) ? 'track' : course.semester ?? 'other'
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(course)
    }
    const rank = (key) => (key === 'track' ? 2 : key === 'other' ? 1 : 0)
    return [...groups.keys()]
      .sort((a, b) => rank(a) - rank(b) || a - b)
      .map((key) => ({ key, courses: groups.get(key) }))
  }, [courses, chain, trackIds])

  const scrollRef = useRef(null)
  const gridRef = useRef(null)
  useDragScroll(scrollRef)
  const links = usePrerequisiteLinks(gridRef, courses, chain)

  if (!tracks.length) {
    return <Alert tone="info">None of the career tracks has an elective in this major yet.</Alert>
  }

  const progress = track ? trackProgress(track, courses, statuses) : []
  const open = progress.filter((item) => OPEN_STATES.has(item.state)).length
  const picked = withTrack
    ? withTrack.terms.flatMap((term) => term.courses).filter((course) => trackIds.has(course.id) && !course.failsHere)
    : []
  const cost = withTrack ? termsLater(baseline.finish, withTrack.finish) : null
  const passLabel = (id) => (passes.has(id) ? termText(withTrack.terms[passes.get(id)]) : null)

  return (
    <>
      <section className="ce-tracks" aria-labelledby="ce-tracks-title">
        <h2 id="ce-tracks-title">Career tracks</h2>
        <ul className="ce-track-grid">
          {tracks.map((item) => {
            const ready = trackProgress(item, courses, statuses).filter((entry) => OPEN_STATES.has(entry.state)).length
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="ce-track"
                  aria-pressed={item.id === trackId}
                  onClick={() => setTrackId(item.id)}
                >
                  <strong>{item.name}</strong>
                  <span className="ce-track-blurb">{item.blurb}</span>
                  <span className="ce-track-count">
                    {ready} of {plural(item.courses.length, 'elective')} open
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      {track && (
        <>
          <div className="ce-columns" aria-live="polite">
            <section className="ce-summary" aria-labelledby="ce-summary-title">
              <p className="tm-eyebrow">{track.name}</p>
              <h2 id="ce-summary-title">
                {open} of {plural(track.courses.length, 'elective')} open now, being taken or done
              </h2>
              <ul className="tm-track-list">
                {progress.map(({ course, state, missing }) => (
                  <li key={course.id} className={`is-${state}`}>
                    <span className="tm-track-state">{STATE_LABELS[state]}</span>
                    <span>
                      <strong>{course.code}</strong> {course.name}
                      {state === 'locked' && missing.length > 0 && <small> needs {missing.join(', ')} first</small>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className={`ce-finish${cost > 0 ? ' is-late' : ''}`} aria-labelledby="ce-finish-title">
              <p className="tm-eyebrow" id="ce-finish-title">Graduation with this track</p>
              <p className="ce-finish-term">
                <strong>{withTrack?.finish ? termText(withTrack.finish) : 'Cannot be estimated'}</strong>
                {cost !== null && (
                  <span className={`tm-change${cost > 0 ? ' is-late' : ''}`}>
                    {cost > 0 ? `+${plural(cost, 'term')} later` : 'No delay'}
                  </span>
                )}
              </p>
              <p className="tm-note">
                Normal estimate: {baseline.finish ? termText(baseline.finish) : 'cannot be estimated'}.
              </p>
              <p className="ce-finish-picks">
                {picked.length > 0
                  ? `The estimate takes ${picked.map((course) => course.code).join(' and ')} for the ${plural(electivesRequired, 'required elective')}.`
                  : 'The required electives are already covered.'}
              </p>
            </section>
          </div>

          <section className="ce-map tm-map" aria-labelledby="ce-map-title">
            <h2 id="ce-map-title">The path to {track.name}</h2>
            <p className="tm-note">The track’s electives on the right; the courses they need lead to them.</p>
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
                  const name = column.key === 'track' ? 'Track electives' : column.key === 'other' ? 'Other' : `Semester ${column.key}`
                  return (
                    <section key={column.key} className="tm-column" aria-label={name}>
                      <h3>{name}</h3>
                      <ul>
                        {column.courses.map((course) => (
                          <PathCard
                            key={course.id}
                            course={course}
                            status={statuses.get(course.id)}
                            passes={passLabel(course.id)}
                          />
                        ))}
                      </ul>
                    </section>
                  )
                })}
              </div>
            </div>
          </section>
        </>
      )}
    </>
  )
}

function CareerExplorerPage({ user, token, onSessionExpired }) {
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
    <main className="page page-top stacked-page tm-page ce-page">
      <Card wide>
        <div className="tm-header">
          <h1>Career Explorer</h1>
          <button ref={launchRef} type="button" className="tour-launch" onClick={() => setTouring(true)}>
            <TourIcon />
            Take the tour
          </button>
        </div>
        <p className="tm-intro">
          {isStudent
            ? 'Pick where you want to go after graduating, and see which electives get you there, what you still need for them, and whether they change your graduation date.'
            : 'Pick a career track for a student, and see which electives lead there, what they still need for them, and whether it changes their graduation date.'}{' '}
          Nothing you try here is saved.
        </p>
        {!isStudent && (
          <AdvisingStudentPicker
            searchId="career-explorer-search"
            openLabel="Open the Career Explorer"
            token={token}
            selectedId={selectedId}
            onSelect={select}
            onSessionExpired={onSessionExpired}
          />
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
            <Alert tone="info">This student has no major on their profile yet, so there are no electives to show.</Alert>
          ) : (
            <CareerExplorer key={student.id} data={state.data} />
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

export default CareerExplorerPage
