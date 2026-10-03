import { roleLabel } from '../utils/roles'

// Placeholder landing page after login. Later requirements (profile, notifications, ...)
// add their navigation here.
function HomePage({ user }) {
  return (
    <main className="page">
      <section className="card">
        <h1>Welcome, {user.fullName}</h1>
        <p className="subtitle">You are logged in.</p>
        <dl className="details">
          <dt>GUC email</dt>
          <dd>{user.email}</dd>
          <dt>Role</dt>
          <dd>{roleLabel(user.role)}</dd>
        </dl>
      </section>
    </main>
  )
}

export default HomePage
