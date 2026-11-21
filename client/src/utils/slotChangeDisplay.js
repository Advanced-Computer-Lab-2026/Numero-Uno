// Req 40-42: how slot-change requests are worded. The text always says the status; colour only helps.
import { formatNotificationTime } from './notificationDisplay'
import { slotText } from './templateRules'

// Pending is amber, as on My exit exam (utils/exitExamStatus.js), the other page an Advising Student sees it on.
const STATUS_TONES = { Pending: 'warning', Approved: 'success', Rejected: 'error', Withdrawn: 'neutral' }

export const slotChangeStatusTone = (status) => STATUS_TONES[status] ?? 'neutral'

// Matches the server's limit, so the field can say how much is left before anything is sent.
export const MAX_NOTE_LENGTH = 500

// "CSEN 401 tutorial", as messages name the slot a request is about.
export const requestSubject = (course, componentType) => `${course?.code ?? 'Course'} ${componentType}`

const COMPONENT_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

// "CSEN 401 Computer Programming Lab · Tutorial", as a request's heading.
export const requestHeading = (request) =>
  `${request.course ? `${request.course.code} ${request.course.name}` : 'Course'} · ${COMPONENT_LABELS[request.componentType] ?? request.componentType}`

// "CSEN 401 · Tutorial 1 · Mon 10:15-11:45 · T1", as the slot dropdown lists one of the student's slots.
export const slotOptionLabel = (item) => `${item.course.code} · ${slotText(item.slot)}`

export { slotText }

export const formatRequestTime = formatNotificationTime
