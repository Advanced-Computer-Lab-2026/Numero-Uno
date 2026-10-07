import { useMemo, useState } from 'react'
import { createCourseOffering, updateCourseOffering } from '../api/courseOfferingApi'
import { MAJORS, MAX_SEMESTER, MIN_SEMESTER, validateOffering } from '../utils/offeringRules'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Checkbox from './ui/Checkbox'
import Fieldset from './ui/Fieldset'
import FormField from './ui/FormField'
import SelectField from './ui/SelectField'

function CourseOfferingForm({ token, courses, terms, instructors, offering, onSaved, onCancel, onSessionExpired }) {
  const isEdit = Boolean(offering)
  const [values, setValues] = useState(() => ({
    course: offering?.course?.id ?? offering?.course?._id ?? '',
    academicTerm: offering?.academicTerm?.id ?? offering?.academicTerm?._id ?? '',
    instructors: (offering?.instructors ?? []).map((item) => item.id ?? item._id),
    eligibleGroups: (offering?.eligibleGroups ?? []).map((group) => ({ major: group.major, semester: String(group.semester) })),
  }))
  const [errors, setErrors] = useState({})
  const [feedback, setFeedback] = useState(null)
  const [saving, setSaving] = useState(false)

  const courseOptions = useMemo(() => courses.map((course) => ({ value: course.id ?? course._id, label: `${course.code} — ${course.name}` })), [courses])
  const termOptions = useMemo(() => terms.map((term) => ({ value: term.id ?? term._id, label: term.label ?? `${term.season} ${term.academicYear}` })), [terms])

  const toggleInstructor = (id) => setValues((current) => ({ ...current, instructors: current.instructors.includes(id) ? current.instructors.filter((item) => item !== id) : [...current.instructors, id] }))
  const toggleGroup = (major) => setValues((current) => ({
    ...current,
    eligibleGroups: current.eligibleGroups.some((group) => group.major === major)
      ? current.eligibleGroups.filter((group) => group.major !== major)
      : [...current.eligibleGroups, { major, semester: '' }],
  }))
  const setGroupSemester = (major, semester) => setValues((current) => ({ ...current, eligibleGroups: current.eligibleGroups.map((group) => group.major === major ? { ...group, semester } : group) }))

  const submit = async (event) => {
    event.preventDefault()
    const nextErrors = validateOffering(values)
    const groups = values.eligibleGroups.map((group) => ({ ...group, semester: Number(group.semester) }))
    if (groups.some((group) => !Number.isInteger(group.semester) || group.semester < MIN_SEMESTER || group.semester > MAX_SEMESTER)) nextErrors.eligibleGroups = `Each eligible group needs a semester from ${MIN_SEMESTER} to ${MAX_SEMESTER}.`
    if (values.instructors.length > 10) nextErrors.instructors = 'Choose no more than 10 instructors.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    setSaving(true)
    setFeedback(null)
    try {
      const body = { ...values, eligibleGroups: groups }
      const result = isEdit ? await updateCourseOffering(token, offering.id ?? offering._id, body) : await createCourseOffering(token, body)
      onSaved(result.offering)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setFeedback({ tone: 'error', message: error.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      {feedback && <Alert tone={feedback.tone}>{feedback.message}</Alert>}
      <SelectField id="offering-course" label="Course" placeholder="Choose a course" options={courseOptions} value={values.course} onChange={(event) => setValues({ ...values, course: event.target.value })} error={errors.course} disabled={saving || isEdit} />
      <SelectField id="offering-term" label="Academic term" placeholder="Choose a term" options={termOptions} value={values.academicTerm} onChange={(event) => setValues({ ...values, academicTerm: event.target.value })} error={errors.academicTerm} disabled={saving || isEdit} />

      <Fieldset legend="Eligible groups" hint="Select at least one major and semester group." error={errors.eligibleGroups}>
        {MAJORS.map((major) => {
          const group = values.eligibleGroups.find((item) => item.major === major)
          return <div className="offering-group-row" key={major}>
            <Checkbox id={`offering-major-${major}`} label={major} checked={Boolean(group)} onChange={() => toggleGroup(major)} disabled={saving} />
            <FormField id={`offering-semester-${major}`} label={`Semester for ${major}`} type="number" min={MIN_SEMESTER} max={MAX_SEMESTER} step="1" value={group?.semester ?? ''} onChange={(event) => setGroupSemester(major, event.target.value)} disabled={!group || saving} />
          </div>
        })}
      </Fieldset>

      <Fieldset legend="Instructors" hint="Optional. You can select up to 10.">
        <div className="checkbox-row">
          {instructors.map((instructor) => {
            const id = instructor.id ?? instructor._id
            return <Checkbox key={id} id={`offering-instructor-${id}`} label={instructor.fullName ?? instructor.email} checked={values.instructors.includes(id)} onChange={() => toggleInstructor(id)} disabled={saving} />
          })}
        </div>
        {errors.instructors && <p className="field-error">{errors.instructors}</p>}
      </Fieldset>

      <div className="form-actions">
        <Button type="submit" loading={saving} loadingText={isEdit ? 'Saving...' : 'Creating...'}>{isEdit ? 'Save changes' : 'Create offering'}</Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </form>
  )
}

export default CourseOfferingForm
