// How a graduation plan's status reads in the UI (Req 103-114).
export const PLAN_STATUS = {
  draft: { label: 'Draft', tone: 'neutral' },
  submitted: { label: 'Submitted', tone: 'accent' },
  accepted: { label: 'Accepted', tone: 'success' },
}

export const planStatus = (status) => PLAN_STATUS[status] ?? { label: status, tone: 'neutral' }
