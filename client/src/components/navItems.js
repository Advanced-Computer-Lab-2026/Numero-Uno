// Every app page: its sidebar label, the sidebar section it sits in, a one-line description (shown on Home's
// shortcut cards) and, with `roles`, who may open it (the server enforces the same rule). Pages without `roles`
// are for everyone. The sidebar lists sections in NAV_GROUPS order and pages in the order below.
export const NAV_GROUPS = [
  { id: 'start', label: null }, // Home, with no section label above it
  { id: 'schedule', label: 'Schedule' },
  { id: 'academics', label: 'Academics' },
  { id: 'advising', label: 'Advising' },
  { id: 'payments', label: 'Extra hours & payments' },
  { id: 'admin', label: 'Administration' },
  { id: 'account', label: 'Account' },
]

export const NAV_ITEMS = [
  { page: 'home', label: 'Home', group: 'start', description: 'Your shortcuts and account.' },

  { page: 'my-schedule', label: 'My schedule', group: 'schedule', roles: ['normal_student', 'advising_student'],
    description: 'Your weekly timetable for the current term.' },
  { page: 'swap-requests', label: 'Swap requests', group: 'schedule', roles: ['normal_student'],
    description: 'Offer or accept a tutorial or lab group swap with another student.' },
  { page: 'slot-change-requests', label: 'Slot-change requests', group: 'schedule', roles: ['advising_student', 'advisor', 'coordinator'],
    description: 'Ask for or review lecture, tutorial and lab slot-change requests.' },
  { page: 'scheduling-preferences', label: 'Scheduling preferences', group: 'schedule', roles: ['advising_student'],
    description: 'Tell your advisor which days and times you prefer.' },
  { page: 'calendar-sync', label: 'Calendar sync', group: 'schedule', roles: ['normal_student', 'advising_student'],
    description: 'Send your schedule to Google Calendar.' },
  { page: 'advising-schedule-draft', label: 'Advising schedule draft', group: 'schedule', roles: ['advisor', 'coordinator'],
    description: "Build a student's schedule, choose groups, then send it for review and process it." },
  { page: 'advising-drafts', label: 'Extra hours & reopening', group: 'schedule', roles: ['advisor', 'coordinator'],
    description: 'Add mandatory courses, request extra hours and reopen processed schedules.' },
  { page: 'schedule-templates', label: 'Schedule templates', group: 'schedule', roles: ['coordinator'],
    description: 'Reusable weekly schedules for student groups.' },
  { page: 'schedule-activity', label: 'Schedule activity', group: 'schedule', roles: ['coordinator', 'administrator'],
    description: 'Search, filter and export every schedule change.' },

  { page: 'academic-records', label: 'Academic records', group: 'academics', roles: ['advising_student', 'advisor', 'coordinator'],
    description: 'Course history, grades and academic standing.' },
  { page: 'transcript', label: 'Academic transcript', group: 'academics', roles: ['advising_student', 'advisor', 'coordinator'],
    description: 'The full transcript, ready to print or download.' },
  { page: 'my-graduation-plan', label: 'My graduation plan', group: 'academics', roles: ['advising_student'],
    description: 'The courses planned until you graduate.' },
  { page: 'graduation-plans', label: 'Graduation plans', group: 'academics', roles: ['advisor', 'coordinator'],
    description: 'Write graduation plans and review submitted ones.' },
  { page: 'my-exit-exam', label: 'My exit exam', group: 'academics', roles: ['advising_student'],
    description: 'Your exit-exam request and its status.' },
  { page: 'exit-exam-requests', label: 'Exit-exam requests', group: 'academics', roles: ['coordinator'],
    description: 'Review and decide on exit-exam requests.' },

  { page: 'pending-work', label: 'Pending work', group: 'advising', roles: ['coordinator'],
    description: "Every student's workflow status, what blocks them and requests awaiting action." },
  { page: 'advising-students', label: 'Advising students', group: 'advising', roles: ['advisor', 'coordinator', 'administrator'],
    description: 'Find advising students and open their details.' },
  { page: 'mandatory-course-removals', label: 'Mandatory-course removals', group: 'advising', roles: ['coordinator'],
    description: 'Approve or reject requests to drop a mandatory course.' },
  { page: 'advisor-assignments', label: 'Advisor assignments', group: 'advising', roles: ['coordinator'],
    description: 'Assign advising students to advisors.' },
  { page: 'advisor-management', label: 'Advisor management', group: 'advising', roles: ['coordinator'],
    description: 'Add advisors to the advising system or remove them.' },

  { page: 'extra-hours', label: 'Extra-hours requests', group: 'payments', roles: ['advisor', 'coordinator', 'advising_student'],
    description: 'Review extra-hours requests and settle approved ones.' },
  { page: 'extra-hours-finance', label: 'Extra-hours payments', group: 'payments', roles: ['coordinator', 'administrator'],
    description: 'Search, export, refund or cancel extra-hours charges.' },
  { page: 'wallet', label: 'My wallet', group: 'payments', roles: ['advising_student'],
    description: 'Your balance, refunds and wallet payments.' },

  { page: 'terms', label: 'Academic terms', group: 'admin', roles: ['administrator'],
    description: 'Create terms and set their dates.' },
  { page: 'courses', label: 'Course catalogue', group: 'admin', roles: ['administrator'],
    description: 'Add, import, edit and remove courses.' },
  { page: 'course-offerings', label: 'Course offerings', group: 'admin', roles: ['administrator'],
    description: 'Offer courses in a term, with their groups and slots.' },
  { page: 'students', label: 'Students', group: 'admin', roles: ['coordinator', 'administrator'],
    description: 'Search the student directory.' },
  { page: 'account-management', label: 'Account management', group: 'admin', roles: ['administrator'],
    description: 'Activate or deactivate user accounts.' },

  { page: 'notifications', label: 'Notifications', group: 'account', description: 'Updates about your requests and schedule.' },
  { page: 'profile', label: 'My profile', group: 'account', description: 'Your account details.' },
]

