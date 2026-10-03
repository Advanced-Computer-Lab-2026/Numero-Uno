import Button from './ui/Button'

// The bar shown on every authenticated screen: who is signed in, and the way out.
// Later requirements (profile, notifications, ...) add their navigation links here.
function AppHeader({ user, onLogout }) {
  return (
    <header className="app-header">
      <span className="app-header-title">University Scheduling System</span>
      <div className="app-header-user">
        <span className="app-header-name">{user.fullName}</span>
        <Button variant="secondary" onClick={onLogout}>
          Log out
        </Button>
      </div>
    </header>
  )
}

export default AppHeader
