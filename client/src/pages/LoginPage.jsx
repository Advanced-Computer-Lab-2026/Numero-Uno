import { useEffect, useRef, useState } from 'react'
import ForgotPasswordForm from '../components/ForgotPasswordForm'
import LoginForm from '../components/LoginForm'
import ResetPasswordForm from '../components/ResetPasswordForm'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'

// The signed-out area. It switches between three views with plain state, so every step has an
// explicit button back to the previous one (no reliance on the browser back button):
//   login -> request a code -> enter code + new password -> login (with a success notice)
// `initialNotice` is an optional { tone, message } shown above the form (tone: see Alert).
function LoginPage({ onLoggedIn, initialNotice = null }) {
  const [view, setView] = useState('login')
  const [resetEmail, setResetEmail] = useState('')
  const [notice, setNotice] = useState(initialNotice)

  // When the view changes the button that was clicked disappears; put focus on the new heading
  // (skipping the first render) so keyboard and screen-reader users start at the top of the new view.
  const headingRef = useRef(null)
  const isFirstRender = useRef(true)
  useEffect(() => {
    if (isFirstRender.current) isFirstRender.current = false
    else headingRef.current?.focus()
  }, [view])

  const goToLogin = () => setView('login')
  const heading = (text) => (
    <h1 ref={headingRef} tabIndex={-1}>
      {text}
    </h1>
  )

  return (
    <main className="page">
      <section className="card">
        {view === 'login' && (
          <>
            {heading('University Scheduling System')}
            <p className="subtitle">Log in with your GUC email and password.</p>
            {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
            <LoginForm onLoggedIn={onLoggedIn} />
            <p className="page-link">
              <Button
                variant="link"
                onClick={() => {
                  setNotice(null)
                  setView('request')
                }}
              >
                Forgot password?
              </Button>
            </p>
          </>
        )}

        {view === 'request' && (
          <>
            {heading('Reset your password')}
            <p className="subtitle">Enter your GUC email and we will send you a 6-digit code.</p>
            <ForgotPasswordForm
              initialEmail={resetEmail}
              onCodeSent={(email) => {
                setResetEmail(email)
                setView('reset')
              }}
              onBack={goToLogin}
            />
          </>
        )}

        {view === 'reset' && (
          <>
            {heading('Set a new password')}
            <p className="subtitle">Enter the 6-digit code we emailed to {resetEmail}, then choose a new password.</p>
            <ResetPasswordForm
              email={resetEmail}
              onDone={() => {
                setNotice({ tone: 'success', message: 'Your password has been reset. Log in with your new password.' })
                goToLogin()
              }}
              onChangeEmail={() => setView('request')}
            />
          </>
        )}
      </section>
    </main>
  )
}

export default LoginPage
