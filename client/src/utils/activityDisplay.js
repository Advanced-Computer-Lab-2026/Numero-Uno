import { formatDate, formatTime } from './formatDate'
// How the schedule activity history (Req 123) words its actions and dates.

// Processed is a finished state (green); a reopened schedule goes back to Draft (amber).
const ACTIONS = {
  processed: { label: 'Processed', tone: 'success' },
  reopened: { label: 'Reopened', tone: 'warning' },
}

export const activityAction = (action) => ACTIONS[action] ?? { label: action, tone: 'neutral' }

// The table shows the day and the time on separate lines.
export const formatActivityDay = (isoString) => formatDate(isoString)

export const formatActivityTime = (isoString) => formatTime(isoString)
