import { useEffect, useRef, useState } from 'react'
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  sendDeadlineReminders,
} from '../api/notificationApi'
import NotificationList from '../components/NotificationList'
import NotificationsSkeleton from '../components/NotificationsSkeleton'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'

// The signed-in user's own notifications. Whose they are is never chosen here: the token alone
// identifies the user on the server.
//   loading -> skeleton in the shape of the list, then the list
//   empty   -> an info Alert
//   error   -> an error Alert + "Try again"; if the session itself is no longer valid (401) the app logs out
// Marking as read keeps the list on screen (no skeleton): the button shows its loading text, then the row
// flips to Read and the count updates. Success is also announced to screen readers (hidden status line);
// a failure shows an error Alert. Nothing is added or removed above the list on click, so rows don't jump.
// Req 117: `onNavigate` opens the page a notification links to (only pages `user.role` has).
function NotificationsPage({ user, token, onSessionExpired, onNavigate, active = true, refreshVersion = 0 }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState(null) // an id, 'all', 'reminders', or null
  const [announcement, setAnnouncement] = useState('') // success text for screen readers
  const [actionError, setActionError] = useState(null) // why the last mark-as-read or reminder check failed, or null
  const [reminderResult, setReminderResult] = useState(null) // Req 121: open assigned schedules summary
  const headingRef = useRef(null)
  const errorRef = useRef(null)
  const itemRefs = useRef(new Map())
  const canCheckDeadlineReminders = Boolean(user && ['advisor', 'coordinator'].includes(user.role))

  // Arriving from the header link: start at the top of the page for keyboard and screen-reader users.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  // A failed mark-as-read: move focus to the explanation so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (actionError) errorRef.current?.focus()
  }, [actionError])

  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    getMyNotifications(token)
      .then(({ notifications, unreadCount }) => {
        if (!cancelled) setState({ status: 'loaded', notifications, unreadCount })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, attempt, onSessionExpired, active, refreshVersion])

  const retry = () => {
    headingRef.current?.focus() // the Try again button is about to disappear; keep focus on the page
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  const registerItem = (id, element) => {
    if (element) itemRefs.current.set(id, element)
    else itemRefs.current.delete(id)
  }

  // Shared by "Mark as read" and "Mark all as read": run the request, apply the result to the list on
  // success, otherwise show why it failed and leave the list as it was. Resolves with whether it worked.
  const runAction = async (key, request, applyResult, successMessage) => {
    setPending(key)
    try {
      const result = await request()
      setState((current) => ({ ...current, ...applyResult(current, result) }))
      setActionError(null)
      setAnnouncement(successMessage)
      return true
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else {
        setAnnouncement('')
        setActionError({ message: error.message }) // a fresh object each time, so a repeat failure refocuses too
      }
      return false
    } finally {
      setPending(null)
    }
  }

  const markRead = async (id) => {
    const done = await runAction(
      id,
      () => markNotificationRead(token, id),
      (current, { notification }) => {
        const wasUnread = current.notifications.some((n) => n.id === id && !n.read)
        return {
          notifications: current.notifications.map((n) => (n.id === id ? notification : n)),
          unreadCount: wasUnread ? Math.max(0, current.unreadCount - 1) : current.unreadCount,
        }
      },
      'Marked as read.',
    )
    // The clicked button is gone now; keep keyboard focus at the same place in the list.
    if (done) itemRefs.current.get(id)?.focus()
  }

  const markAllRead = async () => {
    const done = await runAction(
      'all',
      () => markAllNotificationsRead(token),
      (current) => ({
        notifications: current.notifications.map((n) => ({ ...n, read: true })),
        unreadCount: 0,
      }),
      'All notifications marked as read.',
    )
    if (done) headingRef.current?.focus() // the button is gone now that nothing is unread
  }

  // Req 121: check open assigned schedules before upcoming advising deadlines and record reminder notifications.
  const triggerDeadlineReminders = async () => {
    setPending('reminders')
    setActionError(null)
    try {
      const summary = await sendDeadlineReminders(token)
      const refreshed = await getMyNotifications(token)
      setState({ status: 'loaded', ...refreshed })
      setReminderResult(summary)
      setAnnouncement(
        summary.openCount > 0
          ? `Sent ${summary.remindersSent} reminder(s) for ${summary.openCount} open assigned schedule(s).`
          : 'No open assigned schedules before the advising deadline.',
      )
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else {
        setAnnouncement('')
        setActionError({ message: error.message })
      }
    } finally {
      setPending(null)
    }
  }

  const isLoaded = state.status === 'loaded'
  const unreadCount = isLoaded ? state.unreadCount : 0
  let countLabel = null
  if (isLoaded && state.notifications.length > 0) countLabel = unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          Notifications
        </h1>

        <div className="notification-toolbar">
          <span className="notification-count" aria-live="polite">
            {countLabel}
          </span>
          {unreadCount > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={markAllRead}
              loading={pending === 'all'}
              loadingText="Marking all..."
              loadingStages
              disabled={pending !== null}
            >
              Mark all as read
            </Button>
          )}
          {canCheckDeadlineReminders && (
            <Button
              variant="secondary"
              size="sm"
              onClick={triggerDeadlineReminders}
              loading={pending === 'reminders'}
              loadingText="Checking schedules..."
              disabled={pending !== null}
            >
              Check advising deadline reminders
            </Button>
          )}
        </div>

        {reminderResult && (
          <section className="records-section" aria-label="Advising deadline reminders">
            <p>
              {reminderResult.openCount > 0
                ? `${reminderResult.openCount} assigned schedule(s) remain open before the advising deadline (${reminderResult.remindersSent} new reminder notification(s) recorded).`
                : 'All assigned schedules for upcoming advising deadlines are processed.'}
            </p>
            {reminderResult.openSchedules?.length > 0 && (
              <ul>
                {reminderResult.openSchedules.map((item) => (
                  <li key={`${item.term.id}-${item.student.id}`}>
                    {item.student.fullName} ({item.student.studentId ?? item.student.email}) — {item.term.label} (deadline{' '}
                    {item.term.advisingDeadline.slice(0, 10)}) · {item.scheduleStatus} · Advisor: {item.advisor.fullName}
                  </li>
                ))}
              </ul>
            )}
            {reminderResult.openCount > 0 && onNavigate && (
              <Button variant="link" className="inline-link" onClick={() => onNavigate('advising-schedule-draft')}>
                Open Advising schedule draft
              </Button>
            )}
          </section>
        )}

        <p className="visually-hidden" role="status">
          {announcement}
        </p>
        {actionError && (
          <Alert tone="error" ref={errorRef}>
            {actionError.message}
          </Alert>
        )}

        {state.status === 'loading' && <NotificationsSkeleton />}
        {isLoaded && state.notifications.length === 0 && (
          <Alert tone="info">You have no notifications yet. New updates will appear here.</Alert>
        )}
        {isLoaded && state.notifications.length > 0 && (
          <NotificationList
            notifications={state.notifications}
            pending={pending}
            onMarkRead={markRead}
            registerItem={registerItem}
            role={user?.role}
            onOpenLink={onNavigate}
          />
        )}
        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </>
        )}
      </Card>
    </main>
  )
}

export default NotificationsPage
