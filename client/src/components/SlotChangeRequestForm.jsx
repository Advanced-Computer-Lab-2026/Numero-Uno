import { useEffect, useRef, useState } from 'react'
import { submitSlotChangeRequest } from '../api/slotChangeRequestApi'
import { MAX_NOTE_LENGTH, slotOptionLabel } from '../utils/slotChangeDisplay'
import Alert from './ui/Alert'
import Button from './ui/Button'
import SelectField from './ui/SelectField'

// Req 40: ask for one assigned lecture, tutorial or lab slot of the student's completed schedule to be changed. The
// student only says which slot and, optionally, what they would prefer; the Advisor or Coordinator chooses the
// replacement, so no other group can be picked here.
//   slots        — the assigned slots that can be asked about: [{ course, componentType, slot }]
//   pendingCount — how many slots are left out because a request for them is already pending
// Calls onSubmitted(request) once the server has accepted it. A refusal is first offered to onRefused(error): when
// it means things changed under the student (the deadline passed, the schedule changed, the slot already has a
// pending request) the page takes it, reloads and shows the reason on top, and returns true. Any other failure is
// shown above the button and the form keeps what was entered.
//   disabled          — another action on the page is running, so this one waits
//   onBusyChange(b)   — tells the page a submission started (true) or failed (false), so it can hold its other
//                       actions meanwhile; after onSubmitted or a refusal the page takes, it clears it itself once it
//                       has reloaded
function SlotChangeRequestForm({
  token,
  slots,
  pendingCount = 0,
  onSubmitted,
  onRefused = () => false,
  onSessionExpired,
  disabled = false,
  onBusyChange = () => {},
}) {
  const [slotId, setSlotId] = useState('')
  const [note, setNote] = useState('')
  const [fieldError, setFieldError] = useState(null)
  const [error, setError] = useState(null) // { message } — a fresh object each time, so a repeat refocuses
  const [submitting, setSubmitting] = useState(false)
  const errorRef = useRef(null)
  const slotRef = useRef(null)

  useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  const handleSubmit = async (event) => {
    event.preventDefault()
    const chosen = slots.find((item) => item.slot.id === slotId)
    if (!chosen) {
      setFieldError('Choose the slot you want changed.')
      // As the swap form does: focus the field every time, so its error is read out and it scrolls into view.
      slotRef.current?.focus()
      return
    }
    setSubmitting(true)
    onBusyChange(true)
    setError(null)
    try {
      const { request } = await submitSlotChangeRequest(token, {
        courseId: chosen.course.id,
        componentType: chosen.componentType,
        currentSlotId: chosen.slot.id,
        note: note.trim() || undefined,
      })
      onSubmitted(request)
    } catch (err) {
      // Never left on "Submitting...": if the form is still shown after the page reloads, it can be used again.
      setSubmitting(false)
      if (err.status === 401) {
        onBusyChange(false)
        onSessionExpired(err.message)
        return
      }
      if (onRefused(err)) return
      onBusyChange(false)
      setError({ message: err.message })
    }
  }

  const locked = submitting || disabled
  const slotHint =
    "Your Advisor or Coordinator chooses the new slot; you can't change it yourself." +
    (pendingCount > 0 ? " Slots that already have a pending request aren't listed." : '')

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <SelectField
        id="slot-change-slot"
        ref={slotRef}
        label="Slot to change"
        hint={slotHint}
        error={fieldError}
        placeholder="Choose a slot"
        options={slots.map((item) => ({ value: item.slot.id, label: slotOptionLabel(item) }))}
        value={slotId}
        onChange={(event) => {
          setFieldError(null)
          setSlotId(event.target.value)
        }}
        disabled={locked}
      />

      <div className="field">
        <label htmlFor="slot-change-note">Preference note (optional)</label>
        <textarea
          id="slot-change-note"
          className="input"
          rows={3}
          maxLength={MAX_NOTE_LENGTH}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          disabled={locked}
          aria-describedby="slot-change-note-hint slot-change-note-count"
        />
        <p className="field-hint" id="slot-change-note-hint">
          Mention a slot or day you would prefer, if any (for example tutorial 3, or any Tuesday). Your Advisor or
          Coordinator takes it into account, but it isn&apos;t guaranteed.
        </p>
        <p className="field-hint" id="slot-change-note-count">
          {note.length}/{MAX_NOTE_LENGTH} characters
        </p>
      </div>

      {error && (
        <Alert tone="error" ref={errorRef}>
          {error.message}
        </Alert>
      )}
      <div className="form-actions">
        <Button type="submit" loading={submitting} loadingText="Submitting..." loadingStages disabled={disabled}>
          Submit request
        </Button>
      </div>
    </form>
  )
}

export default SlotChangeRequestForm
