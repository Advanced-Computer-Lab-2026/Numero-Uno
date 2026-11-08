import { useEffect, useMemo, useState } from 'react'
import { createScheduleTemplate, updateScheduleTemplate, getTemplateOfferings } from '../api/scheduleTemplateApi'
import { MAJORS, MAX_SEMESTER, MIN_SEMESTER } from '../utils/offeringRules'
import { MAX_STUDY_GROUP_LENGTH, SLOT_TYPES, findClash, normalizeStudyGroup, slotId, slotText } from '../utils/templateRules'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Checkbox from './ui/Checkbox'
import FormField from './ui/FormField'
import SelectField from './ui/SelectField'
import Skeleton from './ui/Skeleton'

const SEMESTER_OPTIONS = Array.from({ length: MAX_SEMESTER - MIN_SEMESTER + 1 }, (_, i) => ({
  value: String(MIN_SEMESTER + i),
  label: `Semester ${MIN_SEMESTER + i}`,
}))
const TYPE_LABELS = { lecture: 'Lecture group', tutorial: 'Tutorial group', lab: 'Lab group' }

const offeringId = (offering) => offering.id ?? offering._id

// { [offeringId]: { lecture, tutorial, lab } } for the courses already in the template.
const selectionsOf = (template) =>
  Object.fromEntries(
    (template?.entries ?? [])
      .filter((entry) => entry.offering)
      .map((entry) => [
        entry.offering,
        Object.fromEntries(SLOT_TYPES.map((type) => [type, entry[type]?.id ?? ''])),
      ]),
  )

