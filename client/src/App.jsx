import { useCallback, useEffect, useState } from 'react'
import { getUnreadCount } from './api/homeStatusApi'
import { useSession } from './auth/useSession'
import AppHeader from './components/AppHeader'
import { canOpenPage, pageLabel } from './components/navItems'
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
import AdvisingDraftsPage from './pages/AdvisingDraftsPage'
import GraduationPlansPage from './pages/GraduationPlansPage'
import MyGraduationPlanPage from './pages/MyGraduationPlanPage'
import MyExitExamPage from './pages/MyExitExamPage'
import CalendarSyncPage from './pages/CalendarSyncPage'
import CourseOfferingsPage from './pages/CourseOfferingsPage'
import TranscriptPage from './pages/TranscriptPage'
import AcademicRecordsPage from './pages/AcademicRecordsPage'
import AdvisingScheduleDraftPage from './pages/AdvisingScheduleDraftPage'
import SchedulingPreferencesPage from './pages/SchedulingPreferencesPage'
import MandatoryCourseRemovalRequestsPage from './pages/MandatoryCourseRemovalRequestsPage'
import './App.css'

// The auth gate: signed-out users only ever get the login page, signed-in users get the header
// (with its links and Log out) around whichever page is showing. Pages are switched with plain state
// rather than a router; the header links are the way between them. The page is mirrored in the URL hash
// ("#/wallet"), so a reload keeps it, Back and Forward move between pages, and a page can be bookmarked.

const APP_NAME = 'University Scheduling System'

