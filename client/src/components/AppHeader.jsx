import Button from './ui/Button'

const NAV_ITEMS = [
  { page: 'home', label: 'Home' },
  { page: 'notifications', label: 'Notifications' },
  { page: 'profile', label: 'My profile' },
]

// The bar shown on every authenticated screen: where you are, how to get elsewhere, who is signed in,
// and the way out. Later requirements add their links to NAV_ITEMS.
function AppHeader({ user, currentPage, onNavigate, onLogout }) {
  return (
    <header className="app-header">
      <div className="app-header-main">
        <span className="app-header-title">University Scheduling System</span>
        <nav className="app-nav" aria-label="Main">
          {NAV_ITEMS.map(({ page, label }) => (
            <Button
              key={page}
              variant="link"
              onClick={() => onNavigate(page)}
              aria-current={currentPage === page ? 'page' : undefined}
            >
              {label}
            </Button>
          ))}
        </nav>
      </div>
      <div className="app-header-user">
        <span className="app-header-name" title={user.fullName}>
          {user.fullName}
        </span>
        <Button variant="secondary" size="sm" onClick={onLogout}>
          Log out
        </Button>
      </div>
    </header>
  )
}

export default AppHeader
