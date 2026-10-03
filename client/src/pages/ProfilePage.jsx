import { useEffect, useRef, useState } from 'react'
import { getMyProfile } from '../api/userApi'
import ProfileDetails from '../components/ProfileDetails'
import ProfileSkeleton from '../components/ProfileSkeleton'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { isStudentRole } from '../utils/roles'

// The signed-in user's own profile. Which profile to load is never chosen here: the token alone
// identifies the user on the server.
//   loading -> skeleton in the shape of the details, then the details
//   error   -> message + "Try again"; if the session itself is no longer valid (401) the app logs out
function ProfilePage({ user, token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const headingRef = useRef(null)

  // Arriving from the header link: start at the top of the page for keyboard and screen-reader users.
  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    let cancelled = false
    getMyProfile(token)
      .then(({ profile }) => {
        if (!cancelled) setState({ status: 'loaded', profile })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, attempt, onSessionExpired])

  const retry = () => {
    headingRef.current?.focus() // the Try again button is about to disappear; keep focus on the page
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>
          My profile
        </h1>
        <p className="subtitle">Your account information.</p>
        {state.status === 'loading' && <ProfileSkeleton isStudent={isStudentRole(user.role)} />}
        {state.status === 'loaded' && <ProfileDetails profile={state.profile} />}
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

export default ProfilePage
