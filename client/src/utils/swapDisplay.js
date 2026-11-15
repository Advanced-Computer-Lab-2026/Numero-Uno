// Req 35-39: how swap requests and groups are worded. The text always says the status; colour only helps.
import { formatNotificationTime } from './notificationDisplay'

const STATUS_TONES = { Open: 'accent', Completed: 'success', Withdrawn: 'neutral', Expired: 'warning' }

export const swapStatusTone = (status) => STATUS_TONES[status] ?? 'neutral'

// "CS · Semester 3 · Group G1", as My schedule names a group.
export const groupText = (group) => `${group.major} · Semester ${group.semester} · Group ${group.studyGroup}`

// "G2, G3"
export const groupNames = (groups) => groups.map((group) => group.studyGroup).join(', ')

export const formatSwapTime = formatNotificationTime

// What happened to one of the student's own requests (Req 38).
export function swapOutcome(request) {
  switch (request.status) {
    case 'Open':
      return `Waiting for a student in group ${groupNames(request.desiredGroups)}`
    case 'Completed':
      return request.movedTo ? `You moved to group ${request.movedTo.studyGroup}` : 'Completed'
    case 'Withdrawn':
      return request.closedReason === 'moved_by_another_swap'
        ? 'Closed when you took another request'
        : 'You withdrew it'
    case 'Expired':
      return 'The swap deadline passed'
    default:
      return ''
  }
}
