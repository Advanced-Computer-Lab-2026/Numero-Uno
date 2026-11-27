import { formatDate, formatDateTime } from './formatDate'
// How the academic terms page words dates.

// A calendar day ("2026-09-20"). Read in UTC so it is the 20th in every time zone.
export const formatDay = (day) => formatDate(`${day}T00:00:00.000Z`, { timeZone: 'UTC' })

// A deadline (an exact moment), in the viewer's local time: the same zone it was entered in.
export const formatDeadline = (isoString) => formatDateTime(isoString)
