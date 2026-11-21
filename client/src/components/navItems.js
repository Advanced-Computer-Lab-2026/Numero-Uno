// `roles` limits a link to those roles (the server enforces the same rule); links without it are for everyone.
export const NAV_ITEMS = [
  { page: 'home', label: 'Home' },
  { page: 'terms', label: 'Academic terms', roles: ['administrator'] },
  { page: 'courses', label: 'Course catalogue', roles: ['administrator'] },
  { page: 'account-management', label: 'Account management', roles: ['administrator'] },
  { page: 'advisor-management', label: 'Advisor management', roles: ['coordinator'] },
  { page: 'advising-students', label: 'Advising students', roles: ['advisor', 'coordinator', 'administrator'] },
  { page: 'mandatory-course-removals', label: 'Mandatory-course removals', roles: ['coordinator'] },
  { page: 'graduation-plans', label: 'Graduation plans', roles: ['advisor', 'coordinator'] },
  { page: 'academic-records', label: 'Academic records', roles: ['advising_student', 'advisor', 'coordinator'] },
  { page: 'scheduling-preferences', label: 'Scheduling preferences', roles: ['advising_student'] },
  { page: 'transcript', label: 'Academic transcript', roles: ['advising_student', 'advisor', 'coordinator'] },
  { page: 'students', label: 'Students', roles: ['coordinator', 'administrator'] },
  { page: 'advisor-assignments', label: 'Advisor assignments', roles: ['coordinator'] },
  { page: 'advising-schedule-draft', label: 'Advising schedule draft', roles: ['advisor', 'coordinator'] },
  { page: 'schedule-templates', label: 'Schedule templates', roles: ['coordinator'] },
  { page: 'schedule-activity', label: 'Schedule activity', roles: ['coordinator', 'administrator'] },
  { page: 'exit-exam-requests', label: 'Exit-exam requests', roles: ['coordinator'] },
  { page: 'my-schedule', label: 'My schedule', roles: ['normal_student', 'advising_student'] },
  { page: 'swap-requests', label: 'Swap requests', roles: ['normal_student'] },
  { page: 'slot-change-requests', label: 'Slot-change requests', roles: ['advising_student'] },
  { page: 'wallet', label: 'My wallet', roles: ['advising_student'] },
  { page: 'extra-hours', label: 'Extra-hours requests', roles: ['advisor', 'coordinator', 'advising_student'] },
  { page: 'extra-hours-finance', label: 'Extra-hours finance', roles: ['coordinator', 'administrator'] },
  { page: 'advising-drafts', label: 'Extra hours & reopening', roles: ['advisor', 'coordinator'] },
  { page: 'my-graduation-plan', label: 'My graduation plan', roles: ['advising_student'] },
  { page: 'my-exit-exam', label: 'My exit exam', roles: ['advising_student'] },
  { page: 'calendar-sync', label: 'Calendar sync', roles: ['normal_student', 'advising_student'] },
  { page: 'notifications', label: 'Notifications' },
  { page: 'profile', label: 'My profile' },
  { page: 'course-offerings', label: 'Course offerings', roles: ['administrator'] },
]

// Whether `role` may open `page`: unknown pages and other roles' pages may not (App shows Home instead).
export const canOpenPage = (page, role) => {
  const item = NAV_ITEMS.find((entry) => entry.page === page)
  return Boolean(item) && (!item.roles || item.roles.includes(role))
}

export const pageLabel = (page) => NAV_ITEMS.find((entry) => entry.page === page)?.label
