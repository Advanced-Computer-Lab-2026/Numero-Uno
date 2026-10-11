import { useCallback, useEffect, useRef, useState } from 'react'
import { logout } from '../api/authApi'
import { clearSession, loadSession, saveSession } from './session'

// How long signing out waits for the server before giving up and signing out locally anyway.
const REVOKE_TIMEOUT_MS = 5000

// Owns the signed-in state for the whole app: { session, signIn, signOut }.
//
// signOut first asks the server to invalidate the user's tokens (POST /auth/logout bumps their tokenVersion),
// so a copied token stops working at once instead of living until it expires. Whether or not that call
// succeeds (offline, server down, token already rejected), the token is always forgotten locally.
//
// The stored session is re-checked whenever the page could be showing something stale, so a signed-out
// user never sees protected content:
//   pageshow (persisted) — the browser restored this page from its back/forward cache, e.g. the Back
//                          button after logging out; the old screen comes back exactly as it was left
//   storage              — another tab logged out (or in) and changed the shared localStorage
//   visibilitychange     — returning to a tab that sat open long enough for its token to expire
export function useSession() {
  const [session, setSession] = useState(loadSession)
  // Lets signOut read the current token without changing identity every time the session changes.
  const sessionRef = useRef(session)
  useEffect(() => {
    sessionRef.current = session
  }, [session])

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

  // `revoke: false` skips the server call, for when the server has already rejected the token (401).
  const signOut = useCallback(async ({ revoke = true } = {}) => {
    const token = sessionRef.current?.token
    if (revoke && token) {
      let timer
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(reject, REVOKE_TIMEOUT_MS)
      })
      try {
        await Promise.race([logout(token), timeout])
      } catch {
        // Offline, server error or timeout: still sign out locally below.
      } finally {
        clearTimeout(timer)
      }
    }
    clearSession()
    setSession(null)
  }, [])

  return { session, signIn, signOut }
}
