// What a list shows when it has nothing to show: what that means, and the next step when there is one
// (UI notes: "empty states that explain and offer a next step").
function EmptyState({ title, children, action = null, icon = 'inbox' }) {
  return (
    <div className="empty-state" role="status">
      <span className="empty-state-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round">
          {icon === 'search' ? (
            <>
              <circle cx="11" cy="11" r="7" />
              <path d="M21 21l-4.3-4.3" />
            </>
          ) : icon === 'check' ? (
            <path d="M20 6L9 17l-5-5" />
          ) : (
            <>
              <path d="M22 12h-6l-2 3h-4l-2-3H2" />
              <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
            </>
          )}
        </svg>
      </span>
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  )
}

export default EmptyState
