import { useMemo, useState } from 'react'
import { electivesText, evaluatePlan, isOverLimit, limitText, termKey, toTermsPayload } from '../utils/graduationPlanRules'
import Alert from './ui/Alert'
import Badge from './ui/Badge'
import Button from './ui/Button'

// Req 103: place each remaining course, and the electives that bring the student to the curriculum's two, in one
// of the next Winter, Spring and Summer terms. Problems are explained as the Advisor plans; the server checks the
// same rules again on save.
//   options           the planning options from getPlanningOptions
//   initialAssignment course id -> term key, when editing a saved plan
//   onSave(terms)     called with the request body's terms
//   allowIncomplete   whether a plan with unassigned courses or missing electives may be saved
function GraduationPlanEditor({ options, initialAssignment = {}, onSave, saving = false, error, saveLabel, allowIncomplete = false, children }) {
  const [assignment, setAssignment] = useState(initialAssignment)
  const evaluation = useMemo(() => evaluatePlan(options, assignment), [options, assignment])
  const { terms, unassigned, electivesMissing, problems } = evaluation
  const canSave = problems.length === 0 && (allowIncomplete || (unassigned.length === 0 && electivesMissing === 0))

  const place = (courseId) => (event) => setAssignment((current) => ({ ...current, [courseId]: event.target.value }))

  const courseRows = (courses) =>
    courses.map((course) => (
      <tr key={course.id}>
        <th scope="row">{course.code}</th>
        <td>{course.name}</td>
        <td>{course.creditHours}</td>
        <td>{course.seasons.join(', ')}</td>
        <td>{course.prerequisites?.length ? course.prerequisites.map((p) => p.code).join(', ') : '—'}</td>
        <td>
          <label className="visually-hidden" htmlFor={`term-${course.id}`}>
            Term for {course.code}
          </label>
          <select id={`term-${course.id}`} className="input" value={assignment[course.id] ?? ''} onChange={place(course.id)}>
            <option value="">Not assigned</option>
            {options.terms.map((term) => (
              <option key={termKey(term)} value={termKey(term)}>
                {termKey(term)}
              </option>
            ))}
          </select>
        </td>
      </tr>
    ))

  const courseTable = (caption, courses) => (
    <div className="account-table-wrap">
      <table className="account-table plan-course-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Code</th>
            <th scope="col">Course</th>
            <th scope="col">Hours</th>
            <th scope="col">Offered</th>
            <th scope="col">Prerequisites</th>
            <th scope="col">Term</th>
          </tr>
        </thead>
        <tbody>{courseRows(courses)}</tbody>
      </table>
    </div>
  )

  const submit = (event) => {
    event.preventDefault()
    if (canSave) onSave(toTermsPayload(terms))
  }

  return (
    <form className="plan-editor" onSubmit={submit} noValidate>
      <ul className="plan-term-summary" aria-label="Credit hours per term">
        {terms.map((term) => (
          <li key={termKey(term)}>
            <strong>{termKey(term)}</strong>
            <span>
              {term.creditHours} / {limitText(term.creditLimit)} credit hours
            </span>
            {isOverLimit(term) && <Badge tone="error">Over limit</Badge>}
          </li>
        ))}
      </ul>

      {options.remainingCourses.length === 0 ? (
        <Alert tone="info">This student has no remaining core or huma courses to plan.</Alert>
      ) : (
        courseTable('Remaining courses (each must be assigned)', options.remainingCourses)
      )}
      {options.electives.length > 0 &&
        courseTable(
          options.electivesRequired > 0 ? `Electives (choose ${options.electivesRequired})` : 'Optional electives',
          options.electives,
        )}

      {unassigned.length > 0 && (
        <Alert tone="warning">
          Not yet assigned: {unassigned.map((course) => course.code).join(', ')}.
        </Alert>
      )}
      {electivesMissing > 0 && <Alert tone="warning">{electivesText(electivesMissing)}</Alert>}
      {problems.length > 0 && (
        <Alert tone="error">
          <span className="plan-problems">
            {problems.map((problem) => (
              <span key={problem}>{problem}</span>
            ))}
          </span>
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}

      <div className="form-actions">
        <Button type="submit" loading={saving} loadingText="Saving..." disabled={!canSave}>
          {saveLabel}
        </Button>
        {children}
      </div>
    </form>
  )
}

export default GraduationPlanEditor
