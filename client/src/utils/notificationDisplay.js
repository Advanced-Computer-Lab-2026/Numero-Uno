// How the notifications page words a notification's timestamp.
export const formatNotificationTime = (isoString) => {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

// Req 117, 119, 120 & 121: the pages a notification can open. The server stores the page's key in `link`. Each entry has the
// label of that page's sidebar link and the roles whose sidebar has it. App renders nothing for a page the role
// doesn't have, so a link is only offered where it leads somewhere.
const LINKED_PAGES = {
  'my-schedule': { label: 'My schedule', roles: ['normal_student', 'advising_student'] },
  'swap-requests': { label: 'Swap requests', roles: ['normal_student'] },
  'slot-change-requests': { label: 'Slot-change requests', roles: ['advising_student', 'advisor', 'coordinator'] },
  'extra-hours': { label: 'Extra-hours requests', roles: ['advising_student', 'advisor', 'coordinator'] },
  wallet: { label: 'My wallet', roles: ['advising_student'] },
  'my-graduation-plan': { label: 'My graduation plan', roles: ['advising_student'] },
  'my-exit-exam': { label: 'My exit exam', roles: ['advising_student'] },
  'advising-students': { label: 'Advising students', roles: ['advisor', 'coordinator', 'administrator'] },
  'advising-schedule-draft': { label: 'Advising schedule draft', roles: ['advisor', 'coordinator'] },
  'graduation-plans': { label: 'Graduation plans', roles: ['advisor', 'coordinator'] },
  'exit-exam-requests': { label: 'Exit-exam requests', roles: ['coordinator'] },
  'mandatory-course-removals': { label: 'Mandatory-course removals', roles: ['coordinator'] },
  'extra-hours-finance': { label: 'Extra-hours payments', roles: ['coordinator', 'administrator'] },
}

// { page, label } for a notification's link when the signed-in role can open it, otherwise null (no link, an
// unknown page, or one the role doesn't have).
export const notificationLink = (link, role) => {
  const target = typeof link === 'string' && Object.hasOwn(LINKED_PAGES, link) ? LINKED_PAGES[link] : null
  return target && target.roles.includes(role) ? { page: link, label: target.label } : null
}