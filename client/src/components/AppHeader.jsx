import { useState } from 'react'
import NavIcon from './NavIcon'
import { NAV_GROUPS, NAV_ITEMS, pageLabel } from './navItems'
import Button from './ui/Button'
import { initials } from '../utils/initials'

// Pages reached from the top bar's bell and avatar instead of a sidebar link.
const TOP_BAR_PAGES = ['notifications', 'profile']

// Shown on every authenticated screen: the sidebar (how to get elsewhere and the way out) and the top bar
// (where you are, Notifications and My profile). Later requirements add their links to NAV_ITEMS (navItems.js).
// Below 900px the links collapse behind a Menu button (CSS hides them), so they don't push the page down.
function AppHeader({ user, currentPage, unreadCount, onNavigate, onLogout }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const items = NAV_ITEMS.filter(
    ({ page, roles }) => !TOP_BAR_PAGES.includes(page) && (!roles || roles.includes(user.role)),
  )
  // The links in labelled sections (Schedule, Academics, ...); a section with no links for this role is left out.
  const groups = NAV_GROUPS
    .map((group) => ({ ...group, links: items.filter((item) => item.group === group.id) }))
    .filter((group) => group.links.length > 0)
  const currentLabel = pageLabel(currentPage)

  return (
    <>
      <header className={`app-header${menuOpen ? ' is-menu-open' : ''}`}>
        <div className="app-header-main">
          <span className="app-header-title">
            <NavIcon name="app" />
            University Scheduling System
          </span>
          <button
            type="button"
            className="app-menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="app-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round">
              {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
            Menu
          </button>
          <nav className="app-nav" id="app-nav" aria-label="Main">
            {groups.map(({ id, label: groupLabel, links }) => (
              <div key={id} className="app-nav-group" role={groupLabel ? 'group' : undefined}
                aria-labelledby={groupLabel ? `app-nav-group-${id}` : undefined}>
                {groupLabel && <span className="app-nav-group-label" id={`app-nav-group-${id}`}>{groupLabel}</span>}
                {links.map(({ page, label }) => (
                  <Button
                    key={page}
                    variant="link"
                    onClick={() => {
                      setMenuOpen(false)
                      onNavigate(page)
                    }}
                    aria-current={currentPage === page ? 'page' : undefined}
                  >
                    <NavIcon name={page} />
                    {label}
                  </Button>
                ))}
              </div>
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
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            title={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` : 'Notifications'}
            aria-current={currentPage === 'notifications' ? 'page' : undefined}
            onClick={() => onNavigate('notifications')}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            {unreadCount > 0 && (
              <span className="app-topbar-badge" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>
            )}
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
