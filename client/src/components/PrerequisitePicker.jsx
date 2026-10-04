import { useState } from 'react'
import Checkbox from './ui/Checkbox'
import FormField from './ui/FormField'

// Picks a course's prerequisites from the existing catalogue: a search box narrows the list (by code or
// name), each course is a checkbox, and a summary line says what is selected. `selected` holds course ids;
// onChange(ids) receives the new selection.
//   excludeIds   — courses that can't be picked (when editing: the course itself and the courses that already
//                  require it, which would make a loop); they are left out of the list
//   excludedNote — says why some courses are missing; shown only when the exclusion hides another course
function PrerequisitePicker({ id, courses: allCourses, selected, onChange, disabled, excludeIds = [], excludedNote }) {
  const [query, setQuery] = useState('')
  const courses = allCourses.filter((course) => !excludeIds.includes(course.id))
  // Hiding only the course itself needs no explanation; hiding courses that require it does.
  const hidesOthers = allCourses.length - courses.length > 1

  if (courses.length === 0) {
    let message = 'The catalogue has no courses yet, so there is nothing to pick.'
    if (hidesOthers && excludedNote) message = excludedNote
    else if (allCourses.length > 0) message = 'The catalogue has no other courses yet, so there is nothing to pick.'
    return <p className="field-hint">{message}</p>
  }

  const search = query.trim().toLowerCase()
  const visible = search
    ? courses.filter((c) => c.code.toLowerCase().includes(search) || c.name.toLowerCase().includes(search))
    : courses
  const chosen = courses.filter((c) => selected.includes(c.id))

  const toggle = (courseId) =>
    onChange(selected.includes(courseId) ? selected.filter((x) => x !== courseId) : [...selected, courseId])

  return (
    <div className="picker">
      <FormField
        id={`${id}-search`}
        label="Search courses"
        type="search"
        placeholder="Code or name, e.g. CSEN 202"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        // Enter in a search box would otherwise submit the whole form.
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault()
        }}
      />
      {hidesOthers && excludedNote && <p className="field-hint">{excludedNote}</p>}
      <p className="picker-summary" aria-live="polite">
        {chosen.length > 0 ? `Selected: ${chosen.map((c) => c.code).join(', ')}` : 'None selected.'}
      </p>
      {visible.length === 0 ? (
        <p className="field-hint">No courses match &quot;{query.trim()}&quot;.</p>
      ) : (
        <ul className="picker-list">
          {visible.map((course) => (
            <li key={course.id}>
              <Checkbox
                id={`${id}-${course.id}`}
                label={`${course.code} — ${course.name}`}
                checked={selected.includes(course.id)}
                onChange={() => toggle(course.id)}
                disabled={disabled}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default PrerequisitePicker
