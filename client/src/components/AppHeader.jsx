import NavIcon from './NavIcon'
import Button from './ui/Button'
import { initials } from '../utils/initials'

// `roles` limits a link to those roles (the server enforces the same rule); links without it are for everyone.
const NAV_ITEMS = [
  { page: 'home', label: 'Home' },
  { page: 'terms', label: 'Academic terms', roles: ['administrator'] },
  { page: 'courses', label: 'Course catalogue', roles: ['administrator'] },
  { page: 'account-management', label: 'Account management', roles: ['administrator'] },
  { page: 'advisor-management', label: 'Advisor management', roles: ['coordinator'] },
  { page: 'advising-students', label: 'Advising students', roles: ['advisor', 'coordinator', 'administrator'] },
  { page: 'mandatory-course-removals', label: 'Mandatory-course removals', roles: ['coordinator'] },
  { page: 'graduation-plans', label: 'Graduation plans', roles: ['advisor', 'coordinator'] },
  { page: 'academic-records', label: 'Academic records', roles: ['advising_student', 'advisor', 'coordinator'] },
  { page: 'scheduling-preferences', label: 'Scheduling preferences', roles: ['advising_student'] },
  { page: 'transcript', label: 'Academic transcript', roles: ['advising_student', 'advisor', 'coordinator'] },
  { page: 'students', label: 'Students', roles: ['coordinator', 'administrator'] },
  { page: 'advisor-assignments', label: 'Advisor assignments', roles: ['coordinator'] },
  { page: 'advising-schedule-draft', label: 'Advising schedule draft', roles: ['advisor', 'coordinator'] },
  { page: 'schedule-templates', label: 'Schedule templates', roles: ['coordinator'] },
  { page: 'schedule-activity', label: 'Schedule activity', roles: ['coordinator', 'administrator'] },
  { page: 'exit-exam-requests', label: 'Exit-exam requests', roles: ['coordinator'] },
  { page: 'my-schedule', label: 'My schedule', roles: ['normal_student', 'advising_student'] },
  { page: 'swap-requests', label: 'Swap requests', roles: ['normal_student'] },
  { page: 'slot-change-requests', label: 'Slot-change requests', roles: ['advising_student'] },
  { page: 'wallet', label: 'My wallet', roles: ['advising_student'] },
  { page: 'extra-hours', label: 'Extra-hours requests', roles: ['advisor', 'coordinator', 'advising_student'] },
  { page: 'extra-hours-finance', label: 'Extra-hours finance', roles: ['coordinator', 'administrator'] },
  { page: 'advising-drafts', label: 'Extra hours & reopening', roles: ['advisor', 'coordinator'] },
  { page: 'my-graduation-plan', label: 'My graduation plan', roles: ['advising_student'] },
  { page: 'my-exit-exam', label: 'My exit exam', roles: ['advising_student'] },
  { page: 'calendar-sync', label: 'Calendar sync', roles: ['normal_student', 'advising_student'] },
  { page: 'notifications', label: 'Notifications' },
  { page: 'profile', label: 'My profile' },
  { page: 'course-offerings', label: 'Course offerings', roles: ['administrator'] },
]

// Pages reached from the top bar's bell and avatar instead of a sidebar link.
const TOP_BAR_PAGES = ['notifications', 'profile']

// Shown on every authenticated screen: the sidebar (how to get elsewhere and the way out) and the top bar
// (where you are, Notifications and My profile). Later requirements add their links to NAV_ITEMS.
function AppHeader({ user, currentPage, onNavigate, onLogout }) {
  const items = NAV_ITEMS.filter(
    ({ page, roles }) => !TOP_BAR_PAGES.includes(page) && (!roles || roles.includes(user.role)),
  )
  const currentLabel = NAV_ITEMS.find(({ page }) => page === currentPage)?.label

  return (
    <>
      <header className="app-header">
        <div className="app-header-main">
          <span className="app-header-title">
            <NavIcon name="app" />
            University Scheduling System
          </span>
          <nav className="app-nav" aria-label="Main">
            {items.map(({ page, label }) => (
              <Button
                key={page}
                variant="link"
                onClick={() => onNavigate(page)}
                aria-current={currentPage === page ? 'page' : undefined}
              >
                <NavIcon name={page} />
                {label}
              </Button>
            ))}
          </nav>
        </div>
        <div className="app-header-user">
          <Button variant="secondary" size="sm" onClick={onLogout}>
            <NavIcon name="logout" />
            Log out
          </Button>
        </div>
      </header>

      <div className="app-topbar no-print">
        <span className="app-topbar-title">{currentLabel}</span>
        <div className="app-topbar-actions">
          <button
            type="button"
            className="app-topbar-icon"
            aria-label="Notifications"
            title="Notifications"
            aria-current={currentPage === 'notifications' ? 'page' : undefined}
            onClick={() => onNavigate('notifications')}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
          </button>
          <button
            type="button"
            className="app-topbar-profile"
            aria-label="My profile"
            title="My profile"
            aria-current={currentPage === 'profile' ? 'page' : undefined}
            onClick={() => onNavigate('profile')}
          >
            <span className="app-avatar" aria-hidden="true">
              {initials(user.fullName)}
            </span>
            <span className="app-topbar-name">{user.fullName}</span>
          </button>
        </div>
      </div>
    </>
  )
}

export default AppHeader
