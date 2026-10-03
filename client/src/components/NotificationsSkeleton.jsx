import Skeleton from './ui/Skeleton'

// Placeholder in the shape of NotificationList while the notifications load: same rows, same
// separators, and the same heights, so nothing jumps when the real list arrives.
const ROWS = 4
const LINE_HEIGHT = 26 // one line of real text (18px x 1.45): the message and the time
const BADGE_HEIGHT = 25
const BUTTON_HEIGHT = 44

function NotificationsSkeleton() {
  return (
    <div role="status">
      <span className="visually-hidden">Loading your notifications...</span>
      <ul className="notification-list" aria-hidden="true">
        {Array.from({ length: ROWS }, (_, i) => (
          <li key={i} className="notification">
            <div className="notification-body">
              <Skeleton width={i % 2 ? '60%' : '85%'} height={LINE_HEIGHT} />
              <Skeleton width={140} height={LINE_HEIGHT} />
            </div>
            <div className="notification-actions">
              <Skeleton width={62} height={BADGE_HEIGHT} />
              <Skeleton width={128} height={BUTTON_HEIGHT} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default NotificationsSkeleton
