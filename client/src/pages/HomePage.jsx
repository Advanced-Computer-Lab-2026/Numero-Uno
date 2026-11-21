import NavIcon from '../components/NavIcon'
import { homeShortcuts } from '../components/navItems'
import Badge from '../components/ui/Badge'
import { initials } from '../utils/initials'
import { roleLabel } from '../utils/roles'

const today = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

// What each role can do here, in one sentence under the greeting.
const ROLE_INTRO = {
  normal_student: 'See your timetable, swap tutorial or lab groups and sync your schedule to your calendar.',
  advising_student: 'See your schedule, settle extra-hours requests and follow your graduation plan.',
  advisor: "Build your advising students' schedules, request extra hours for them and write graduation plans.",
  coordinator: 'Review advising schedules, extra-hours requests and the student requests waiting for your decision.',
  administrator: 'Set up academic terms, the course catalogue and course offerings, and manage user accounts.',
}

// Landing page after login: a welcome panel with the signed-in account, then cards for the pages this role is
// most likely to want first, each saying what the page is for. The sidebar, grouped by area, has everything else.
function HomePage({ user, onNavigate }) {
  const shortcuts = homeShortcuts(user.role)

  return (
    <main className="page page-top home-page">
      <section className="home-panel">
        <span className="home-avatar" aria-hidden="true">
          {initials(user.fullName)}
        </span>

        <div className="home-welcome">
          <p className="home-date">{today()}</p>
          <h1>Welcome, {user.fullName}</h1>
          <p className="home-subtitle">{ROLE_INTRO[user.role] ?? 'Choose a page from the menu to get started.'}</p>
        </div>

        <dl className="home-account">
          <div>
            <dt>GUC email</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>
              <Badge tone="accent">{roleLabel(user.role)}</Badge>
            </dd>
          </div>
        </dl>
      </section>

      {onNavigate && shortcuts.length > 0 && (
        <section className="home-shortcuts" aria-labelledby="home-shortcuts-heading">
          <h2 id="home-shortcuts-heading">Start here</h2>
          <p className="home-shortcuts-hint">
            Your most-used pages. Everything else is in the menu, grouped by area.
          </p>
          <ul className="home-shortcut-list">
            {shortcuts.map(({ page, label, description }) => (
              <li key={page}>
                <button type="button" className="home-shortcut" onClick={() => onNavigate(page)}>
                  <span className="home-shortcut-icon" aria-hidden="true">
                    <NavIcon name={page} />
                  </span>
                  <span className="home-shortcut-text">
                    <span className="home-shortcut-title">{label}</span>
                    <span className="home-shortcut-description">{description}</span>
                  </span>
                  <span className="home-shortcut-arrow" aria-hidden="true">→</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}

export default HomePage
