import { useEffect, useRef, useState } from 'react'
import ForgotPasswordForm from '../components/ForgotPasswordForm'
import LoginForm from '../components/LoginForm'
import LoginVisual from '../components/LoginVisual'
import NavIcon from '../components/NavIcon'
import ResetPasswordForm from '../components/ResetPasswordForm'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'

// How long the page keeps its `login-entering` class: a little longer than the entrance animation in App.css
// (about 580ms in total).
const ENTRANCE_MS = 700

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

  // The entrance animation runs only while the page has `login-entering`, which is removed once it has played. So it
  // plays once when the page opens, not again for re-renders, error messages or switching to the reset views.
  const [entering, setEntering] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setEntering(false), ENTRANCE_MS)
    return () => clearTimeout(timer)
  }, [])

  const goToLogin = () => setView('login')

  // Each view's title and one-line explanation, shown above its form.
  const intro = {
    login: ['Welcome back!', 'Log in with your GUC email and password.'],
    request: ['Reset your password', 'Enter your GUC email and we will send you a 6-digit code.'],
    reset: ['Set a new password', `Enter the 6-digit code we emailed to ${resetEmail}, then choose a new password.`],
  }[view]

  return (
    <main className={`page login-page${entering ? ' login-entering' : ''}`}>
      <LoginVisual />
      <section className="login-panel">
        <span className="login-logo" aria-hidden="true">
          <NavIcon name="app" />
        </span>
        {/* The app name is the page's h1; each view's own title is the h2 that takes focus. */}
        <h1 className="login-app-name">University Scheduling System</h1>
        <h2 ref={headingRef} tabIndex={-1}>
          {intro[0]}
        </h2>
        <p className="subtitle">{intro[1]}</p>

        {view === 'login' && (
          <>
            {notice && <Alert tone={notice.tone}>{notice.message}</Alert>}
            <LoginForm
              onLoggedIn={onLoggedIn}
              afterPassword={
                <p className="login-forgot">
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
              }
            />
          </>
        )}

        {view === 'request' && (
          <ForgotPasswordForm
            initialEmail={resetEmail}
            onCodeSent={(email) => {
              setResetEmail(email)
              setView('reset')
            }}
            onBack={goToLogin}
          />
        )}

        {view === 'reset' && (
          <ResetPasswordForm
            email={resetEmail}
            onDone={() => {
              setNotice({ tone: 'success', message: 'Your password has been reset. Log in with your new password.' })
              goToLogin()
            }}
            onChangeEmail={() => setView('request')}
          />
        )}
      </section>
    </main>
  )
}

export default LoginPage