// Req 116: Google's OAuth flow ends with a redirect to "/?calendar=connected" (or "failed").
const readCalendarReturn = () => new URLSearchParams(window.location.search).get('calendar')
const readHashPage = () => decodeURIComponent(window.location.hash.replace(/^#\/?/, '')) || 'home'

function App() {
  const { session, signIn, signOut } = useSession()
  // What the login screen shows above the form after being sent back to it: { tone, message } or null.
  const [loginNotice, setLoginNotice] = useState(null)
  const [calendarReturn] = useState(readCalendarReturn)
  const [requestedPage, setRequestedPage] = useState(() => (readCalendarReturn() ? 'calendar-sync' : readHashPage()))
  // An unknown page, or one this role can't open (an old bookmark, another user's link), shows Home.
  const page = session && canOpenPage(requestedPage, session.user.role) ? requestedPage : 'home'

  // Drop the outcome from the address bar, so a reload or a later visit does not show it again.
  useEffect(() => {
    if (calendarReturn) window.history.replaceState(null, '', `${window.location.pathname}#/calendar-sync`)
  }, [calendarReturn])

  // Back and Forward (and links typed into the address bar) change the hash.
  useEffect(() => {
    const sync = () => setRequestedPage(readHashPage())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  const navigate = useCallback((next) => {
    setRequestedPage(next)
    if (readHashPage() !== next) window.location.hash = `/${next}`
  }, [])

  // A new page starts at the top (the sidebar stays put, so the old scroll position would carry over) and names
  // the browser tab.
  useEffect(() => {
    if (!session) {
      document.title = APP_NAME
      return
    }
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
    const label = pageLabel(page)
    document.title = label && page !== 'home' ? `${label} · ${APP_NAME}` : APP_NAME
  }, [page, session])

  // The bell's unread count (also listed on Home). Checked again on every page change, so it drops after the
  // Notifications page marks things read. null while the first check is running.
  const [unreadCount, setUnreadCount] = useState(null)
  const token = session?.token
  useEffect(() => {
    if (!token) return undefined
    let cancelled = false
    getUnreadCount(token).then(
      (count) => { if (!cancelled) setUnreadCount(count) },
      () => { if (!cancelled) setUnreadCount(0) },
    )
    return () => { cancelled = true }
  }, [token, page])

  const handleLoggedIn = (newSession) => {
    setLoginNotice(null)
    signIn(newSession)
  }

  const handleLogout = async () => {
    // Set first: the login page reads the notice when it mounts, which happens as soon as the session clears.
    setLoginNotice({ tone: 'success', message: 'You have been logged out.' })
    // The next person to sign in on this browser starts at Home. (An expired session keeps the page, so signing
    // back in returns to it.)
    navigate('home')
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

  if (!session) return <LoginPage onLoggedIn={handleLoggedIn} initialNotice={loginNotice} />

  return (
    <>
      <AppHeader user={session.user} currentPage={page} unreadCount={unreadCount} onNavigate={navigate} onLogout={handleLogout} />
      {page === 'profile' && (
        <ProfilePage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'notifications' && (
        <NotificationsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} onNavigate={navigate} />
      )}
      {/* Req 16 & 18: only administrators get these header links; the server rejects anyone else too. */}
      {page === 'advising-drafts' && ['advisor', 'coordinator'].includes(session.user.role) && (
        <AdvisingDraftsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} onNavigate={navigate} />
      )}
      {page === 'terms' && session.user.role === 'administrator' && (
        <TermsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'courses' && session.user.role === 'administrator' && (
        <CoursesPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'course-offerings' && session.user.role === 'administrator' && (
        <CourseOfferingsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'account-management' && session.user.role === 'administrator' && (
        <AccountManagementPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'advisor-management' && session.user.role === 'coordinator' && (
        <AdvisorManagementPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'advisor-assignments' && session.user.role === 'coordinator' && (
        <AdvisorAssignmentsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 6-9 */}
      {page === 'students' && ['coordinator', 'administrator'].includes(session.user.role) && (
        <StudentsDirectoryPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 28-30 */}
      {page === 'schedule-templates' && session.user.role === 'coordinator' && (
        <ScheduleTemplatesPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 31-34, 49 */}
      {page === 'my-schedule' && ['normal_student', 'advising_student'].includes(session.user.role) && (
        <MySchedulePage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 35-39 */}
      {page === 'swap-requests' && session.user.role === 'normal_student' && (
        <SwapRequestsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 40-45 */}
      {page === 'slot-change-requests' && session.user.role === 'advising_student' && (
        <SlotChangeRequestsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'slot-change-requests' && ['advisor', 'coordinator'].includes(session.user.role) && (
        <StaffSlotChangeRequestsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 50-53 */}
      {page === 'advising-students' && ['advisor', 'coordinator', 'administrator'].includes(session.user.role) && (
        <AdvisingStudentsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'mandatory-course-removals' && session.user.role === 'coordinator' && (
        <MandatoryCourseRemovalRequestsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 55 */}
      {page === 'transcript' && ['advising_student', 'advisor', 'coordinator'].includes(session.user.role) && (
        <TranscriptPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 54, 58, 61 */}
      {page === 'academic-records' && ['advising_student', 'advisor', 'coordinator'].includes(session.user.role) && (
        <AcademicRecordsPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {page === 'advising-schedule-draft' && ['advisor', 'coordinator'].includes(session.user.role) && (
        <AdvisingScheduleDraftPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 57 */}
      {page === 'scheduling-preferences' && session.user.role === 'advising_student' && (
        <SchedulingPreferencesPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 89 */}
      {page === 'wallet' && session.user.role === 'advising_student' && (
        <WalletPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 123-126 */}
      {page === 'schedule-activity' && ['coordinator', 'administrator'].includes(session.user.role) && (
        <ScheduleActivityPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 122 */}
      {page === 'pending-work' && session.user.role === 'coordinator' && (
        <PendingWorkPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 109 */}
      {page === 'exit-exam-requests' && session.user.role === 'coordinator' && (
        <ExitExamRequestsPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 103-107, 110 */}
      {page === 'graduation-plans' && ['advisor', 'coordinator'].includes(session.user.role) && (
        <GraduationPlansPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 114 */}
      {page === 'my-graduation-plan' && session.user.role === 'advising_student' && (
        <MyGraduationPlanPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 115 */}
      {page === 'my-exit-exam' && session.user.role === 'advising_student' && (
        <MyExitExamPage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 116 */}
      {page === 'calendar-sync' && ['normal_student', 'advising_student'].includes(session.user.role) && (
        <CalendarSyncPage token={session.token} onSessionExpired={handleSessionExpired} returnStatus={calendarReturn} />
      )}
      {page === 'home' && (
        <HomePage user={session.user} token={session.token} unreadCount={unreadCount} onNavigate={navigate} />
      )}
      {page === 'extra-hours' && ['advisor', 'coordinator', 'advising_student'].includes(session.user.role) && (
        <ExtraHoursPage user={session.user} token={session.token} onSessionExpired={handleSessionExpired} />
      )}
      {/* Req 98-102 */}
      {page === 'extra-hours-finance' && ['coordinator', 'administrator'].includes(session.user.role) && (
        <ExtraHoursFinancePage token={session.token} onSessionExpired={handleSessionExpired} />
      )}
    </>
  )
}

export default App