// Whether `role` may open `page`: unknown pages and other roles' pages may not (App shows Home instead).
export const canOpenPage = (page, role) => {
  const item = NAV_ITEMS.find((entry) => entry.page === page)
  return Boolean(item) && (!item.roles || item.roles.includes(role))
}

export const pageLabel = (page) => NAV_ITEMS.find((entry) => entry.page === page)?.label

// The sidebar section a page belongs to ('schedule', 'academics', ...). Each section has its own colour (App.css,
// [data-section]), carried by its sidebar links, the breadcrumb, the page's header and its Home cards.
export const pageSection = (page) => NAV_ITEMS.find((entry) => entry.page === page)?.group ?? 'start'

// The pages each role is most likely to want first, shown as cards on Home.
const HOME_SHORTCUTS = {
  normal_student: ['my-schedule', 'swap-requests', 'calendar-sync', 'notifications'],
  advising_student: ['my-schedule', 'slot-change-requests', 'scheduling-preferences', 'my-graduation-plan', 'transcript', 'extra-hours', 'wallet'],
  advisor: ['advising-students', 'advising-schedule-draft', 'advising-drafts', 'extra-hours', 'graduation-plans', 'academic-records'],
  coordinator: ['advising-schedule-draft', 'extra-hours', 'extra-hours-finance', 'mandatory-course-removals', 'exit-exam-requests', 'schedule-activity'],
  administrator: ['terms', 'courses', 'course-offerings', 'account-management', 'students', 'extra-hours-finance'],
}

export const homeShortcuts = (role) => (HOME_SHORTCUTS[role] ?? ['notifications', 'profile'])
  .filter((page) => canOpenPage(page, role))
  .map((page) => NAV_ITEMS.find((entry) => entry.page === page))
