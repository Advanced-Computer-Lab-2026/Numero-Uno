import { useEffect, useRef, useState } from 'react'
import { requestPasswordReset, resetPassword } from '../api/authApi'
import { PASSWORD_REQUIREMENTS, getPasswordProblems } from '../utils/passwordRules'
import Alert from './ui/Alert'
import Button from './ui/Button'
import FormField from './ui/FormField'

const OTP_LENGTH = 6

// Step 2 of password reset: the emailed code plus a new password.
// Calls onDone() after a successful reset; onChangeEmail() goes back one step (to the email form).
function ResetPasswordForm({ email, onDone, onChangeEmail }) {
  const [otp, setOtp] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [feedback, setFeedback] = useState({
    tone: 'success',
    text: `We sent a ${OTP_LENGTH}-digit code if that email belongs to an active account.`,
  })
  const [submitting, setSubmitting] = useState(false)
  const [resending, setResending] = useState(false)
  const busy = submitting || resending

  const otpRef = useRef(null)
  const newPasswordRef = useRef(null)
  const confirmPasswordRef = useRef(null)
  const alertRef = useRef(null)
  const focusAlertNext = useRef(false)

  // After an action finishes, move focus to its result so keyboard/screen-reader users hear it and
  // it is scrolled into view (the alert sits at the top of a form that can be taller than a phone screen).
  useEffect(() => {
    if (feedback && focusAlertNext.current) alertRef.current?.focus()
    focusAlertNext.current = false
  }, [feedback])

  const showFeedback = (tone, text) => {
    focusAlertNext.current = true
    setFeedback({ tone, text })
  }

  const validate = () => {
    const errors = {}
    if (otp.length !== OTP_LENGTH) errors.otp = `Enter the ${OTP_LENGTH}-digit code from the email.`
    const problems = getPasswordProblems(newPassword)
    if (!newPassword) errors.newPassword = 'Enter a new password.'
    else if (problems.length > 0) errors.newPassword = problems.join(' ')
    if (!confirmPassword) errors.confirmPassword = 'Enter your new password again.'
    else if (confirmPassword !== newPassword) errors.confirmPassword = 'The two passwords do not match.'
    return errors
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setFeedback(null)

    const errors = validate()
    setFieldErrors(errors)
    const firstInvalid = [
      ['otp', otpRef],
      ['newPassword', newPasswordRef],
      ['confirmPassword', confirmPasswordRef],
    ].find(([field]) => errors[field])
    if (firstInvalid) {
      firstInvalid[1].current?.focus()
      return
    }

    setSubmitting(true)
    try {
      await resetPassword(email, otp, newPassword)
      onDone()
    } catch (err) {
      showFeedback('error', err.message)
      setSubmitting(false)
    }
  }

  const handleResend = async () => {
    setFeedback(null)
    setResending(true)
    try {
      await requestPasswordReset(email)
      setOtp('')
      setFieldErrors({})
      showFeedback('success', 'A new code is on its way. Any earlier code no longer works.')
    } catch (err) {
      showFeedback('error', err.message)
    } finally {
      setResending(false)
    }
  }

  const edit = (field, setter, transform = (value) => value) => (event) => {
    setter(transform(event.target.value))
    setFeedback(null)
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  // Inputs are read-only (not disabled) while a request runs, so the focused field keeps focus.
  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      {feedback && (
        <Alert tone={feedback.tone} ref={alertRef}>
          {feedback.text}
        </Alert>
      )}

      <FormField
        id="reset-otp"
        ref={otpRef}
        label="6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={OTP_LENGTH}
        placeholder="123456"
        value={otp}
        onChange={edit('otp', setOtp, (value) => value.replace(/\D/g, ''))}
        readOnly={busy}
        error={fieldErrors.otp}
        autoFocus
      />
      <FormField
        id="reset-new-password"
        ref={newPasswordRef}
        label="New password"
        type="password"
        autoComplete="new-password"
        hint={PASSWORD_REQUIREMENTS}
        value={newPassword}
        onChange={edit('newPassword', setNewPassword)}
        readOnly={busy}
        error={fieldErrors.newPassword}
      />
      <FormField
        id="reset-confirm-password"
        ref={confirmPasswordRef}
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={edit('confirmPassword', setConfirmPassword)}
        readOnly={busy}
        error={fieldErrors.confirmPassword}
      />

      <Button type="submit" loading={submitting} loadingText="Resetting..." loadingStages disabled={resending} block>
        Reset password
      </Button>
      <div className="form-links">
        <Button
          variant="link"
          onClick={handleResend}
          loading={resending}
          loadingText="Sending..."
          loadingStages
          disabled={submitting}
        >
          Send a new code
        </Button>
        <Button variant="link" onClick={onChangeEmail}>
          Use a different email
        </Button>
      </div>
    </form>
  )
}

export default ResetPasswordForm
