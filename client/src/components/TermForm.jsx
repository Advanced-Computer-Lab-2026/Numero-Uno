import { useEffect, useRef, useState } from 'react'
import { createTerm, updateTerm } from '../api/termApi'
import {
  SEASONS,
  dayToDate,
  getDateOrderProblems,
  isPast,
  isValidAcademicYear,
  isoToLocalDateTime,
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

// Each deadline's usual hint, and the warning that replaces it once the chosen moment has passed. A past
// deadline is allowed (e.g. entering an earlier term), but saving it closes those actions straight away.
const DEADLINE_HINTS = {
  advisingDeadline: {
    hint: 'Your local time. Advising actions are blocked after this moment.',
    warning: 'This moment has already passed. Advising actions are blocked for this term as soon as you save.',
  },
  swapDeadline: {
    hint: "Your local time. Normal students can't request schedule swaps after this moment.",
    warning: "This moment has already passed. Normal students can't request schedule swaps for this term as soon as you save.",
  },
}

const SEASON_OPTIONS = SEASONS.map((season) => ({ value: season, label: season }))

// A saved term as form values (edit mode).
const toFormValues = (term) => ({
  season: term.season,
  academicYear: term.academicYear,
  termStart: term.termStart,
  termEnd: term.termEnd,
  teachingStart: term.teachingStart,
  teachingEnd: term.teachingEnd,
  advisingDeadline: isoToLocalDateTime(term.advisingDeadline),
  swapDeadline: isoToLocalDateTime(term.swapDeadline),
})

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

// The fields whose value differs from the starting one. Both sides go through toPayload, so a deadline nobody
// touched compares equal (and is never re-sent) even though the input dropped its seconds.
const changedFields = (values, initialValues) => {
  const current = toPayload(values)
  const initial = toPayload(initialValues)
  return Object.fromEntries(Object.entries(current).filter(([field, value]) => value !== initial[field]))
}

// The academic term form: "New academic term" (Req 16) or, given a `term`, "Edit academic term" (Req 17).
// Calls onSaved(term) after the server saves it and onCancel() to go back without saving. Problems are shown
// under their field (and focus moves to the first one); a problem only the server can see, e.g. "Winter
// 2026/2027 already exists.", is shown above the form. Editing sends only the fields that changed.
function TermForm({ token, term, onSaved, onCancel, onSessionExpired }) {
  const isEdit = Boolean(term)
  const [initialValues] = useState(() => (term ? toFormValues(term) : EMPTY_VALUES))
  const [values, setValues] = useState(initialValues)
  const [fieldErrors, setFieldErrors] = useState({})
  // { tone, message } above the form — a fresh object each time, so a repeat moves focus to it again.
  const [feedback, setFeedback] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const formRef = useRef(null)
  const alertRef = useRef(null)

  // Something to read above the form: move focus to it so keyboard and screen-reader users hear it.
  useEffect(() => {
    if (feedback) alertRef.current?.focus()
  }, [feedback])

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
    setFeedback(null)

    const errors = validate()
    setFieldErrors(errors)
    const firstInvalid = FIELDS.find((field) => errors[field])
    if (firstInvalid) {
      formRef.current?.elements.namedItem(`term-${firstInvalid}`)?.focus()
      return
    }

    let save = () => createTerm(token, toPayload(values))
    if (isEdit) {
      const changes = changedFields(values, initialValues)
      if (Object.keys(changes).length === 0) {
        setFeedback({ tone: 'info', message: "You haven't changed anything yet." })
        return
      }
      save = () => updateTerm(token, term.id, changes)
    }

    setSubmitting(true)
    try {
      const { term: saved } = await save()
      onSaved(saved)
    } catch (error) {
      if (error.status === 401) {
        onSessionExpired(error.message)
        return
      }
      setFeedback({ tone: 'error', message: error.message })
      setSubmitting(false)
    }
  }

  const edit = (field) => (event) => {
    const { value } = event.target
    setValues((current) => ({ ...current, [field]: value }))
    setFeedback(null)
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

  // A deadline's hint, or its warning when the chosen moment has already passed. Never blocks saving.
  const deadlineHint = (field) => {
    const { hint, warning } = DEADLINE_HINTS[field]
    const moment = values[field] ? localDateTimeToDate(values[field]) : null
    if (!moment || Number.isNaN(moment.getTime()) || !isPast(moment)) return hint
    return <span className="field-warning-text">{warning}</span>
  }

  return (
    <form className="form" ref={formRef} onSubmit={handleSubmit} noValidate>
      {feedback && (
        <Alert tone={feedback.tone} ref={alertRef}>
          {feedback.message}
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
          hint={deadlineHint('advisingDeadline')}
          readOnly={submitting}
        />
        <FormField
          {...fieldProps('swapDeadline')}
          label="Swap deadline"
          type="datetime-local"
          hint={deadlineHint('swapDeadline')}
          readOnly={submitting}
        />
      </div>

      <div className="form-actions">
        <Button type="submit" loading={submitting} loadingText={isEdit ? 'Saving...' : 'Creating...'} loadingStages>
          {isEdit ? 'Save changes' : 'Create term'}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default TermForm
