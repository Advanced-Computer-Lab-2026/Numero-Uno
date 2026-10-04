import { useEffect, useRef, useState } from 'react'
import { createCourse } from '../api/courseApi'
import {
  COURSE_TYPE_OPTIONS,
  MAJORS,
  MAX_CREDIT_HOURS,
  MAX_NAME_LENGTH,
  MAX_SEMESTER,
  MIN_CREDIT_HOURS,
  MIN_SEMESTER,
  isWholeNumberBetween,
  normalizeCourseCode,
} from '../utils/courseRules'
import { SEASONS } from '../utils/termRules'
import PrerequisitePicker from './PrerequisitePicker'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Checkbox from './ui/Checkbox'
import Fieldset from './ui/Fieldset'
import FormField from './ui/FormField'
import SelectField from './ui/SelectField'

const EMPTY_VALUES = {
  code: '',
  name: '',
  creditHours: '',
  type: '',
  majors: Object.fromEntries(MAJORS.map((major) => [major, { selected: false, semester: '' }])),
  seasons: [],
  prerequisites: [], // course ids
}

// Error keys in page order, each with the element that receives focus when it is the first problem.
const FOCUS_TARGETS = {
  code: 'course-code',
  name: 'course-name',
  creditHours: 'course-creditHours',
  type: 'course-type',
  majors: `course-major-${MAJORS[0]}`,
  ...Object.fromEntries(MAJORS.map((major) => [`semester-${major}`, `course-semester-${major}`])),
  seasons: `course-season-${SEASONS[0]}`,
}

// What the server expects: a normalized code, numbers as numbers, majors and seasons in a fixed order.
const toPayload = (values) => ({
  code: normalizeCourseCode(values.code),
  name: values.name.trim(),
  creditHours: Number(values.creditHours),
  type: values.type,
  majors: MAJORS.filter((major) => values.majors[major].selected).map((major) => ({
    major,
    semester: Number(values.majors[major].semester),
  })),
  seasons: SEASONS.filter((season) => values.seasons.includes(season)),
  prerequisites: values.prerequisites,
})

