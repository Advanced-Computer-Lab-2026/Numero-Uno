import Badge from '../components/ui/Badge'
import Card from '../components/ui/Card'
import { roleLabel } from '../utils/roles'

// Placeholder landing page after login. Later requirements (notifications, ...)
// add their navigation here.
function HomePage({ user }) {
  return (
    <main className="page page-top">
      <Card wide>
        <h1>Welcome, {user.fullName}</h1>
        <p className="subtitle">You are logged in.</p>
        <dl className="details">
          <dt>GUC email</dt>
          <dd>{user.email}</dd>
          <dt>Role</dt>
          <dd>
            <Badge tone="accent">{roleLabel(user.role)}</Badge>
          </dd>
        </dl>
      </Card>
    </main>
  )
}

export default HomePage
