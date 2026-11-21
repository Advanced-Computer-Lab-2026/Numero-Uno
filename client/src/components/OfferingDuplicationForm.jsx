import { useEffect, useMemo, useRef, useState } from 'react'
import { duplicateOfferings } from '../api/offeringDuplicationApi'
import {
  academicYears,
  idOf,
  offeringsLabel,
  seasonsIn,
  findTerm,
  validateDuplication,
} from '../utils/offeringDuplication'
import Alert from './ui/Alert'
import Button from './ui/Button'
import SelectField from './ui/SelectField'

const FIELD_IDS = {
  sourceAcademicYear: 'duplicate-source-year',
  sourceSeason: 'duplicate-source-season',
  targetTerm: 'duplicate-target-term',
}

// Req 24: pick the source academic year and season and an existing target term, then copy. Errors appear next to
// their field once the form has been submitted, and clear as soon as the field is fixed.
// `onBusyChange(true/false)` tells the screen around the form when the copy request starts and fails, so it can
// hold its own way out (the back link) meanwhile.
function OfferingDuplicationForm({ token, terms, counts, onDuplicated, onBusyChange = () => {}, onCancel, onSessionExpired }) {
  const [values, setValues] = useState({ sourceAcademicYear: '', sourceSeason: '', targetTerm: '' })
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(null)
  const failureRef = useRef(null)

  const errors = submitted ? validateDuplication(values, terms, counts) : {}

  useEffect(() => {
    if (failure) failureRef.current?.focus()
  }, [failure])

  const yearOptions = useMemo(() => academicYears(terms).map((year) => ({ value: year, label: year })), [terms])
  const seasonOptions = useMemo(
    () =>
      seasonsIn(terms, values.sourceAcademicYear).map((season) => {
        const term = findTerm(terms, values.sourceAcademicYear, season)
        return { value: season, label: `${season} (${offeringsLabel(counts.get(idOf(term)))})` }
      }),
    [counts, terms, values.sourceAcademicYear],
  )
  const targetOptions = useMemo(
    () => terms.map((term) => ({ value: idOf(term), label: `${term.label} (${offeringsLabel(counts.get(idOf(term)))})` })),
    [counts, terms],
  )

  const change = (field) => (event) => {
    const value = event.target.value
    // A different year may not have the chosen season.
    setValues((current) => ({ ...current, [field]: value, ...(field === 'sourceAcademicYear' ? { sourceSeason: '' } : {}) }))
  }

  const submit = async (event) => {
    event.preventDefault()
    setSubmitted(true)
    const problems = validateDuplication(values, terms, counts)
    const first = Object.keys(FIELD_IDS).find((field) => problems[field])
    if (first) {
      document.getElementById(FIELD_IDS[first])?.focus()
      return
    }
    setSaving(true)
    onBusyChange(true)
    setFailure(null)
    try {
      const { duplication } = await duplicateOfferings(token, values)
      onDuplicated(duplication)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else {
        setFailure(error.message)
        setSaving(false)
        onBusyChange(false)
      }
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      {failure && (
        <Alert tone="error" ref={failureRef}>
          {failure}
        </Alert>
      )}
      <div className="field-row">
        <SelectField
          id={FIELD_IDS.sourceAcademicYear}
          label="Source academic year"
          placeholder="Choose a year"
          options={yearOptions}
          value={values.sourceAcademicYear}
          onChange={change('sourceAcademicYear')}
          error={errors.sourceAcademicYear}
          disabled={saving}
        />
        <SelectField
          id={FIELD_IDS.sourceSeason}
          label="Source season"
          placeholder={values.sourceAcademicYear ? 'Choose a season' : 'Choose a year first'}
          options={seasonOptions}
          value={values.sourceSeason}
          onChange={change('sourceSeason')}
          error={errors.sourceSeason}
          disabled={saving || !values.sourceAcademicYear}
        />
      </div>
      <SelectField
        id={FIELD_IDS.targetTerm}
        label="Target term"
        placeholder="Choose a term"
        hint="Courses that already have an offering in this term are skipped, not overwritten."
        options={targetOptions}
        value={values.targetTerm}
        onChange={change('targetTerm')}
        error={errors.targetTerm}
        disabled={saving}
      />
      <div className="form-actions">
        <Button type="submit" loading={saving} loadingText="Duplicating..." loadingStages>
          Duplicate offerings
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export default OfferingDuplicationForm
