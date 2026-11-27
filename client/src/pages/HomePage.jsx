import { useEffect, useState } from 'react'
import { getHomeStatus, getTodaysClasses } from '../api/homeStatusApi'
import NavIcon from '../components/NavIcon'
import { NAV_GROUPS, NAV_ITEMS, canOpenPage, pageLabel, pageSection } from '../components/navItems'
import { readRecentPages } from '../utils/recentPages'
import { isStudentRole, roleLabel } from '../utils/roles'

const longDate = (date) =>
  date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const greeting = (date) => {
  const hour = date.getHours()
  return hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening'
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
// Each kind of class borrows a section colour, so lectures, tutorials and labs are told apart at a glance.
const TYPE_SECTIONS = { lecture: 'schedule', tutorial: 'advising', lab: 'academics' }

// Whether a class today is over, under way, the next one, or later, from its "HH:MM" times.
function classStates(slots, now) {
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  let nextFound = false
  return slots.map((slot) => {
    if (slot.endTime <= clock) return 'past'
    if (slot.startTime <= clock) return 'now'
    if (nextFound) return 'later'
    nextFound = true
    return 'next'
  })
}

// The steps an advising student's schedule goes through before it is theirs; the first is where it is until published.
const SCHEDULE_STEPS = ['Your advisor builds it', 'You review it', 'It is published']
const RECENT_COUNT = 3

// A heading with its icon in a small badge. The icon is decorative, so the heading still reads as its text.
function PanelHeading({ id, icon, children }) {
  return (
    <h2 id={id} className="home-panel-title">
      <span className="home-panel-icon" aria-hidden="true"><NavIcon name={icon} /></span>
      {children}
    </h2>
  )
}

// The term in the banner: a ring filled as far as the term has gone (or a calendar while it has not started yet),
// then its name and the teaching week or when it starts.
const RING_RADIUS = 30
const RING_LENGTH = 2 * Math.PI * RING_RADIUS
function TermBadge({ term }) {
  const percent = term.progress === null ? null : Math.round(term.progress * 100)
  const ring = percent === null ? {} : {
    role: 'progressbar', 'aria-label': `How far through ${term.label}`,
    'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': percent,
  }
  return (
    <div className="home-term">
      <span className="home-term-ring" {...ring}>
        <svg viewBox="0 0 72 72" aria-hidden="true">
          <circle className="home-term-ring-track" cx="36" cy="36" r={RING_RADIUS} />
          {percent !== null && (
            <circle className="home-term-ring-fill" cx="36" cy="36" r={RING_RADIUS} strokeDasharray={RING_LENGTH}
              strokeDashoffset={RING_LENGTH * (1 - percent / 100)} style={{ '--ring-length': RING_LENGTH }} />
          )}
        </svg>
        <span className="home-term-ring-value" aria-hidden="true">{percent === null ? <NavIcon name="my-schedule" /> : `${percent}%`}</span>
      </span>
      <span className="home-term-text">
        <span className="home-term-label">{term.label}</span>
        <span className="home-term-phase">{term.phase}</span>
      </span>
    </div>
  )
}

// The sidebar sections this user has, in sidebar order, with how many of their pages each holds. Home's header band
// is one flat stripe per section, as wide as its share of pages: the same band every page has, here in all colours.
function sectionsOf(role) {
  const pages = NAV_ITEMS.filter((item) => !['start', 'account'].includes(item.group) && canOpenPage(item.page, role))
  return NAV_GROUPS.map((group) => ({ id: group.id, count: pages.filter((item) => item.group === group.id).length }))
    .filter((group) => group.count > 0)
}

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
function TodayPanel({ classes, role, now, onNavigate }) {
  let body
  if (classes === null) body = <p className="home-panel-note" role="status">Loading today&apos;s classes...</p>
  else if (classes.failed) body = <p className="home-panel-note">Today&apos;s classes could not be loaded. My schedule has the full week.</p>
  else if (!classes.hasSchedule) {
    body = role === 'advising_student' ? (
      <>
        <ol className="home-steps" aria-label="Your schedule's progress">
          {SCHEDULE_STEPS.map((step, index) => (
            <li key={step} className={index === 0 ? 'is-current' : ''} aria-current={index === 0 ? 'step' : undefined}>
              <span className="home-step-mark" aria-hidden="true">{index + 1}</span>{step}
            </li>
          ))}
        </ol>
        <p className="home-panel-note">Your advisor is still building your schedule. It appears here once it is published.</p>
        <button type="button" className="home-panel-link" onClick={() => onNavigate('scheduling-preferences')}>
          Tell your advisor which days and times suit you →
        </button>
      </>
    ) : <p className="home-panel-note">Your timetable isn&apos;t published yet. It appears here once it is.</p>
  } else if (classes.today.length > 0) {
    const states = classStates(classes.today, now)
    body = (
      <ol className="home-timeline">
        {classes.today.map((slot, index) => (
          <li key={`${slot.courseCode}-${slot.type}-${slot.startTime}`} className={`home-class is-${states[index]}`}
            data-section={TYPE_SECTIONS[slot.type] ?? 'schedule'}>
            <span className="home-today-time">{slot.startTime}–{slot.endTime}</span>
            <span className="home-class-dot" aria-hidden="true" />
            <span className="home-class-card">
              <span className="home-today-course">
                <span><strong>{slot.courseCode}</strong> {slot.courseName}</span>
                <span className="home-today-meta">{TYPE_LABELS[slot.type] ?? slot.type} {slot.groupNumber} · {slot.room}</span>
              </span>
              {states[index] === 'now' && <span className="home-class-badge">Now</span>}
              {states[index] === 'next' && <span className="home-class-badge is-next">Next</span>}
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
    <section className="home-panel home-today home-rise" style={{ '--rise': 3 }} aria-labelledby="home-today-heading">
      <div className="home-panel-head">
        <PanelHeading id="home-today-heading" icon="my-schedule">Today&apos;s classes</PanelHeading>
        {classes?.hasSchedule && (
          <button type="button" className="home-panel-link" onClick={() => onNavigate('my-schedule')}>Full week →</button>
        )}
      </div>
      {body}
    </section>
  )
}

// Home answers what the menu can't: where the term is, what is happening today (students' classes) and what is due
// soon, plus a few figures worth knowing and the pages they were last on. Links to every page stay in the sidebar, so
// Home does not repeat them, and unread notifications are on the bell.
function HomePage({ user, token, onNavigate }) {
  const [now] = useState(() => new Date())
  const student = isStudentRole(user.role)
  const key = `${token}:${user.role}`
  const status = useLoaded(() => getHomeStatus(token, user.role, { userId: user.id, now }), { upcoming: [], facts: [] }, key)
  const classes = useLoaded(() => (student ? getTodaysClasses(token) : Promise.resolve(null)), { failed: true }, key)
  const [recent] = useState(() => readRecentPages().filter((page) => canOpenPage(page, user.role)).slice(0, RECENT_COUNT))

  const upcoming = status?.upcoming ?? []
  const facts = status?.facts ?? []
  const term = status?.term ?? null
  const hasAside = upcoming.length > 0 || recent.length > 0
  const sections = sectionsOf(user.role)
  // Each block rises into place a beat after the one before it.
  const rise = (order) => ({ '--rise': order })

  // Fixed places, so every role's Home reads the same way: the banner, the figures in one row on its lower edge, then
  // for students today's classes beside a narrower column with what is due soon and where they left off. Staff have no
  // classes here, so their two panels sit side by side. On a phone it is one column in that same order.
  return (
    <main className="page page-top home-page">
      <header className="home-hero home-rise" style={rise(0)}>
        <span className="home-band" aria-hidden="true">
          {sections.map(({ id, count }) => <span key={id} data-section={id} style={{ flexGrow: count }} />)}
        </span>
        {/* Soft lights drifting behind the banner's text. */}
        <span className="home-glow" aria-hidden="true"><span /><span /><span /></span>
        <div className="home-greeting">
          <p className="home-eyebrow">Home · <span className="home-role">{roleLabel(user.role)}</span></p>
          <h1>Welcome, <span className="home-name">{user.fullName}</span></h1>
          <p className="home-date">{greeting(now)} · {longDate(now)}</p>
        </div>
        {term && <TermBadge term={term} />}
      </header>

      {status === null && (
        <div className="home-stats is-loading" aria-hidden="true">
          <ul>{[0, 1, 2].map((n) => <li key={n}><span className="home-stat home-skeleton" /></li>)}</ul>
        </div>
      )}

      {facts.length > 0 && (
        <section className="home-stats" aria-labelledby="home-stats-heading">
          <h2 id="home-stats-heading" className="visually-hidden">At a glance</h2>
          <ul>
            {facts.map(({ page, label, value, detail }, index) => (
              <li key={`${page}-${label}`} className="home-rise" style={rise(index + 1)}>
                <button type="button" className="home-stat" data-section={pageSection(page)} onClick={() => onNavigate(page)}>
                  <span className="home-stat-icon" aria-hidden="true"><NavIcon name={page} /></span>
                  <span className="home-stat-mark" aria-hidden="true"><NavIcon name={page} /></span>
                  <span className="home-stat-label">{label}</span>
                  <span className="home-stat-value">{value}</span>
                  {detail && <span className="home-stat-detail">{detail}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(student || hasAside) && (
        <div className={`home-layout${student && hasAside ? ' has-aside' : ''}`}>
          {student && (
            <div className="home-main">
              <TodayPanel classes={classes} role={user.role} now={now} onNavigate={onNavigate} />
            </div>
          )}

          {hasAside && (
            <aside className={`home-aside${student ? '' : ' is-row'}`}>
              {upcoming.length > 0 && (
                <section className="home-panel home-upcoming home-rise" style={rise(3)} aria-labelledby="home-upcoming-heading">
                  <PanelHeading id="home-upcoming-heading" icon="terms">Coming up</PanelHeading>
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
                <section className="home-panel home-recent home-rise" style={rise(4)} aria-labelledby="home-recent-heading">
                  <PanelHeading id="home-recent-heading" icon="schedule-activity">Continue where you left off</PanelHeading>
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
      )}
    </main>
  )
}

export default HomePage
