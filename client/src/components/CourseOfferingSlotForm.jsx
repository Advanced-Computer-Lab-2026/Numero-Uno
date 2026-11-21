import { useState } from 'react'
import { addOfferingSlot, deleteOfferingSlot, updateOfferingSlot } from '../api/courseOfferingApi'
import Alert from './ui/Alert'
import ConfirmAction from './ConfirmAction'
import Button from './ui/Button'
import FormField from './ui/FormField'
import SelectField from './ui/SelectField'
import { DAYS, SLOT_TYPES, validateSlot } from '../utils/offeringRules'

const emptySlot = { type: 'lecture', groupNumber: '1', day: 'Saturday', startTime: '', endTime: '', room: '', maxCapacity: '30' }
const options = (items) => items.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))

function SlotFields({ value, onChange, disabled, errors = {}, prefix }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value })
  return (
    <div className="offering-slot-fields">
      <div className="field-row">
        <SelectField id={`${prefix}-type`} label="Type" options={options(SLOT_TYPES)} value={value.type} onChange={set('type')} disabled={disabled} error={errors.type} />
        <FormField id={`${prefix}-group`} label="Group number" type="number" min="1" max="99" step="1" value={value.groupNumber} onChange={set('groupNumber')} disabled={disabled} error={errors.groupNumber} />
      </div>
      <div className="field-row">
        <SelectField id={`${prefix}-day`} label="Day" options={options(DAYS)} value={value.day} onChange={set('day')} disabled={disabled} error={errors.day} />
        <FormField id={`${prefix}-room`} label="Room" value={value.room} onChange={set('room')} disabled={disabled} error={errors.room} />
      </div>
      <div className="field-row">
        <FormField id={`${prefix}-start`} label="Start time" hint="24-hour time, for example 08:30 (8:30 AM)." type="text" placeholder="08:30" maxLength={5} autoComplete="off" value={value.startTime} onChange={set('startTime')} disabled={disabled} error={errors.startTime} />
        <FormField id={`${prefix}-end`} label="End time" hint="24-hour time, for example 10:30 (10:30 AM)." type="text" placeholder="10:30" maxLength={5} autoComplete="off" value={value.endTime} onChange={set('endTime')} disabled={disabled} error={errors.endTime} />
      </div>
      <FormField id={`${prefix}-capacity`} label="Maximum capacity" type="number" min="1" max="1000" step="1" value={value.maxCapacity} onChange={set('maxCapacity')} disabled={disabled} error={errors.maxCapacity} />
      {errors.time && <p className="field-error">{errors.time}</p>}
    </div>
  )
}

function CourseOfferingSlotForm({ token, offering, slot, onChanged, onSessionExpired }) {
  const editing = Boolean(slot)
  const [value, setValue] = useState(slot ? { ...slot, groupNumber: String(slot.groupNumber), maxCapacity: String(slot.maxCapacity) } : emptySlot)
  const [errors, setErrors] = useState({})
  const [feedback, setFeedback] = useState(null)
  const [saving, setSaving] = useState(false)
  const [hasSubmitted, setHasSubmitted] = useState(false)
  const existing = (offering.slots ?? []).filter((item) => !slot || (item.id ?? item._id) !== (slot.id ?? slot._id))

  const changeValue = (next) => {
    setValue(next)
    setFeedback(null)
    if (hasSubmitted) setErrors(validateSlot(next, existing))
  }

  const submit = async (event) => {
    event.preventDefault()
    setHasSubmitted(true)
    const nextErrors = validateSlot(value, existing)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) return
    setSaving(true)
    setFeedback(null)
    try {
      const payload = {
        type: value.type,
        groupNumber: Number(value.groupNumber),
        day: value.day,
        startTime: value.startTime,
        endTime: value.endTime,
        room: value.room,
        maxCapacity: Number(value.maxCapacity),
      }
      const result = editing
        ? await updateOfferingSlot(token, offering.id ?? offering._id, slot.id ?? slot._id, payload)
        : await addOfferingSlot(token, offering.id ?? offering._id, payload)
      onChanged(result.offering)
      setHasSubmitted(false)
      setErrors({})
      if (!editing) setValue(emptySlot)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else setFeedback({ tone: 'error', message: error.message })
    } finally {
      setSaving(false)
    }
  }

  // Runs from the confirmation panel, which shows any error itself and stays open.
  const remove = async () => {
    setSaving(true)
    try {
      const result = await deleteOfferingSlot(token, offering.id ?? offering._id, slot.id ?? slot._id)
      onChanged(result.offering)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else throw error
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="form offering-slot-form" onSubmit={submit} noValidate>
      <h3>{editing ? `Edit ${slot.type} group ${slot.groupNumber}` : 'New slot details'}</h3>
      {feedback && <Alert tone={feedback.tone}>{feedback.message}</Alert>}
      <SlotFields value={value} onChange={changeValue} disabled={saving} errors={errors} prefix={slot ? `slot-${slot.id ?? slot._id}` : 'new-slot'} />
      <div className="form-actions">
        <Button type="submit" loading={saving}>{editing ? 'Save slot' : 'Add slot'}</Button>
        {editing && <ConfirmAction label="Delete slot" variant="destructive" disabled={saving}
          title={`Delete ${slot.type} group ${slot.groupNumber}?`} confirmLabel="Delete slot" loadingText="Deleting..." onConfirm={remove}>
          <p>{slot.day}, {slot.startTime}–{slot.endTime} in room {slot.room} is removed from this offering. This cannot be undone.</p>
        </ConfirmAction>}
      </div>
    </form>
  )
}

export default CourseOfferingSlotForm
