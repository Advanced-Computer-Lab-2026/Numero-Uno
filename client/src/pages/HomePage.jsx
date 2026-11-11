import Badge from '../components/ui/Badge'
import { initials } from '../utils/initials'
import { roleLabel } from '../utils/roles'

const today = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

// Landing page after login: a wide welcome panel with the signed-in account. The sidebar is the way to every page.
function HomePage({ user }) {
  return (
    <main className="page page-top home-page">
      <section className="home-panel">
        <span className="home-avatar" aria-hidden="true">
          {initials(user.fullName)}
        </span>

        <div className="home-welcome">
          <p className="home-date">{today()}</p>
          <h1>Welcome, {user.fullName}</h1>
          <p className="home-subtitle">Choose a page from the menu to get started.</p>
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
    </main>
  )
}

export default HomePage
