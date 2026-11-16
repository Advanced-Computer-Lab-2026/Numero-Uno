import { useEffect, useRef, useState } from 'react'
import { submitSwapRequest } from '../api/swapRequestApi'
import { WeekTable } from '../pages/MySchedulePage'
import { groupText } from '../utils/swapDisplay'
import GroupCoursesTable from './GroupCoursesTable'
import Alert from './ui/Alert'
import Button from './ui/Button'
import Checkbox from './ui/Checkbox'
import Fieldset from './ui/Fieldset'

// Req 35: a new whole-schedule swap request. The student's current group and complete schedule come from their
// processed record and are shown read-only; the only choice is which eligible groups (Req 34) to move to.
//   week    — the student's weekly schedule (term, group, schedule.slots)
//   groups  — the eligible groups, each { id, group, courses }
// Calls onSubmitted(request) once the server has opened it. A refusal (the deadline passed, a request is already
// open, a group stopped being eligible) is shown above the button and the choices stay as they were.
//   disabled          — another action on the page is running, so this one waits
//   onBusyChange(b)   — tells the page a submission started (true) or failed (false), so it can hold its other
//                       actions meanwhile; after onSubmitted the page clears it itself once it has reloaded
function SwapRequestForm({ token, week, groups, onSubmitted, onSessionExpired, disabled = false, onBusyChange = () => {} }) {
  const [chosen, setChosen] = useState([])
  const [fieldError, setFieldError] = useState(null)
  const [error, setError] = useState(null) // { message } — a fresh object each time, so a repeat refocuses
  const [submitting, setSubmitting] = useState(false)
  const errorRef = useRef(null)
  const firstChoiceRef = useRef(null)

  useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])


  const toggle = (id, checked) => {
    setFieldError(null)
    setChosen((current) => (checked ? [...current, id] : current.filter((value) => value !== id)))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (chosen.length === 0) {
      setFieldError('Choose at least one group you want to move to.')
      // Focus the first choice, as the course form does its first invalid field (every time, not just the first):
      // the group's fieldset names the error (aria-describedby), so it is read out, and the choices scroll into view.
      firstChoiceRef.current?.focus()
      return
    }
    setSubmitting(true)
    onBusyChange(true)
    setError(null)
    try {
      const { request } = await submitSwapRequest(token, chosen)
      onSubmitted(request)
    } catch (err) {
      onBusyChange(false)
      if (err.status === 401) {
        onSessionExpired(err.message)
        return
      }
      setError({ message: err.message })
      setSubmitting(false)
    }
  }

  const locked = submitting || disabled

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <section className="schedule-swap-group" aria-label="Your current group">
        <h3>Your current group: {groupText(week.group)}</h3>
        <p className="field-hint">From your processed {week.term} schedule. It can&apos;t be changed here.</p>
        <WeekTable slots={week.schedule.slots} />
      </section>

      <Fieldset
        id="swap-desired-groups"
        legend="Groups you want to move to"
        hint="Only groups of the same term with exactly your courses are listed. Choose one or more."
        error={fieldError}
      >
        {groups.map((group, index) => (
          <div key={group.id} className="swap-group-option swap-item">
            <Checkbox
              ref={index === 0 ? firstChoiceRef : undefined}
              id={`swap-group-${group.id}`}
              label={groupText(group.group)}
              checked={chosen.includes(group.id)}
              onChange={(event) => toggle(group.id, event.target.checked)}
              disabled={locked}
            />
            <GroupCoursesTable courses={group.courses} />
          </div>
        ))}
      </Fieldset>

      {error && (
        <Alert tone="error" ref={errorRef}>
          {error.message}
        </Alert>
      )}
      <div className="form-actions">
        <Button type="submit" loading={submitting} loadingText="Submitting..." loadingStages disabled={disabled}>
          Submit swap request
        </Button>
      </div>
    </form>
  )
}

export default SwapRequestForm
