import { useEffect, useState } from 'react'
import { getHomeStatus } from '../api/homeStatusApi'
import NavIcon from '../components/NavIcon'
import { NAV_GROUPS, homeShortcuts, pageLabel } from '../components/navItems'
import Badge from '../components/ui/Badge'
import { roleLabel } from '../utils/roles'

const today = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

const greeting = () => {
  const hour = new Date().getHours()
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

// What the role badge means, said next to it.
const ROLE_MEANING = {
  normal_student: 'Your timetable comes from your study group. You can swap tutorial or lab groups and sync it to your calendar.',
  advising_student: 'Your advisor builds your schedule each term. You can ask for extra hours and slot changes, and pay from your wallet.',
  advisor: 'You build schedules, extra-hours requests and graduation plans for the advising students assigned to you.',
  coordinator: "You review advisors' schedules and decide on the students' requests.",
  administrator: 'You set up academic terms, courses and offerings, and manage user accounts.',
}

// Landing page after login: who is signed in and what their role means, what is waiting for them right now,
// then this role's most-used pages in the same sections, with the same names, as the sidebar.
function HomePage({ user, token, unreadCount, onNavigate }) {
  const shortcuts = homeShortcuts(user.role)
  const [status, setStatus] = useState(null) // { [page]: { text, needsAction } } once loaded

  useEffect(() => {
    let cancelled = false
    getHomeStatus(token, user.role).then(
      (figures) => { if (!cancelled) setStatus(figures) },
      () => { if (!cancelled) setStatus({}) },
    )
    return () => { cancelled = true }
  }, [token, user.role])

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

      <section className={`home-panel home-attention${caughtUp ? ' is-clear' : ''}`} aria-labelledby="home-attention-heading">
        <h2 id="home-attention-heading">Needs your attention</h2>
        {attention.length > 0 ? (
          <ul className="home-attention-list">
            {attention.map(({ page, text }) => (
              <li key={page}>
                <button type="button" className="home-attention-item" onClick={() => onNavigate(page)}>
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

      {groups.length > 0 && (
        <section className="home-shortcuts" aria-labelledby="home-shortcuts-heading">
          <h2 id="home-shortcuts-heading">Start here</h2>
          <p className="home-shortcuts-hint">Your main pages and what each one is for, in the same sections as the menu.</p>
          <div className="home-shortcut-groups">
            {groups.map(({ id, label, cards }) => (
              // Each section spans its label's row and one row per card, sharing the rows of the sections beside
              // it (CSS subgrid), so cards side by side are the same height.
              <div key={id} className="home-shortcut-group" role="group" aria-labelledby={`home-group-${id}`}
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
