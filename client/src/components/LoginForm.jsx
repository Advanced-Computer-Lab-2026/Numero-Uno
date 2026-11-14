import { useState } from 'react'
import { login } from '../api/authApi'
import { isGucEmail, normalizeEmail } from '../utils/emailRules'

const EMAIL_HINT = 'Use your GUC email (name@guc.edu.eg, or name@student.guc.edu.eg for students).'

// Calls onLoggedIn({ token, user }) after a successful login; everything else stays in here.
// `afterPassword` is optional content shown between the password field and the button (the login page puts its
// "Forgot password?" link there).
function LoginForm({ onLoggedIn, afterPassword = null }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const validate = () => {
    const errors = {}
    if (!email.trim()) errors.email = 'Enter your GUC email.'
    else if (!isGucEmail(normalizeEmail(email))) errors.email = EMAIL_HINT
    if (!password) errors.password = 'Enter your password.'
    return errors
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setFormError('')

    const errors = validate()
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    try {
      onLoggedIn(await login(normalizeEmail(email), password))
    } catch (err) {
      setFormError(err.message)
      setSubmitting(false)
    }
  }

  const clearErrorsOnEdit = (field, setter) => (event) => {
    setter(event.target.value)
    setFormError('')
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      {formError && (
        <p className="message message-error" role="alert">
          {formError}
        </p>
      )}

      <div className="field">
        <label htmlFor="email">GUC email</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          placeholder="GUC email"
          value={email}
          onChange={clearErrorsOnEdit('email', setEmail)}
          disabled={submitting}
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? 'email-error' : undefined}
        />
        {fieldErrors.email && (
          <p className="field-error" id="email-error">
            {fieldErrors.email}
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          placeholder="Password"
          value={password}
          onChange={clearErrorsOnEdit('password', setPassword)}
          disabled={submitting}
          aria-invalid={Boolean(fieldErrors.password)}
          aria-describedby={fieldErrors.password ? 'password-error' : undefined}
        />
        {fieldErrors.password && (
          <p className="field-error" id="password-error">
            {fieldErrors.password}
          </p>
        )}
      </div>

      {afterPassword}

      <button type="submit" className="button" disabled={submitting}>
        {submitting ? 'Signing in…' : 'Log in'}
      </button>
    </form>
  )
}

export default LoginForm