// Req 18: the "New course" form. `courses` is the current catalogue, offered as prerequisites. Calls
// onSaved(course) after the server creates it and onCancel() to go back without saving. Problems are shown
// under their field (and focus moves to the first one); a problem only the server can see, e.g.
// "CSEN 102 already exists.", is shown above the form.
function CourseForm({ token, courses, onSaved, onCancel, onSessionExpired }) {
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
    if (!values.code.trim()) errors.code = 'Enter the course code, e.g. CSEN 102.'
    else if (!normalizeCourseCode(values.code)) errors.code = 'Use the department letters and number, e.g. CSEN 102.'

    if (!values.name.trim()) errors.name = 'Enter the course name.'
    else if (values.name.trim().length > MAX_NAME_LENGTH) errors.name = `Use at most ${MAX_NAME_LENGTH} characters.`

    if (values.creditHours === '') errors.creditHours = 'Enter the credit hours.'
    else if (!isWholeNumberBetween(Number(values.creditHours), MIN_CREDIT_HOURS, MAX_CREDIT_HOURS)) {
      errors.creditHours = `Use a whole number from ${MIN_CREDIT_HOURS} to ${MAX_CREDIT_HOURS}.`
    }

    if (!values.type) errors.type = 'Choose a course type.'

    const chosenMajors = MAJORS.filter((major) => values.majors[major].selected)
    if (chosenMajors.length === 0) errors.majors = 'Choose at least one major.'
    chosenMajors.forEach((major) => {
      const { semester } = values.majors[major]
      if (semester === '') errors[`semester-${major}`] = 'Enter the recommended semester.'
      else if (!isWholeNumberBetween(Number(semester), MIN_SEMESTER, MAX_SEMESTER)) {
        errors[`semester-${major}`] = `Use a semester from ${MIN_SEMESTER} to ${MAX_SEMESTER}.`
      }
    })

    if (values.seasons.length === 0) errors.seasons = 'Choose at least one offering season.'
    return errors
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setFormError(null)

    const errors = validate()
    setFieldErrors(errors)
    const firstInvalid = Object.keys(FOCUS_TARGETS).find((key) => errors[key])
    if (firstInvalid) {
      formRef.current?.elements.namedItem(FOCUS_TARGETS[firstInvalid])?.focus()
      return
    }

    setSubmitting(true)
    try {
      const { course } = await createCourse(token, toPayload(values))
      onSaved(course)
    } catch (error) {
      if (error.status === 401) {
        onSessionExpired(error.message)
        return
      }
      setFormError({ message: error.message })
      setSubmitting(false)
    }
  }

  // Applies a change to the values and clears the errors it could have fixed.
  const update = (change, clearKeys) => {
    setValues((current) => ({ ...current, ...change(current) }))
    setFormError(null)
    setFieldErrors((current) => ({ ...current, ...Object.fromEntries(clearKeys.map((key) => [key, undefined])) }))
  }

  const textProps = (field) => ({
    id: `course-${field}`,
    value: values[field],
    onChange: (event) => {
      const { value } = event.target
      update(() => ({ [field]: value }), [field])
    },
    error: fieldErrors[field],
    readOnly: submitting,
  })

  const setMajor = (major, change) =>
    update(
      (current) => ({ majors: { ...current.majors, [major]: { ...current.majors[major], ...change } } }),
      ['majors', `semester-${major}`],
    )

  const toggleSeason = (season) =>
    update(
      (current) => ({
        seasons: current.seasons.includes(season)
          ? current.seasons.filter((s) => s !== season)
          : [...current.seasons, season],
      }),
      ['seasons'],
    )

  return (
    <form className="form" ref={formRef} onSubmit={handleSubmit} noValidate>
      {formError && (
        <Alert tone="error" ref={alertRef}>
          {formError.message}
        </Alert>
      )}

      <div className="field-row">
        <FormField
          {...textProps('code')}
          label="Course code"
          placeholder="CSEN 102"
          hint="e.g. CSEN 102, or CHEMp 102 for a practical part."
          autoComplete="off"
        />
        <FormField
          {...textProps('creditHours')}
          label="Credit hours"
          type="number"
          inputMode="numeric"
          min={MIN_CREDIT_HOURS}
          max={MAX_CREDIT_HOURS}
          step={1}
        />
      </div>

      <FormField {...textProps('name')} label="Course name" placeholder="Introduction to Computer Science" />

      <div className="field-row">
        <SelectField
          id="course-type"
          label="Course type"
          placeholder="Choose a type"
          options={COURSE_TYPE_OPTIONS}
          value={values.type}
          onChange={(event) => {
            const { value } = event.target
            update(() => ({ type: value }), ['type'])
          }}
          error={fieldErrors.type}
          disabled={submitting}
        />
      </div>

      <Fieldset
        id="course-majors"
        legend="Majors and recommended semester"
        hint="Tick each major that studies this course and give its recommended semester. They can differ, e.g. DMET 502 is semester 5 for DMET and 7 for CS."
        error={fieldErrors.majors}
      >
        {MAJORS.map((major) => {
          const { selected, semester } = values.majors[major]
          return (
            <div className="major-row" key={major}>
              <Checkbox
                id={`course-major-${major}`}
                label={major}
                checked={selected}
                onChange={(event) => setMajor(major, { selected: event.target.checked })}
                disabled={submitting}
              />
              <FormField
                id={`course-semester-${major}`}
                label={
                  <>
                    Recommended semester<span className="visually-hidden"> for {major}</span>
                  </>
                }
                type="number"
                inputMode="numeric"
                min={MIN_SEMESTER}
                max={MAX_SEMESTER}
                step={1}
                value={semester}
                onChange={(event) => setMajor(major, { semester: event.target.value })}
                error={fieldErrors[`semester-${major}`]}
                disabled={!selected}
                readOnly={submitting}
              />
            </div>
          )
        })}
      </Fieldset>

      <Fieldset
        id="course-seasons"
        legend="Offering seasons"
        hint="The terms in which this course is taught."
        error={fieldErrors.seasons}
      >
        <div className="checkbox-row">
          {SEASONS.map((season) => (
            <Checkbox
              key={season}
              id={`course-season-${season}`}
              label={season}
              checked={values.seasons.includes(season)}
              onChange={() => toggleSeason(season)}
              disabled={submitting}
            />
          ))}
        </div>
      </Fieldset>

      <Fieldset
        id="course-prerequisites"
        legend="Prerequisites"
        hint="Optional. Courses a student must pass before taking this one."
      >
        <PrerequisitePicker
          id="course-prerequisites"
          courses={courses}
          selected={values.prerequisites}
          onChange={(prerequisites) => update(() => ({ prerequisites }), [])}
          disabled={submitting}
        />
      </Fieldset>

      <div className="form-actions">
        <Button type="submit" loading={submitting} loadingText="Adding..." loadingStages>
          Add course
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default CourseForm
