import { request } from './apiClient'

// Policy Sandbox (Coordinators): every advising student's credit-hour limit, what it is made of, and their course
// statuses, with each major's curriculum. Read-only.
export const getPolicySandbox = (token) => request('/policy-sandbox', { token })
