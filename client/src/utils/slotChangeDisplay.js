// Req 40-42: how slot-change requests are worded. The text always says the status; colour only helps.
import { slotText } from './templateRules'

// Matches the server's limit, so the field can say how much is left before anything is sent.
export const MAX_NOTE_LENGTH = 500

// "CSEN 401 tutorial", as messages name the slot a request is about.
export const requestSubject = (course, componentType) => `${course?.code ?? 'Course'} ${componentType}`

// "CSEN 401 · Tutorial 1 · Mon 10:15-11:45 · T1", as the slot dropdown lists one of the student's slots.
export const slotOptionLabel = (item) => `${item.course.code} · ${slotText(item.slot)}`
