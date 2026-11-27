import { useEffect, useRef, useState } from 'react'
import NotificationsPanel from './NotificationsPanel'
import CommandPalette from './CommandPalette'
import ShellExtras from './ShellExtras'
import { rememberPage } from '../utils/recentPages'
import NavIcon from './NavIcon'
import { NAV_GROUPS, NAV_ITEMS, pageLabel } from './navItems'
import Button from './ui/Button'
import { initials } from '../utils/initials'
import { usePageBackTarget } from '../utils/usePageBackTarget'

// Pages reached from the top bar's bell and avatar instead of a sidebar link.
const TOP_BAR_PAGES = ['notifications', 'profile']

// Sidebar sections the user opened or closed themself ({ id: true | false }), remembered in this browser (a
// convenience only, so failures are ignored). A section without a choice follows the default (see `isOpen` below).
const SECTIONS_KEY = 'guc.nav.sections'
const readSectionChoices = () => {
  try {
    const value = JSON.parse(window.localStorage.getItem(SECTIONS_KEY) ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}
// Above this many links the sidebar would scroll on a laptop, so away from Home only the current section starts open.
const COMPACT_AFTER = 10
// Whether the desktop sidebar is shrunk to an icon rail (remembered in this browser).
const RAIL_KEY = 'guc.nav.rail'
const readRail = () => {
  try {
    return window.localStorage.getItem(RAIL_KEY) === '1'
  } catch {
    return false
  }
}
const saveRail = (on) => {
  try {
    window.localStorage.setItem(RAIL_KEY, on ? '1' : '0')
  } catch {
    // ignored: the sidebar simply opens full width next time
  }
}

const saveSectionChoices = (choices) => {
  try {
    window.localStorage.setItem(SECTIONS_KEY, JSON.stringify(choices))
  } catch {
    // private window or blocked storage: the sections simply start open next time
  }
}

// Shown on every authenticated screen: the sidebar (how to get elsewhere and the way out) and the top bar
// (Back, where you are, Notifications, My profile and Log out, top right). Later requirements add their links to NAV_ITEMS (navItems.js).
// Below 900px the links collapse behind a Menu button (CSS hides them), so they don't push the page down.
function AppHeader({ user, token, currentPage, unreadCount, onNavigate, onLogout, onNotificationsChanged, canGoBack = false, onBack, backLabel = 'Home' }) {
  const localBack = usePageBackTarget(currentPage)
  const [menuOpen, setMenuOpen] = useState(false)
  const [sectionChoices, setSectionChoices] = useState(readSectionChoices)
  const [paletteOpen, setPaletteOpen] = useState(false)
  // The page the bell's panel was opened on: it shows only while that page is still showing, so moving to
  // another page (from the menu, Back or a shortcut) closes it.
  const [notificationsOpenOn, setNotificationsOpenOn] = useState(null)
  const notificationsOpen = notificationsOpenOn === currentPage
  const setNotificationsOpen = (open) => {
    const next = typeof open === 'function' ? open(notificationsOpen) : open
    setNotificationsOpenOn(next ? currentPage : null)
  }
  const bellRef = useRef(null)
  const [rail, setRail] = useState(readRail)
  useEffect(() => rememberPage(currentPage), [currentPage])
  const toggleRail = () => {
    setRail((on) => {
      saveRail(!on)
      return !on
    })
  }

  // Ctrl+K / Cmd+K opens the page finder from anywhere (and closes it again).
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((isOpen) => !isOpen)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
  const toggleSection = (id, wasOpen) => {
    setSectionChoices((prev) => {
      const next = { ...prev, [id]: !wasOpen }
      saveSectionChoices(next)
      return next
    })
  }
  const items = NAV_ITEMS.filter(
    ({ page, roles }) => !TOP_BAR_PAGES.includes(page) && (!roles || roles.includes(user.role)),
  )
  // The links in labelled sections (Schedule, Academics, ...); a section with no links for this role is left out.
  const groups = NAV_GROUPS
    .map((group) => ({ ...group, links: items.filter((item) => item.group === group.id) }))
    .filter((group) => group.links.length > 0)
  // Staff have many links: away from Home, only the section holding the current page starts open, so the list fits.
  const compact = currentPage !== 'home' && items.length > COMPACT_AFTER
  const currentLabel = pageLabel(currentPage)
  // A refresh or direct link starts a new in-memory visit. Keep a way out even without a prior app page.
  const showBack = canGoBack || currentPage !== 'home'
  const handleBack = () => {
    if (localBack?.element.isConnected) { localBack.element.click(); return }
    // A detail opened inside a page gets the first chance to return to its own list.
    const event = new CustomEvent('app:back', { cancelable: true })
    if (!window.dispatchEvent(event)) return
    if (canGoBack && onBack) onBack()
    else onNavigate('home')
  }
  // Where the page sits: Home › its sidebar section › the page.
  const sectionLabel = NAV_GROUPS.find((group) => group.id === NAV_ITEMS.find((item) => item.page === currentPage)?.group)?.label
  const destination = localBack?.label || backLabel
  const locationLabel = localBack ? (localBack.currentLabel || 'Details') : currentLabel

  return (
    <>
      <header className={`app-header${menuOpen ? ' is-menu-open' : ''}${rail ? ' is-rail' : ''}`}>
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
            {groups.map(({ id, label: groupLabel, links }) => {
              // The section holding the current page never hides it. Otherwise the user's own choice wins, and
              // without one a section is open unless the sidebar is compact.
              const isCurrent = links.some((link) => link.page === currentPage)
              const isOpen = rail || !groupLabel || isCurrent || (sectionChoices[id] ?? !compact)
              return (
              <div key={id} className={`app-nav-group${isOpen ? '' : ' is-collapsed'}`} role={groupLabel ? 'group' : undefined}
                data-section={id}
                aria-labelledby={groupLabel ? `app-nav-group-${id}` : undefined}>
                {groupLabel && (
                  <button type="button" className="app-nav-group-label" id={`app-nav-group-${id}`}
                    aria-expanded={isOpen} onClick={() => toggleSection(id, isOpen)}>
                    {groupLabel}
                    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor"
                      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                )}
                {isOpen && links.map(({ page, label }) => (
                  <Button
                    key={page}
                    variant="link"
                    onClick={() => {
                      setMenuOpen(false)
                      onNavigate(page)
                    }}
                    aria-current={currentPage === page ? 'page' : undefined}
                    title={label}
                  >
                    <NavIcon name={page} />
                    <span className="app-nav-label">{label}</span>
                  </Button>
                ))}
              </div>
              )
            })}
          </nav>
        </div>
        <button type="button" className="app-rail-toggle" onClick={toggleRail} aria-pressed={rail}
          title={rail ? 'Show the full sidebar' : 'Shrink the sidebar to icons'}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d={rail ? 'M9 4v16M13 10l2 2-2 2' : 'M9 4v16M15 10l-2 2 2 2'} />
          </svg>
          <span className="app-rail-toggle-text">{rail ? 'Expand' : 'Collapse sidebar'}</span>
        </button>
      </header>
      <ShellExtras onNavigate={onNavigate} onBack={showBack ? handleBack : undefined} />

      <div className="app-topbar no-print">
        <div className="app-topbar-where">
          {/* Plain elements, not a nav landmark or a list, so the sidebar stays the page's only navigation landmark. */}
          <div className="app-breadcrumb" title={sectionLabel ? `Home › ${destination !== 'Home' ? `${destination} › ` : ''}${locationLabel}` : undefined}>
            {currentPage === 'home' ? (
              <span className="app-crumb" aria-current="page">Home</span>
            ) : (
              <>
                <a className="app-crumb" href="#/home" onClick={(event) => {
                  if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                    event.preventDefault()
                    onNavigate('home')
                  }
                }}>Home</a>
                {destination !== 'Home' && (
                  <button type="button" className="app-crumb app-breadcrumb-section"
                    data-section={NAV_ITEMS.find((item) => item.page === currentPage)?.group}
                    onClick={handleBack} title={`Back to ${destination}; saved changes are kept`}>
                    {destination}
                  </button>
                )}
                <span className="app-crumb" aria-current="page">{locationLabel}</span>
              </>
            )}
          </div>
        </div>
        <div className="app-topbar-actions">
          <button type="button" className="app-topbar-search" onClick={() => setPaletteOpen(true)}
            aria-keyshortcuts="Control+K" aria-label="Find a page" title="Find a page (Ctrl+K)">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
            <span className="app-topbar-search-text">Find a page…</span>
            <kbd aria-hidden="true">Ctrl K</kbd>
          </button>
          <div className="app-bell-wrap">
          <button
            ref={bellRef}
            type="button"
            className="app-topbar-icon"
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            title={unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` : 'Notifications'}
            aria-haspopup="dialog"
            aria-expanded={notificationsOpen}
            aria-current={currentPage === 'notifications' ? 'page' : undefined}
            onClick={() => setNotificationsOpen((isOpen) => !isOpen)}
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
          {notificationsOpen && (
            <NotificationsPanel token={token} anchorRef={bellRef} onNavigate={onNavigate}
              onChanged={() => onNotificationsChanged?.()} onClose={() => setNotificationsOpen(false)} />
          )}
          </div>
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
          <Button variant="secondary" size="sm" className="app-logout" onClick={onLogout}>
            <NavIcon name="logout" />
            <span className="app-logout-text">Log out</span>
          </Button>
        </div>
      </div>

      {paletteOpen && (
        <CommandPalette role={user.role} onClose={() => setPaletteOpen(false)} onNavigate={onNavigate} onLogout={onLogout} />
      )}
    </>
  )
}

export default AppHeader
