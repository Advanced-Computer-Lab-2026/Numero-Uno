const STORAGE_KEY = 'guc.session'

// The token's `exp` claim (seconds). Used only to avoid showing a signed-in screen for a token
// that has already expired — the server remains the real authority on every request.
function isExpired(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()
  } catch {
    return true
  }
}

// A session is { token, user }. Storage can be unavailable or hold junk, so every access is guarded.
export function loadSession() {
  try {
    const session = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (session?.token && session?.user && !isExpired(session.token)) return session
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // fall through: treat as signed out
  }
  return null
}

export function saveSession(session) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  } catch {
    // the session still works in memory for this tab
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // nothing to clear
  }
}
