// Req 108, 109, 115: how an exit-exam request's status is shown. The text always says it; colour only helps.
export const EXIT_EXAM_STATUS = {
  pending: { label: 'Pending', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'error' },
}

export const exitExamStatus = (status) => EXIT_EXAM_STATUS[status] ?? { label: status, tone: 'neutral' }
