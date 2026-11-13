// How the schedule activity history (Req 123) words its actions and dates.

// Processed is a finished state (green); a reopened schedule goes back to Draft (amber).
const ACTIONS = {
  processed: { label: 'Processed', tone: 'success' },
  reopened: { label: 'Reopened', tone: 'warning' },
}

export const activityAction = (action) => ACTIONS[action] ?? { label: action, tone: 'neutral' }

// The table shows the day and the time on separate lines.
export const formatActivityDay = (isoString) => {
  const date = new Date(isoString)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

export const formatActivityTime = (isoString) => {
  const date = new Date(isoString)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(undefined, { timeStyle: 'short' })
}