// Req 28 & 29: the group the template is for, and one lecture, tutorial and lab group of each published
// offering open to that major and semester. The term is chosen on the list page and fixed here.
function ScheduleTemplateForm({ token, term, template, onSaved, onCancel, onSessionExpired }) {
  const [major, setMajor] = useState(template?.major ?? MAJORS[0])
  const [semester, setSemester] = useState(String(template?.semester ?? MIN_SEMESTER))
  const [studyGroup, setStudyGroup] = useState(template?.studyGroup ?? '')
  const [selections, setSelections] = useState(() => selectionsOf(template))
  const [offerings, setOfferings] = useState({ status: 'loading' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    getTemplateOfferings(token, term.id)
      .then(({ offerings: list }) => {
        if (!cancelled) setOfferings({ status: 'loaded', list: list.filter((offering) => offering.published) })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setOfferings({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, term.id, onSessionExpired])

  const eligible = useMemo(
    () =>
      offerings.status === 'loaded'
        ? offerings.list
            .filter((offering) =>
              (offering.eligibleGroups ?? []).some((group) => group.major === major && group.semester === Number(semester)),
            )
            .sort((a, b) => (a.course?.code ?? '').localeCompare(b.course?.code ?? '', 'en', { numeric: true }))
        : [],
    [offerings, major, semester],
  )

  const toggle = (offering, included) =>
    setSelections((current) => {
      const next = { ...current }
      if (included) next[offeringId(offering)] = { lecture: '', tutorial: '', lab: '' }
      else delete next[offeringId(offering)]
      return next
    })

  const choose = (offering, type, value) =>
    setSelections((current) => ({ ...current, [offeringId(offering)]: { ...current[offeringId(offering)], [type]: value } }))

  const included = eligible.filter((offering) => selections[offeringId(offering)])
  const unavailable = Object.keys(selections).filter((id) => !eligible.some((offering) => offeringId(offering) === id))
  const totalCreditHours = included.reduce((sum, offering) => sum + (offering.course?.creditHours ?? 0), 0)

  const validate = () => {
    const found = {}
    if (unavailable.length > 0) {
      found.form = 'Some selected courses are no longer available for this group. Remove them explicitly before saving.'
    }
    if (!normalizeStudyGroup(studyGroup)) {
      found.studyGroup = `Use 1-${MAX_STUDY_GROUP_LENGTH} letters, digits, spaces or dashes, e.g. G1.`
    }
    const chosen = []
    for (const offering of included) {
      const selection = selections[offeringId(offering)]
      for (const type of SLOT_TYPES) {
        const slots = (offering.slots ?? []).filter((slot) => slot.type === type)
        if (slots.length === 0) continue
        const slot = slots.find((candidate) => slotId(candidate) === selection[type])
        if (!slot) found[`${offeringId(offering)}-${type}`] = `Choose a ${type} group.`
        else chosen.push({ code: offering.course?.code ?? 'A course', slot })
      }
    }
    const clash = findClash(chosen)
    if (clash) found.form = clash
    return found
  }

  const submit = async (event) => {
    event.preventDefault()
    if (saving || offerings.status !== 'loaded') return
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length > 0) return

    const body = {
      major,
      semester: Number(semester),
      studyGroup: normalizeStudyGroup(studyGroup),
      entries: included.map((offering) => {
        const selection = selections[offeringId(offering)]
        return {
          offering: offeringId(offering),
          ...Object.fromEntries(SLOT_TYPES.map((type) => [type, selection[type] || null])),
        }
      }),
    }
    setSaving(true)
    try {
      const result = template
        ? await updateScheduleTemplate(token, template.id, body)
        : await createScheduleTemplate(token, { academicTerm: term.id, ...body })
      onSaved(result.template)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setErrors({ form: error.message })
      setSaving(false)
    }
  }

  const groupLocked = template?.assignedStudentCount > 0

  return (
    <form className="form" onSubmit={submit} noValidate>
      {errors.form && <Alert tone="error">{errors.form}</Alert>}
      <p className="details-meta">Academic term: {term.label}</p>
      {groupLocked && (
        <Alert tone="info">
          {template.assignedStudentCount} student{template.assignedStudentCount === 1 ? '' : 's'} follow this template, so
          its major, semester and study group are fixed. Changing slots moves their seats too.
        </Alert>
      )}
      <div className="field-row template-group-row">
        <SelectField
          id="template-major"
          label="Major"
          value={major}
          onChange={(event) => setMajor(event.target.value)}
          options={MAJORS.map((value) => ({ value, label: value }))}
          disabled={groupLocked}
        />
        <SelectField
          id="template-semester"
          label="Semester"
          value={semester}
          onChange={(event) => setSemester(event.target.value)}
          options={SEMESTER_OPTIONS}
          disabled={groupLocked}
        />
      </div>
      <FormField
        id="template-study-group"
        label="Study group"
        hint="For example G1. Each group has one template per term."
        value={studyGroup}
        onChange={(event) => setStudyGroup(event.target.value)}
        error={errors.studyGroup}
        maxLength={MAX_STUDY_GROUP_LENGTH}
        disabled={groupLocked}
        required
      />

      <h2 className="section-heading">Courses</h2>
      {offerings.status === 'loading' && <Skeleton />}
      {offerings.status === 'error' && <Alert tone="error">{offerings.message}</Alert>}
      {offerings.status === 'loaded' && unavailable.length > 0 && (
        <Alert tone="warning">
          {unavailable.length} selected course{unavailable.length === 1 ? ' is' : 's are'} unavailable for this major,
          semester or term. Remove the unavailable selections before saving.
          <Button
            variant="secondary"
            onClick={() => setSelections((current) =>
              Object.fromEntries(Object.entries(current).filter(([id]) => !unavailable.includes(id))),
            )}
          >
            Remove unavailable courses
          </Button>
        </Alert>
      )}
      {offerings.status === 'loaded' && eligible.length === 0 && (
        <Alert tone="info">
          No published course offerings in {term.label} are open to {major} semester {semester}.
        </Alert>
      )}
      {eligible.length > 0 && (
        <ul className="template-courses">
          {eligible.map((offering) => {
            const id = offeringId(offering)
            const selection = selections[id]
            return (
              <li key={id}>
                <Checkbox
                  id={`template-course-${id}`}
                  label={`${offering.course?.code} — ${offering.course?.name} (${offering.course?.creditHours} credit hours)`}
                  checked={Boolean(selection)}
                  onChange={(event) => toggle(offering, event.target.checked)}
                />
                {selection && (
                  <div className="template-slot-choices">
                    {SLOT_TYPES.map((type) => {
                      const slots = (offering.slots ?? []).filter((slot) => slot.type === type)
                      if (slots.length === 0) return null
                      return (
                        <SelectField
                          key={type}
                          id={`template-${id}-${type}`}
                          label={`${offering.course?.code} ${TYPE_LABELS[type].toLowerCase()}`}
                          value={selection[type]}
                          onChange={(event) => choose(offering, type, event.target.value)}
                          placeholder={`Choose a ${type} group`}
                          options={slots.map((slot) => ({
                            value: slotId(slot),
                            label: `${slotText(slot)} (${slot.maxCapacity - slot.assignedStudentCount} seats left)`,
                          }))}
                          error={errors[`${id}-${type}`]}
                        />
                      )
                    })}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <p className="details-meta">
        {included.length} course{included.length === 1 ? '' : 's'}, {totalCreditHours} credit hours.
      </p>

      <div className="form-actions">
        <Button type="submit" disabled={offerings.status !== 'loaded'} loading={saving} loadingText="Saving template...">
          {template ? 'Save changes' : 'Create template'}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default ScheduleTemplateForm
