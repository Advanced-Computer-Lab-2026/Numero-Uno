import { useState } from 'react'
import Checkbox from './ui/Checkbox'
import FormField from './ui/FormField'

// Picks a course's prerequisites from the existing catalogue: a search box narrows the list (by code or
// name), each course is a checkbox, and a summary line says what is selected. `selected` holds course ids;
// onChange(ids) receives the new selection.
function PrerequisitePicker({ id, courses, selected, onChange, disabled }) {
  const [query, setQuery] = useState('')

  if (courses.length === 0) {
    return <p className="field-hint">The catalogue has no courses yet, so there is nothing to pick.</p>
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
