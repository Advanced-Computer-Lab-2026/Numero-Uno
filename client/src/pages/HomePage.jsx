import { useEffect, useState } from 'react'
import { getHomeStatus, getTodaysClasses } from '../api/homeStatusApi'
import NavIcon from '../components/NavIcon'
import { canOpenPage, pageLabel, pageSection } from '../components/navItems'
import { readRecentPages } from '../utils/recentPages'
import { isStudentRole } from '../utils/roles'

const longDate = (date) =>
  date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const greeting = (date) => {
  const hour = date.getHours()
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

// "today", "tomorrow", "in 5 days", or the date itself once it is more than two weeks away.
function whenLabel(at, now) {
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(at) - startOfDay(now)) / (24 * 60 * 60 * 1000))
  if (days <= 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days <= 14) return `In ${days} days`
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }
const RECENT_COUNT = 3

// Runs `load` once for this user and returns its result, null while it runs, or `fallback` if it fails.
function useLoaded(load, fallback, key) {
  const [value, setValue] = useState(null)
  useEffect(() => {
    let cancelled = false
    load().then(
      (result) => { if (!cancelled) setValue(result) },
      () => { if (!cancelled) setValue(fallback) },
    )
    return () => { cancelled = true }
    // `load` is a fresh arrow each render; `key` says when it really changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return value
}

// One row that opens a page: its icon in the page's section colour, the text, and an arrow.
function PageRow({ page, onNavigate, children, className = '' }) {
  return (
    <button type="button" className={`home-row ${className}`} data-section={pageSection(page)} onClick={() => onNavigate(page)}>
      <span className="home-row-icon" aria-hidden="true"><NavIcon name={page} /></span>
      <span className="home-row-text">{children}</span>
      <span className="home-row-arrow" aria-hidden="true">→</span>
    </button>
  )
}

// Now: a student's classes today, or when the next one is. Before the schedule exists it says who it is waiting on.
function TodayPanel({ classes, role, onNavigate }) {
  let body
  if (classes === null) body = <p className="home-panel-note" role="status">Loading today&apos;s classes...</p>
  else if (classes.failed) body = <p className="home-panel-note">Today&apos;s classes could not be loaded. My schedule has the full week.</p>
  else if (!classes.hasSchedule) {
    body = role === 'advising_student' ? (
      <>
        <p className="home-panel-note">Your advisor is still building your schedule. It appears here once it is published.</p>
        <button type="button" className="home-panel-link" onClick={() => onNavigate('scheduling-preferences')}>
          Tell your advisor which days and times suit you →
        </button>
      </>
    ) : <p className="home-panel-note">Your timetable isn&apos;t published yet. It appears here once it is.</p>
  } else if (classes.today.length > 0) {
    body = (
      <ol className="home-today-list">
        {classes.today.map((slot) => (
          <li key={`${slot.courseCode}-${slot.type}-${slot.startTime}`}>
            <span className="home-today-time">{slot.startTime}–{slot.endTime}</span>
            <span className="home-today-course">
              <strong>{slot.courseCode}</strong> {slot.courseName}
              <span className="home-today-meta">{TYPE_LABELS[slot.type] ?? slot.type} {slot.groupNumber} · {slot.room}</span>
            </span>
          </li>
        ))}
      </ol>
    )
  } else {
    body = (
      <p className="home-panel-note">
        No classes today.
        {classes.next && <> Next: <strong>{classes.next.slot.courseCode}</strong> on {classes.next.day} at {classes.next.slot.startTime}{classes.next.slot.room ? `, ${classes.next.slot.room}` : ''}.</>}
      </p>
    )
  }
  return (
    <section className="home-panel home-today" aria-labelledby="home-today-heading">
      <div className="home-panel-head">
        <h2 id="home-today-heading">Today&apos;s classes</h2>
        {classes?.hasSchedule && (
          <button type="button" className="home-panel-link" onClick={() => onNavigate('my-schedule')}>Full week →</button>
        )}
      </div>
      {body}
    </section>
  )
}

// Home answers three questions the menu can't: what is waiting for this user, what is happening now (students' classes)
// and what is due soon, plus a few figures worth knowing and the pages they were last on. Links to every page stay in
// the sidebar, so Home does not repeat them.
function HomePage({ user, token, unreadCount, onNavigate }) {
  const [now] = useState(() => new Date())
  const student = isStudentRole(user.role)
  const key = `${token}:${user.role}`
  const status = useLoaded(() => getHomeStatus(token, user.role, { userId: user.id, now }), { waiting: [], upcoming: [], facts: [] }, key)
  const classes = useLoaded(() => (student ? getTodaysClasses(token) : Promise.resolve(null)), { failed: true }, key)
  const [recent] = useState(() => readRecentPages().filter((page) => canOpenPage(page, user.role)).slice(0, RECENT_COUNT))

  const waiting = [
    ...(unreadCount > 0 ? [{ page: 'notifications', text: `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` }] : []),
    ...(status?.waiting ?? []),
  ]
  const checking = status === null || unreadCount === null
  const caughtUp = !checking && waiting.length === 0

  const upcoming = status?.upcoming ?? []
  const facts = status?.facts ?? []
  const hasAside = upcoming.length > 0 || recent.length > 0

  // Fixed places, so every role's Home reads the same way: the figures in one row across the top; then a main column
  // with what needs doing (and, for students, today's classes); and a narrower side column with what is due soon and
  // where they left off. On a phone it is one column in that same order.
  return (
    <main className="page page-top home-page">
      <header className="home-greeting">
        <p className="home-date">{greeting(now)} · {longDate(now)}</p>
        <h1>Welcome, {user.fullName}</h1>
      </header>

      {facts.length > 0 && (
        <section className="home-stats" aria-labelledby="home-stats-heading">
          <h2 id="home-stats-heading" className="visually-hidden">At a glance</h2>
          <ul>
            {facts.map(({ page, label, value, detail }) => (
              <li key={`${page}-${label}`}>
                <button type="button" className="home-stat" data-section={pageSection(page)} onClick={() => onNavigate(page)}>
                  <span className="home-stat-label">{label}</span>
                  <span className="home-stat-value">{value}</span>
                  {detail && <span className="home-stat-detail">{detail}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={`home-layout${hasAside ? ' has-aside' : ''}`}>
        <div className="home-main">
          <section className={`home-panel home-waiting${caughtUp ? ' is-clear' : ''}`} aria-labelledby="home-waiting-heading">
            <div className="home-panel-head">
              <h2 id="home-waiting-heading">Waiting for you</h2>
              {waiting.length > 0 && <span className="home-count" aria-hidden="true">{waiting.length}</span>}
            </div>
            {waiting.length > 0 ? (
              <ul className="home-list">
                {waiting.map(({ page, text }) => (
                  <li key={`${page}-${text}`}>
                    <PageRow page={page} onNavigate={onNavigate} className="is-action">
                      <strong>{text}</strong>
                      <span>{pageLabel(page)}</span>
                    </PageRow>
                  </li>
                ))}
                {checking && <li className="home-panel-note" role="status">Checking for more...</li>}
              </ul>
            ) : (
              <p className="home-panel-note" role="status">
                {checking ? 'Checking for anything waiting for you...' : (
                  <><span className="home-clear-mark" aria-hidden="true">✓</span>You&apos;re all caught up.</>
                )}
              </p>
            )}
          </section>

          {student && <TodayPanel classes={classes} role={user.role} onNavigate={onNavigate} />}
        </div>

        {hasAside && (
          <aside className="home-aside">
            {upcoming.length > 0 && (
              <section className="home-panel home-upcoming" aria-labelledby="home-upcoming-heading">
                <h2 id="home-upcoming-heading">Coming up</h2>
                <ul className="home-list">
                  {upcoming.map(({ page, text, at }) => (
                    <li key={`${page}-${text}`}>
                      <button type="button" className="home-row home-event" data-section={pageSection(page)} onClick={() => onNavigate(page)}>
                        <time className="home-date-chip" dateTime={at.toISOString()}>
                          <span className="home-date-chip-day">{at.getDate()}</span>
                          <span className="home-date-chip-month">{at.toLocaleDateString('en-GB', { month: 'short' })}</span>
                        </time>
                        <span className="home-row-text">
                          <span className="home-when">{whenLabel(at, now)}</span>
                          <strong>{text}</strong>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {recent.length > 0 && (
              <section className="home-panel home-recent" aria-labelledby="home-recent-heading">
                <h2 id="home-recent-heading">Continue where you left off</h2>
                <ul className="home-list">
                  {recent.map((page) => (
                    <li key={page}>
                      <PageRow page={page} onNavigate={onNavigate}><strong>{pageLabel(page)}</strong></PageRow>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        )}
      </div>
    </main>
  )
}

export default HomePage
