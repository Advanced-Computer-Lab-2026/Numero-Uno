import Badge from './ui/Badge'
import Button from './ui/Button'
import { formatNotificationTime, notificationLink } from '../utils/notificationDisplay'

// The loaded notifications, one row each: message, time, a read/unread Badge and (for unread ones) a
// "Mark as read" button.
//   pending       — what is being saved right now: an id, 'all', or null. While something is pending every
//                   action button is disabled, so two requests can't race; only the one in flight shows
//                   its loading text.
//   registerItem  — ref callback (id, element) so the page can put focus back on a row after its
//                   button disappears.
//   role, onOpenLink — Req 117: a notification about a request or schedule links to the page that shows it
//                   ("Open Swap requests"), when the signed-in role has that page. Opening it leaves the
//                   notification as it is; "Mark as read" is still the one way to mark it.
function NotificationList({ notifications, pending, onMarkRead, registerItem, role, onOpenLink }) {
  return (
    <ul className="notification-list">
      {notifications.map((n) => {
        const link = onOpenLink ? notificationLink(n.link, role) : null
        return (
          <li
            key={n.id}
            ref={(el) => registerItem(n.id, el)}
            tabIndex={-1}
            className={n.read ? 'notification' : 'notification notification-unread'}
          >
            <div className="notification-body">
              <p className="notification-message">{n.message}</p>
              <time className="details-meta" dateTime={n.createdAt}>
                {formatNotificationTime(n.createdAt)}
              </time>
              {link && (
                <Button
                  variant="link"
                  className="inline-link"
                  onClick={() => onOpenLink(link.page)}
                  aria-label={`Open ${link.label}: ${n.message}`}
                >
                  Open {link.label}
                </Button>
              )}
            </div>
            <div className="notification-actions">
              <Badge tone={n.read ? 'neutral' : 'accent'}>{n.read ? 'Read' : 'Unread'}</Badge>
              {!n.read && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onMarkRead(n.id)}
                  loading={pending === n.id}
                  loadingText="Marking..."
                  loadingStages
                  disabled={pending !== null}
                  aria-label={`Mark as read: ${n.message}`}
                >
                  Mark as read
                </Button>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export default NotificationList
