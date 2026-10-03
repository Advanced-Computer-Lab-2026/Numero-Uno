import { useCallback, useEffect, useState } from 'react'
import { clearSession, loadSession, saveSession } from './session'

// Owns the signed-in state for the whole app: { session, signIn, signOut }.
//
// Logout is client-only on purpose. The API uses stateless JWTs (the server keeps no session list and
// re-reads the user on every request), so there is nothing to clear server-side; signing out means
// forgetting the token here. The token itself stays valid until it expires (JWT_EXPIRES_IN, 1h default).
//
// The stored session is re-checked whenever the page could be showing something stale, so a signed-out
// user never sees protected content:
//   pageshow (persisted) — the browser restored this page from its back/forward cache, e.g. the Back
//                          button after logging out; the old screen comes back exactly as it was left
//   storage              — another tab logged out (or in) and changed the shared localStorage
//   visibilitychange     — returning to a tab that sat open long enough for its token to expire
export function useSession() {
  const [session, setSession] = useState(loadSession)

  useEffect(() => {
    const recheck = () => {
      const stored = loadSession()
      setSession((current) => (stored?.token === current?.token ? current : stored))
    }
    const recheckIfVisible = () => {
      if (document.visibilityState === 'visible') recheck()
    }
    const handlePageShow = (event) => {
      if (event.persisted) recheck()
    }

    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('storage', recheck)
    document.addEventListener('visibilitychange', recheckIfVisible)
    return () => {
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('storage', recheck)
      document.removeEventListener('visibilitychange', recheckIfVisible)
    }
  }, [])

  const signIn = useCallback((newSession) => {
    saveSession(newSession)
    setSession(newSession)
  }, [])

  const signOut = useCallback(() => {
    clearSession()
    setSession(null)
  }, [])

  return { session, signIn, signOut }
}
