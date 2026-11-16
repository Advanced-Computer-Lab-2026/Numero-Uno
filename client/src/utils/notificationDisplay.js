// How the notifications page words a notification's timestamp.
export const formatNotificationTime = (isoString) => {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

const TYPE_LABELS = {
  advisor_assignment: 'Student assignment',
  slot_change_request: 'Slot-change request',
  graduation_plan: 'Graduation plan',
  exit_exam: 'Exit-exam request',
  mandatory_course_removal: 'Mandatory-course removal',
  extra_hours: 'Extra-hours request',
  financial_reversal: 'Financial reversal',
  deadline_reminder: 'Advising deadline reminder',
  probation_warning: 'Probation warning',
  schedule: 'Schedule update',
  announcement: 'Announcement',
  general: 'General',
}

export const notificationTypeLabel = (type) => TYPE_LABELS[type] ?? null
