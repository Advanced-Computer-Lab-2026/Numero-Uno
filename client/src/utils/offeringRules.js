export const SLOT_TYPES = ['lecture', 'tutorial', 'lab']
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']
export const MAX_ROOM_LENGTH = 30
export const MAX_CAPACITY = 1000
export const MAX_GROUP_NUMBER = 99
export const MAX_INSTRUCTORS = 10
export const MIN_SEMESTER = 1
export const MAX_SEMESTER = 10
export const MAJORS = ['CS', 'DMET']

export const isValidTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(value)
export const toMinutes = (value) => {
  const [hours, minutes] = value.split(':').map(Number)
  return hours * 60 + minutes
}
export const slotsOverlap = (a, b) =>
  a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime)

export function validateSlot(slot, existing = []) {
  const errors = {}
  const groupNumber = Number(slot.groupNumber)
  const capacity = Number(slot.maxCapacity)
  if (!SLOT_TYPES.includes(slot.type)) errors.type = 'Choose lecture, tutorial or lab.'
  if (!Number.isInteger(groupNumber) || groupNumber < 1 || groupNumber > MAX_GROUP_NUMBER) {
    errors.groupNumber = `Group number must be a whole number from 1 to ${MAX_GROUP_NUMBER}.`
  }
  if (!DAYS.includes(slot.day)) errors.day = 'Choose a valid day.'
  if (!isValidTime(slot.startTime)) errors.startTime = 'Choose a start time, for example 08:30.'
  if (!isValidTime(slot.endTime)) errors.endTime = 'Choose an end time, for example 10:30.'
  if (isValidTime(slot.startTime) && isValidTime(slot.endTime) && toMinutes(slot.startTime) >= toMinutes(slot.endTime)) {
    errors.endTime = 'End time must be after start time.'
  }
  if (!String(slot.room ?? '').trim()) errors.room = 'Room is required.'
  else if (String(slot.room).trim().length > MAX_ROOM_LENGTH) errors.room = `Room must be ${MAX_ROOM_LENGTH} characters or fewer.`
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY) {
    errors.maxCapacity = `Capacity must be a whole number from 1 to ${MAX_CAPACITY}.`
  }
  if (!Object.keys(errors).length) {
    const normalized = { ...slot, groupNumber, maxCapacity: capacity }
    if (existing.some((other) => slotsOverlap(normalized, other) &&
      (normalized.type === 'lecture' || other.type === 'lecture' ||
        String(normalized.room).trim().toLowerCase() === String(other.room).trim().toLowerCase()))) {
      errors.time = 'This slot conflicts with a lecture or uses an occupied room.'
    }
  }
  return errors
}

export const validateOffering = (values) => {
  const errors = {}
  if (!values.course) errors.course = 'Choose a course.'
  if (!values.academicTerm) errors.academicTerm = 'Choose an academic term.'
  if (!values.eligibleGroups.length) errors.eligibleGroups = 'Add at least one eligible group.'
  return errors
}
