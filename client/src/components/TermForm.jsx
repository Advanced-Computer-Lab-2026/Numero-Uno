import { useEffect, useRef, useState } from 'react'
import { createTerm } from '../api/termApi'
import {
  SEASONS,
  dayToDate,
  getDateOrderProblems,
  isValidAcademicYear,
  localDateTimeToDate,
} from '../utils/termRules'
import Alert from './ui/Alert'
import Button from './ui/Button'
import FormField from './ui/FormField'
import SelectField from './ui/SelectField'

const EMPTY_VALUES = {
  season: '',
  academicYear: '',
  termStart: '',
  termEnd: '',
  teachingStart: '',
  teachingEnd: '',
  advisingDeadline: '',
  swapDeadline: '',
}

// Also the order fields are checked in, so focus goes to the first problem on the page.
const FIELDS = Object.keys(EMPTY_VALUES)

const REQUIRED_MESSAGES = {
  season: 'Choose a season.',
  academicYear: 'Enter the academic year, e.g. 2026/2027.',
  termStart: 'Enter the term start date.',
  termEnd: 'Enter the term end date.',
  teachingStart: 'Enter the teaching start date.',
  teachingEnd: 'Enter the teaching end date.',
  advisingDeadline: 'Enter the advising deadline.',
  swapDeadline: 'Enter the swap deadline.',
}

const SEASON_OPTIONS = SEASONS.map((season) => ({ value: season, label: season }))

const toDates = (values) => ({
  termStart: dayToDate(values.termStart),
  termEnd: dayToDate(values.termEnd),
  teachingStart: dayToDate(values.teachingStart),
  teachingEnd: dayToDate(values.teachingEnd),
  advisingDeadline: localDateTimeToDate(values.advisingDeadline),
  swapDeadline: localDateTimeToDate(values.swapDeadline),
})

// What the server expects: calendar days as typed, deadlines as exact moments (ISO, so no time zone guessing).
const toPayload = (values) => ({
  season: values.season,
  academicYear: values.academicYear.trim(),
  termStart: values.termStart,
  termEnd: values.termEnd,
  teachingStart: values.teachingStart,
  teachingEnd: values.teachingEnd,
  advisingDeadline: localDateTimeToDate(values.advisingDeadline).toISOString(),
  swapDeadline: localDateTimeToDate(values.swapDeadline).toISOString(),
})

// Req 16: the "New academic term" form. Calls onCreated(term) after the server creates it and onCancel()
// to go back without saving. Problems are shown under their field (and focus moves to the first one);
// a problem only the server can see, e.g. "Winter 2026/2027 already exists.", is shown above the form.
function TermForm({ token, onCreated, onCancel, onSessionExpired }) {
  const [values, setValues] = useState(EMPTY_VALUES)
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState(null) // { message } — a fresh object each time, so a repeat refocuses
  const [submitting, setSubmitting] = useState(false)
  const formRef = useRef(null)
  const alertRef = useRef(null)

  // A server-side problem: move focus to it so keyboard and screen-reader users hear it.
  useEffect(() => {
    if (formError) alertRef.current?.focus()
  }, [formError])

  const validate = () => {
    const errors = {}
    FIELDS.forEach((field) => {
      if (!values[field].trim()) errors[field] = REQUIRED_MESSAGES[field]
    })
    if (!errors.academicYear && !isValidAcademicYear(values.academicYear.trim())) {
      errors.academicYear = 'Use two consecutive years, e.g. 2026/2027.'
    }
    // The dates can only be compared once every one of them is filled in.
    if (Object.keys(errors).length === 0) {
      getDateOrderProblems(toDates(values)).forEach(({ field, message }) => {
        errors[field] ??= message
      })
    }
    return errors
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setFormError(null)

    const errors = validate()
    setFieldErrors(errors)
    const firstInvalid = FIELDS.find((field) => errors[field])
    if (firstInvalid) {
      formRef.current?.elements.namedItem(`term-${firstInvalid}`)?.focus()
      return
    }

    setSubmitting(true)
    try {
      const { term } = await createTerm(token, toPayload(values))
      onCreated(term)
    } catch (error) {
      if (error.status === 401) {
        onSessionExpired(error.message)
        return
      }
      setFormError({ message: error.message })
      setSubmitting(false)
    }
  }

  const edit = (field) => (event) => {
    const { value } = event.target
    setValues((current) => ({ ...current, [field]: value }))
    setFormError(null)
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  // The props every field shares. Inputs are read-only (not disabled) while saving, so the focused field
  // keeps focus; a <select> has no read-only state, so it is disabled instead.
  const fieldProps = (field) => ({
    id: `term-${field}`,
    value: values[field],
    onChange: edit(field),
    error: fieldErrors[field],
  })

  return (
    <form className="form" ref={formRef} onSubmit={handleSubmit} noValidate>
      {formError && (
        <Alert tone="error" ref={alertRef}>
          {formError.message}
        </Alert>
      )}

      <div className="field-row">
        <SelectField
          {...fieldProps('season')}
          label="Season"
          placeholder="Choose a season"
          options={SEASON_OPTIONS}
          disabled={submitting}
        />
        <FormField
          {...fieldProps('academicYear')}
          label="Academic year"
          placeholder="2026/2027"
          hint="Two consecutive years, e.g. 2026/2027."
          autoComplete="off"
          readOnly={submitting}
        />
      </div>

      <div className="field-row">
        <FormField {...fieldProps('termStart')} label="Term start" type="date" readOnly={submitting} />
        <FormField {...fieldProps('termEnd')} label="Term end" type="date" readOnly={submitting} />
      </div>

      <div className="field-row">
        <FormField
          {...fieldProps('teachingStart')}
          label="Teaching start"
          type="date"
          hint="Within the term."
          readOnly={submitting}
        />
        <FormField
          {...fieldProps('teachingEnd')}
          label="Teaching end"
          type="date"
          hint="Within the term."
          readOnly={submitting}
        />
      </div>

      <div className="field-row">
        <FormField
          {...fieldProps('advisingDeadline')}
          label="Advising deadline"
          type="datetime-local"
          hint="Your local time. Advising actions are blocked after this moment."
          readOnly={submitting}
        />
        <FormField
          {...fieldProps('swapDeadline')}
          label="Swap deadline"
          type="datetime-local"
          hint="Your local time. Normal students can't request schedule swaps after this moment."
          readOnly={submitting}
        />
      </div>

      <div className="form-actions">
        <Button type="submit" loading={submitting} loadingText="Creating..." loadingStages>
          Create term
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default TermForm
