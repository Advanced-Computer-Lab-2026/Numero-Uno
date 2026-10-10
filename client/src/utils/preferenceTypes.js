// Req 57-58: the kinds of scheduling preference a student can rank, and which detail each one needs.
export const PREFERENCE_TYPES = [
  { value: 'day-off', label: 'Desired day off', kind: 'day' },
  { value: 'preferred-day', label: 'Preferred day', kind: 'day' },
  { value: 'avoided-day', label: 'Avoided day', kind: 'day' },
  { value: 'preferred-time', label: 'Preferred time range', kind: 'time' },
  { value: 'avoided-time', label: 'Avoided time range', kind: 'time' },
  { value: 'preferred-group', label: 'Preferred group', kind: 'group' },
]

export const kindOf = (type) => PREFERENCE_TYPES.find((item) => item.value === type)?.kind

export const labelOf = (type) => PREFERENCE_TYPES.find((item) => item.value === type)?.label ?? type

// "Thursday", "08:15–10:00" or "Group 4".
export const describePreference = (item) => {
  const kind = kindOf(item.type)
  if (kind === 'day') return item.day
  if (kind === 'time') return `${item.startTime}–${item.endTime}`
  return `Group ${item.groupNumber}`
}
