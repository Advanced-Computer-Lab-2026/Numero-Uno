import { useEffect, useRef, useState } from 'react'
import { getMyNotifications, markAllNotificationsRead, markNotificationRead } from '../api/notificationApi'
import { formatDateTime } from '../utils/formatDate'

// The bell's drop-down: the latest notifications, unread ones marked, without leaving the page. Clicking one marks
// it read and opens the page it is about; "Mark all as read" and "View all notifications" are at hand.
const SHOWN = 8

// "Just now", "5 min ago", "3 h ago", "Yesterday", then the date.
function timeAgo(value) {
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return ''
  const minutes = Math.round((Date.now() - then) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  if (hours < 48) return 'Yesterday'
  return formatDateTime(value)
}

function NotificationsPanel({ token, onClose, onNavigate, onChanged, anchorRef }) {
  const [state, setState] = useState({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const panelRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    getMyNotifications(token).then(
      (data) => { if (!cancelled) setState({ status: 'loaded', ...data }) },
      (error) => { if (!cancelled) setState({ status: 'error', message: error.message }) },
    )
    return () => { cancelled = true }
  }, [token])

  // Escape or a click outside the panel (and outside the bell) closes it.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose()
        anchorRef.current?.focus()
      }
    }
    const onPointerDown = (event) => {
      if (panelRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [onClose, anchorRef])

  const markAll = async () => {
    setBusy(true)
    try {
      await markAllNotificationsRead(token)
      setState((prev) => ({
        ...prev,
        unreadCount: 0,
        notifications: prev.notifications.map((item) => ({ ...item, read: true })),
      }))
      onChanged()
    } catch {
      // the list simply stays as it was; the full page shows errors in detail
    } finally {
      setBusy(false)
    }
  }

  const open = async (item) => {
    if (!item.read) {
      markNotificationRead(token, item.id).then(onChanged, () => {})
    }
    onClose()
    onNavigate(item.link || 'notifications')
  }

  const items = state.status === 'loaded' ? state.notifications.slice(0, SHOWN) : []
  const unread = state.status === 'loaded' ? state.unreadCount ?? 0 : 0

  return (
    <div className="notif-panel" ref={panelRef} role="dialog" aria-label="Notifications">
      <div className="notif-head">
        <h2>Notifications</h2>
        {unread > 0 && <span className="notif-count">{unread} new</span>}
        {unread > 0 && (
          <button type="button" className="notif-link" onClick={markAll} disabled={busy}>
            Mark all as read
          </button>
        )}
      </div>

      <div className="notif-body">
        {state.status === 'loading' && (
          <ul className="notif-list" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <li key={i} className="notif-skeleton"><span /><span /></li>
            ))}
          </ul>
        )}
        {state.status === 'error' && <p className="notif-empty">{state.message}</p>}
        {state.status === 'loaded' && items.length === 0 && (
          <div className="notif-empty">
            <strong>You&apos;re all caught up</strong>
            <span>New updates about your requests and schedule will appear here.</span>
          </div>
        )}
        {items.length > 0 && (
          <ul className="notif-list">
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" className={`notif-item${item.read ? '' : ' is-unread'}`} onClick={() => open(item)}>
                  <span className="notif-dot" aria-hidden="true" />
                  <span className="notif-text">
                    <span className="notif-message">{item.message}</span>
                    <span className="notif-time">
                      {!item.read && <span className="visually-hidden">Unread. </span>}
                      {timeAgo(item.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button type="button" className="notif-footer" onClick={() => { onClose(); onNavigate('notifications') }}>
        View all notifications
      </button>
    </div>
  )
}

export default NotificationsPanel
