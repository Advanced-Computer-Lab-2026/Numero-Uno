import { useEffect, useState } from 'react'
import { getHomeStatus, getTodaysClasses } from '../api/homeStatusApi'
import NavIcon from '../components/NavIcon'
import { NAV_GROUPS, homeShortcuts, pageLabel, pageSection } from '../components/navItems'
import Badge from '../components/ui/Badge'
import { isStudentRole, roleLabel } from '../utils/roles'

const today = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const greeting = () => {
  const hour = new Date().getHours()
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

// What the role badge means, said next to it.
const ROLE_MEANING = {
  normal_student: 'Your timetable comes from your study group. You can swap tutorial or lab groups and sync it to your calendar.',
  advising_student: 'Your advisor builds your schedule and requests extra hours. You review approved requests, choose how to settle them and request slot changes.',
  advisor: 'You build schedules, extra-hours requests and graduation plans for the advising students assigned to you.',
  coordinator: "You review advisors' schedules and decide on the students' requests.",
  administrator: 'You set up academic terms, courses and offerings, and manage user accounts.',
}

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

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

// A student's classes today, or when the next one is. Opens My schedule.
function TodayPanel({ classes, onNavigate }) {
  let body
  if (classes === null) body = <p className="home-panel-note" role="status">Loading today&apos;s classes...</p>
  else if (classes.failed) body = <p className="home-panel-note">Today&apos;s classes could not be loaded. My schedule has the full week.</p>
  else if (!classes.hasSchedule) body = <p className="home-panel-note">Your schedule isn&apos;t published yet. It appears here once it is.</p>
  else if (classes.today.length > 0) {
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
        {classes.next && <> Next: <strong>{classes.next.slot.courseCode}</strong> on {classes.next.day} at {classes.next.slot.startTime}.</>}
      </p>
    )
  }
  return (
    <section className="home-panel home-today" aria-labelledby="home-today-heading">
      <div className="home-panel-head">
        <h2 id="home-today-heading">Today&apos;s classes</h2>
        <button type="button" className="home-panel-link" onClick={() => onNavigate('my-schedule')}>Full week →</button>
      </div>
      {body}
    </section>
  )
}

// Landing page after login: who is signed in and what their role means; for students, today's classes; what is
// waiting for this user right now; then this role's main pages in the same sections, with the same names, as the
// sidebar, each saying what it is for.
function HomePage({ user, token, unreadCount, onNavigate }) {
  const shortcuts = homeShortcuts(user.role)
  const student = isStudentRole(user.role)
  const key = `${token}:${user.role}`
  const status = useLoaded(() => getHomeStatus(token, user.role), {}, key) // { [page]: { text, needsAction } }
  const classes = useLoaded(
    () => (student ? getTodaysClasses(token) : Promise.resolve(null)), { failed: true }, key,
  )

  const groups = NAV_GROUPS
    .map((group) => ({ ...group, cards: shortcuts.filter((item) => item.group === group.id) }))
    .filter((group) => group.cards.length > 0)

  const attention = [
    ...(unreadCount > 0 ? [{ page: 'notifications', text: `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` }] : []),
    ...Object.entries(status ?? {})
      .filter(([, figure]) => figure.needsAction)
      .map(([page, figure]) => ({ page, text: figure.text })),
  ]
  const checking = status === null || unreadCount === null
  const caughtUp = !checking && attention.length === 0

  return (
    <main className="page page-top home-page">
      <section className="home-hero">
        <p className="home-date">{greeting()} · {today()}</p>
        <h1>Welcome, {user.fullName}</h1>
        <p className="home-role">
          <Badge tone="accent">{roleLabel(user.role)}</Badge>
          <span>{ROLE_MEANING[user.role] ?? 'Choose a page from the menu to get started.'}</span>
        </p>
      </section>

      <div className={`home-panels${student ? ' has-today' : ''}`}>
        {student && <TodayPanel classes={classes} onNavigate={onNavigate} />}

        <section className={`home-panel home-attention${caughtUp ? ' is-clear' : ''}`} aria-labelledby="home-attention-heading">
          <h2 id="home-attention-heading">Needs your attention</h2>
          {attention.length > 0 ? (
            <ul className="home-attention-list">
              {attention.map(({ page, text }) => (
                <li key={page}>
                  <button type="button" className="home-attention-item" data-section={pageSection(page)} onClick={() => onNavigate(page)}>
                    <span className="home-shortcut-icon" aria-hidden="true"><NavIcon name={page} /></span>
                    <span className="home-attention-text">
                      <strong>{text}</strong>
                      <span>{pageLabel(page)}</span>
                    </span>
                    <span className="home-shortcut-arrow" aria-hidden="true">→</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="home-panel-note" role="status">
              {checking ? 'Checking for anything waiting for you...' : (
                <><span className="home-clear-mark" aria-hidden="true">✓</span>You&apos;re all caught up. Nothing is waiting for you.</>
              )}
            </p>
          )}
        </section>
      </div>

      {groups.length > 0 && (
        <section className="home-shortcuts" aria-labelledby="home-shortcuts-heading">
          <h2 id="home-shortcuts-heading">Start here</h2>
          <p className="home-shortcuts-hint">Your main pages and what each one is for, in the same sections as the menu.</p>
          <div className="home-shortcut-groups">
            {groups.map(({ id, label, cards }) => (
              // Each section spans its label's row and one row per card, sharing the rows of the sections beside
              // it (CSS subgrid), so cards side by side are the same height.
              <div key={id} className="home-shortcut-group" data-section={id} role="group" aria-labelledby={`home-group-${id}`}
                style={{ '--rows': cards.length + 1 }}>
                <h3 id={`home-group-${id}`} className="home-group-label">{label}</h3>
                <ul className="home-shortcut-list">
                  {cards.map(({ page, label: title, description }) => (
                    <li key={page}>
                      <button type="button" className="home-shortcut" onClick={() => onNavigate(page)}>
                        <span className="home-shortcut-icon" aria-hidden="true">
                          <NavIcon name={page} />
                        </span>
                        <span className="home-shortcut-text">
                          <span className="home-shortcut-title">{title}</span>
                          <span className="home-shortcut-description">{description}</span>
                          {status?.[page] && (
                            <span className={`home-shortcut-status${status[page].needsAction ? ' is-action' : ''}`}>
                              {status[page].text}
                            </span>
                          )}
                        </span>
                        <span className="home-shortcut-arrow" aria-hidden="true">→</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  )
}

export default HomePage
