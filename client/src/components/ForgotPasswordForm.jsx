import { useEffect, useRef, useState } from 'react'
import { requestPasswordReset } from '../api/authApi'
import { isGucEmail, normalizeEmail } from '../utils/emailRules'
import Alert from './ui/Alert'
import Button from './ui/Button'
import FormField from './ui/FormField'

const EMAIL_HINT = 'Use your GUC email (name@guc.edu.eg, or name@student.guc.edu.eg for students).'

// Step 1 of password reset: asks for the email and requests a code.
// Calls onCodeSent(email) once the request is accepted; onBack() returns to the login screen.
function ForgotPasswordForm({ initialEmail = '', onCodeSent, onBack }) {
  const [email, setEmail] = useState(initialEmail)
  const [emailError, setEmailError] = useState('')
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const emailRef = useRef(null)
  const alertRef = useRef(null)

  // Move focus to a failed request's message so it is announced and scrolled into view.
  useEffect(() => {
    if (formError) alertRef.current?.focus()
  }, [formError])

  const handleSubmit = async (event) => {
    event.preventDefault()
    setFormError('')

    const normalized = normalizeEmail(email)
    const error = !email.trim() ? 'Enter your GUC email.' : !isGucEmail(normalized) ? EMAIL_HINT : ''
    setEmailError(error)
    if (error) {
      emailRef.current?.focus()
      return
    }

    setSubmitting(true)
    try {
      await requestPasswordReset(normalized)
      onCodeSent(normalized)
    } catch (err) {
      setFormError(err.message)
      setSubmitting(false)
    }
  }

  const handleEmailChange = (event) => {
    setEmail(event.target.value)
    setEmailError('')
    setFormError('')
  }

  // The input is read-only (not disabled) while sending, so it keeps focus.
  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      {formError && (
        <Alert tone="error" ref={alertRef}>
          {formError}
        </Alert>
      )}

      <FormField
        id="reset-email"
        ref={emailRef}
        label="GUC email"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder="name@guc.edu.eg"
        value={email}
        onChange={handleEmailChange}
        readOnly={submitting}
        error={emailError}
        autoFocus
      />

      <Button type="submit" loading={submitting} loadingText="Sending..." loadingStages block>
        Send code
      </Button>
      <Button variant="link" onClick={onBack}>
        Back to log in
      </Button>
    </form>
  )
}

export default ForgotPasswordForm
