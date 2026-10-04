// How the academic terms page words dates.

// A calendar day ("2026-09-20"). Read in UTC so it is the 20th in every time zone.
export const formatDay = (day) => {
  const date = new Date(`${day}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
}

// A deadline (an exact moment), in the viewer's local time: the same zone it was entered in.
export const formatDeadline = (isoString) => {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
