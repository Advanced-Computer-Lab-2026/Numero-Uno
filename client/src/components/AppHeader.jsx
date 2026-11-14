import Button from './ui/Button'

// `roles` limits a link to those roles (the server enforces the same rule); links without it are for everyone.
const NAV_ITEMS = [
  { page: 'home', label: 'Home' },
  { page: 'terms', label: 'Academic terms', roles: ['administrator'] },
  { page: 'courses', label: 'Course catalogue', roles: ['administrator'] },
  { page: 'account-management', label: 'Account management', roles: ['administrator'] },
  { page: 'advisor-management', label: 'Advisor management', roles: ['coordinator'] },
  { page: 'advising-students', label: 'Advising students', roles: ['advisor'] },
  { page: 'academic-records', label: 'Academic records', roles: ['advising_student', 'advisor', 'coordinator'] },
  { page: 'scheduling-preferences', label: 'Scheduling preferences', roles: ['advising_student'] },
  { page: 'transcript', label: 'Academic transcript', roles: ['advising_student', 'advisor', 'coordinator'] },
  { page: 'students', label: 'Students', roles: ['coordinator', 'administrator'] },
  { page: 'advisor-assignments', label: 'Advisor assignments', roles: ['coordinator'] },
  { page: 'schedule-templates', label: 'Schedule templates', roles: ['coordinator'] },
  { page: 'my-schedule', label: 'My schedule', roles: ['normal_student', 'advising_student'] },
  { page: 'wallet', label: 'My wallet', roles: ['advising_student'] },
  { page: 'extra-hours', label: 'Extra-hours requests', roles: ['advisor', 'coordinator', 'advising_student'] },
  { page: 'notifications', label: 'Notifications' },
  { page: 'profile', label: 'My profile' },
  { page: 'course-offerings', label: 'Course offerings' },
]

// The bar shown on every authenticated screen: where you are, how to get elsewhere, who is signed in,
// and the way out. Later requirements add their links to NAV_ITEMS.
function AppHeader({ user, currentPage, onNavigate, onLogout }) {
  const items = NAV_ITEMS.filter(({ roles }) => !roles || roles.includes(user.role))

  return (
    <header className="app-header">
      <div className="app-header-main">
        <span className="app-header-title">University Scheduling System</span>
        <nav className="app-nav" aria-label="Main">
          {items.map(({ page, label }) => (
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
