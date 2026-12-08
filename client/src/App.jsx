import { useCallback, useEffect, useRef, useState } from 'react'
import { getUnreadCount } from './api/homeStatusApi'
import { useSession } from './auth/useSession'
import AppHeader from './components/AppHeader'
import { canOpenPage, pageLabel, pageSection } from './components/navItems'
import AccountManagementPage from './pages/AccountManagementPage'
import AdvisingStudentsPage from './pages/AdvisingStudentsPage'
import AdvisorAssignmentsPage from './pages/AdvisorAssignmentsPage'
import AdvisorManagementPage from './pages/AdvisorManagementPage'
import CoursesPage from './pages/CoursesPage'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import MySchedulePage from './pages/MySchedulePage'
import NotificationsPage from './pages/NotificationsPage'
import ProfilePage from './pages/ProfilePage'
import ScheduleActivityPage from './pages/ScheduleActivityPage'
import ExitExamRequestsPage from './pages/ExitExamRequestsPage'
import PendingWorkPage from './pages/PendingWorkPage'
import ScheduleTemplatesPage from './pages/ScheduleTemplatesPage'
import StudentsDirectoryPage from './pages/StudentsDirectoryPage'
import SwapRequestsPage from './pages/SwapRequestsPage'
import SlotChangeRequestsPage from './pages/SlotChangeRequestsPage'
import StaffSlotChangeRequestsPage from './pages/StaffSlotChangeRequestsPage'
import TermsPage from './pages/TermsPage'
import WalletPage from './pages/WalletPage'
import ExtraHoursPage from './pages/ExtraHoursPage'
import ExtraHoursFinancePage from './pages/ExtraHoursFinancePage'
import GraduationPlansPage from './pages/GraduationPlansPage'
import MyGraduationPlanPage from './pages/MyGraduationPlanPage'
import MyExitExamPage from './pages/MyExitExamPage'
import CalendarSyncPage from './pages/CalendarSyncPage'
import CourseOfferingsPage from './pages/CourseOfferingsPage'
import TranscriptPage from './pages/TranscriptPage'
import AcademicRecordsPage from './pages/AcademicRecordsPage'
import GraduationTimeMachinePage from './pages/GraduationTimeMachinePage'
import CareerExplorerPage from './pages/CareerExplorerPage'
import PolicySandboxPage from './pages/PolicySandboxPage'
import AdvisingScheduleDraftPage from './pages/AdvisingScheduleDraftPage'
import SchedulingPreferencesPage from './pages/SchedulingPreferencesPage'
import MandatoryCourseRemovalRequestsPage from './pages/MandatoryCourseRemovalRequestsPage'
import './App.css'
import './theme.css'

// The auth gate: signed-out users only ever get the login page, signed-in users get the header
// (with its links and Log out) around whichever page is showing. Pages are switched with plain state
// rather than a router; the header links are the way between them. The page is mirrored in the URL hash
// ("#/wallet"), so a reload keeps it, Back and Forward move between pages, and a page can be bookmarked.

const APP_NAME = 'University Scheduling System'

// Req 116: Google's OAuth flow ends with a redirect to "/?calendar=connected" (or "failed").
const readCalendarReturn = () => new URLSearchParams(window.location.search).get('calendar')
const readHashPage = () => {
  const page = decodeURIComponent(window.location.hash.replace(/^#\/?/, '')) || 'home'
  return page === 'advising-drafts' ? 'advising-schedule-draft' : page
}

// How many pages Back can walk through, and how many of them stay mounted (the one showing plus the one before it).
const MAX_HISTORY = 30
const KEEP_MOUNTED = 2
let viewKeySeed = 0
const nextViewKey = () => {
  viewKeySeed += 1
  return viewKeySeed
}

function App() {
  const { session, signIn, signOut } = useSession()
  // What the login screen shows above the form after being sent back to it: { tone, message } or null.
  const [loginNotice, setLoginNotice] = useState(null)
  const [calendarReturn] = useState(readCalendarReturn)
  // The pages visited in this tab, oldest first: { page, key }. The last entry is showing. Back pops it, so the
  // previous page comes back; the most recent pages stay mounted (hidden) meanwhile, so Back returns to them exactly
  // as they were left: typed searches, chosen filters, an opened record and the scroll position.
  const [stack, setStack] = useState(() => [
    { page: readCalendarReturn() ? 'calendar-sync' : readHashPage(), key: nextViewKey() },
  ])
  const current = stack[stack.length - 1]
  const requestedPage = current.page
  // An unknown page, or one this role can't open (an old bookmark, another user's link), shows Home.
  const page = session && canOpenPage(requestedPage, session.user.role) ? requestedPage : 'home'
  const canGoBack = stack.length > 1
  // Scroll position of each page left behind, put back when Back returns to it.
  const scrollOf = useRef(new Map())

  // Drop the outcome from the address bar, so a reload or a later visit does not show it again.
  useEffect(() => {
    if (calendarReturn) window.history.replaceState(null, '', `${window.location.pathname}#/calendar-sync`)
  }, [calendarReturn])

  // Opening a page puts it on top of the stack, as a fresh copy (so it shows current data).
  const open = useCallback((next) => {
    setStack((prev) => {
      const top = prev[prev.length - 1]
      if (top.page === next) return prev
      scrollOf.current.set(top.key, window.scrollY || document.documentElement.scrollTop)
      return [...prev, { page: next, key: nextViewKey() }].slice(-MAX_HISTORY)
    })
  }, [])

  // Back and Forward (the browser's, the app's Back button, or a link typed into the address bar) change the hash.
  // Arriving at the page just below the top is a Back: that page returns as it was left. Anything else is opened.
  useEffect(() => {
    const sync = () => {
      const next = readHashPage()
      setStack((prev) => {
        if (prev[prev.length - 1].page === next) return prev
        if (prev.length > 1 && prev[prev.length - 2].page === next) return prev.slice(0, -1)
        scrollOf.current.set(prev[prev.length - 1].key, window.scrollY || document.documentElement.scrollTop)
        return [...prev, { page: next, key: nextViewKey() }].slice(-MAX_HISTORY)
      })
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  const navigate = useCallback((next) => {
    open(next)
    if (readHashPage() !== next) window.location.hash = `/${next}`
  }, [open])

  // The app's Back button: the same as the browser's, so the address bar and history stay in step.
  const goBack = useCallback(() => {
    if (stack.length > 1) window.history.back()
  }, [stack.length])

  // A newly opened page starts at the top (the sidebar stays put, so the old scroll position would carry over); a
  // page returned to with Back gets its own position back. The browser tab is named after the page.
  useEffect(() => {
    if (!session) {
      document.title = APP_NAME
      return
    }
    const y = scrollOf.current.get(current.key) ?? 0
    scrollOf.current.delete(current.key)
    window.scrollTo?.(0, y)
    const label = pageLabel(page)
    document.title = label && page !== 'home' ? `${label} · ${APP_NAME}` : APP_NAME
  }, [page, session, current.key])

  // Only the page showing and the one Back would return to stay mounted. A page opened again from the menu is a
  // fresh copy, so an older hidden copy of it is dropped.
  const mountedViews = []
  for (let i = stack.length - 1; i >= 0 && mountedViews.length < KEEP_MOUNTED; i -= 1) {
    if (!mountedViews.some((entry) => entry.page === stack[i].page)) mountedViews.push(stack[i])
  }
  mountedViews.reverse()

  // The bell's unread count (also listed on Home). Checked again on every page change, so it drops after the
  // Notifications page marks things read. null while the first check is running.
  const [unreadCount, setUnreadCount] = useState(null)
  // Bumped when the bell's panel marks notifications read, so the count is checked again straight away.
  const [unreadCheck, setUnreadCheck] = useState(0)
  const [studentDataVersion, setStudentDataVersion] = useState(0)
  const refreshUnread = useCallback(() => setUnreadCheck((n) => n + 1), [])
  const refreshStudentPages = useCallback(() => {
    refreshUnread()
    setStudentDataVersion((n) => n + 1)
  }, [refreshUnread])
  const token = session?.token
  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    getUnreadCount(token).then(
      (count) => { if (!cancelled) setUnreadCount(count) },
      () => { if (!cancelled) setUnreadCount(0) },
    )
    return () => { cancelled = true }
  }, [token, page, unreadCheck])

  const handleLoggedIn = (newSession) => {
    setLoginNotice(null)
    signIn(newSession)
  }

  const handleLogout = async () => {
    // Set first: the login page reads the notice when it mounts, which happens as soon as the session clears.
    setLoginNotice({ tone: 'success', message: 'You have been logged out.' })
    // The next person to sign in on this browser starts at Home. (An expired session keeps the page, so signing
    // back in returns to it.)
    // Back history belongs to this person's visit, so it is cleared too.
    if (readHashPage() !== 'home') window.location.hash = '/home'
    setStack([{ page: 'home', key: nextViewKey() }])
    await signOut()
  }

  // A page's request came back 401: the token expired or the account was deactivated, so there is
  // nothing left for the server to invalidate.
  const handleSessionExpired = useCallback(
    (message) => {
      signOut({ revoke: false })
      setLoginNotice({ tone: 'warning', message })
    },
    [signOut],
  )

  // Every page this role may open, by name. Wrapped in a function so the previous page can stay mounted (hidden) and
  // come back exactly as it was left when the user presses Back.
  const renderPage = (p, active) => (
    <>
      {p === 'profile' && (
        <ProfilePage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'notifications' && (
        <NotificationsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} onNavigate={navigate} active={active} refreshVersion={studentDataVersion} />
      )}
      {p === 'terms' && session.user.role === 'administrator' && (
        <TermsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'courses' && session.user.role === 'administrator' && (
        <CoursesPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'course-offerings' && session.user.role === 'administrator' && (
        <CourseOfferingsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'account-management' && session.user.role === 'administrator' && (
        <AccountManagementPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'advisor-management' && session.user.role === 'coordinator' && (
        <AdvisorManagementPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'advisor-assignments' && session.user.role === 'coordinator' && (
        <AdvisorAssignmentsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 6-9 */}
      {p === 'students' && ['coordinator', 'administrator'].includes(session.user.role) && (
        <StudentsDirectoryPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 28-30 */}
      {p === 'schedule-templates' && session.user.role === 'coordinator' && (
        <ScheduleTemplatesPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 31-34, 49 */}
      {p === 'my-schedule' && ['normal_student', 'advising_student'].includes(session.user.role) && (
        <MySchedulePage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} active={active} refreshVersion={studentDataVersion} />
      )}
      {/* Req 35-39 */}
      {p === 'swap-requests' && session.user.role === 'normal_student' && (
        <SwapRequestsPage token={session.token} onSessionExpired={handleSessionExpired} active={active} onChanged={refreshStudentPages} />
      )}
      {/* Req 40-45 */}
      {p === 'slot-change-requests' && session.user.role === 'advising_student' && (
        <SlotChangeRequestsPage token={session.token} onSessionExpired={handleSessionExpired} active={active} onChanged={refreshStudentPages} />
      )}
      {p === 'slot-change-requests' && ['advisor', 'coordinator'].includes(session.user.role) && (
        <StaffSlotChangeRequestsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 50-53 */}
      {p === 'advising-students' && session.user.role === 'advisor' && (
        <AdvisingStudentsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'mandatory-course-removals' && session.user.role === 'coordinator' && (
        <MandatoryCourseRemovalRequestsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 55 */}
      {p === 'transcript' && ['advising_student', 'advisor', 'coordinator'].includes(session.user.role) && (
        <TranscriptPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 54, 58, 61 */}
      {p === 'academic-records' && ['advising_student', 'advisor', 'coordinator'].includes(session.user.role) && (
        <AcademicRecordsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {p === 'advising-schedule-draft' && ['advisor', 'coordinator'].includes(session.user.role) && (
        <AdvisingScheduleDraftPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 57 */}
      {p === 'scheduling-preferences' && session.user.role === 'advising_student' && (
        <SchedulingPreferencesPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 89 */}
      {p === 'wallet' && session.user.role === 'advising_student' && (
        <WalletPage token={session.token} onSessionExpired={handleSessionExpired} active={active} />
      )}
      {/* Req 123-126 */}
      {p === 'schedule-activity' && ['coordinator', 'administrator'].includes(session.user.role) && (
        <ScheduleActivityPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 122 */}
      {p === 'pending-work' && session.user.role === 'coordinator' && (
        <PendingWorkPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 109 */}
      {p === 'exit-exam-requests' && session.user.role === 'coordinator' && (
        <ExitExamRequestsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 103-107, 110 */}
      {p === 'graduation-plans' && ['advisor', 'coordinator'].includes(session.user.role) && (
        <GraduationPlansPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Pitch feature: Graduation Time Machine */}
      {p === 'graduation-time-machine' && ['advising_student', 'advisor', 'coordinator'].includes(session.user.role) && (
        <GraduationTimeMachinePage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Pitch feature: Elective Career Explorer */}
      {p === 'career-explorer' && ['advising_student', 'advisor', 'coordinator'].includes(session.user.role) && (
        <CareerExplorerPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Pitch feature: Policy Sandbox */}
      {p === 'policy-sandbox' && session.user.role === 'coordinator' && (
        <PolicySandboxPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 114 */}
      {p === 'my-graduation-plan' && session.user.role === 'advising_student' && (
        <MyGraduationPlanPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 115 */}
      {p === 'my-exit-exam' && session.user.role === 'advising_student' && (
        <MyExitExamPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 116 */}
      {p === 'calendar-sync' && ['normal_student', 'advising_student'].includes(session.user.role) && (
        <CalendarSyncPage token={session.token} onSessionExpired={handleSessionExpired} returnStatus={calendarReturn} />
      )}
      {p === 'home' && (
        <HomePage user={session.user} token={session.token} onNavigate={navigate} />
      )}
      {p === 'extra-hours' && ['advisor', 'coordinator', 'advising_student'].includes(session.user.role) && (
        <ExtraHoursPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} active={active} />
      )}
      {/* Req 98-102 */}
      {p === 'extra-hours-finance' && ['coordinator', 'administrator'].includes(session.user.role) && (
        <ExtraHoursFinancePage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
    </>
  )

  if (!session) return <LoginPage onLoggedIn={handleLoggedIn} initialNotice={loginNotice} />

  return (
    <>
      <AppHeader user={session.user} token={session.token} onNotificationsChanged={refreshUnread} currentPage={page} unreadCount={unreadCount} onNavigate={navigate} onLogout={handleLogout}
        canGoBack={canGoBack} onBack={goBack} backLabel={stack.length > 1 ? pageLabel(stack[stack.length - 2].page) || 'Home' : 'Home'} />
      {/* The page showing comes first in the document, so where two pages share an element id (a label's htmlFor,
          aria-labelledby) the id resolves to the visible page, never to the hidden one kept for Back. */}
      {[...mountedViews].sort((a, b) => Number(b.key === current.key) - Number(a.key === current.key)).map((entry) => (
        <div key={entry.key} className="app-view" hidden={entry.key !== current.key} data-page={entry.page}
          data-section={pageSection(entry.key === current.key ? page : entry.page)}>
          {renderPage(entry.key === current.key ? page : entry.page, entry.key === current.key)}
        </div>
      ))}
    </>
  )
}

export default App
