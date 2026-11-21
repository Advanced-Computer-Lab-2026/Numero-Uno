import { ApiError, request } from './apiClient'

// Req 98-102 (Coordinator and Administrator only). A record is { id, student: { id, fullName, studentId },
// request: { id, courses }, amount, settlementOption, method, methodLabel, referenceType, reference, date,
// status, reversedAt, installment }.

// Req 99 & 100: `filters` is { search, settlementOption, status, from, to }, each optional. `from` and `to` are
// days as a date input gives them (YYYY-MM-DD) and mean whole days in the viewer's own time zone, so they
// are sent as the exact moments that day starts and ends here (as in the schedule-activity filters).
const startOfDay = (day) => new Date(`${day}T00:00:00`)
const endOfDay = (day) => new Date(`${day}T23:59:59.999`)

export function financeQuery({ search, settlementOption, status, from, to } = {}) {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  if (settlementOption) params.set('settlementOption', settlementOption)
  if (status) params.set('status', status)
  if (from) params.set('from', startOfDay(from).toISOString())
  if (to) params.set('to', endOfDay(to).toISOString())
  const query = params.toString()
  return query ? `?${query}` : ''
}

// Resolves with { records, total, limit }, newest first.
export const listFinanceRecords = (token, filters) => request(`/extra-hours-finance/records${financeQuery(filters)}`, { token })

// Req 127: every record matching `filters` (the same ones the list uses, with no 200-row limit) as a CSV
// Blob. `request` only handles JSON, so this fetches directly. Errors still use the JSON envelope.
export async function downloadFinanceRecordsCsv(token, filters) {
  const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'
  let response
  try {
    response = await fetch(`${baseUrl}/extra-hours-finance/records/export${financeQuery(filters)}`, { headers: { Authorization: `Bearer ${token}` } })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0)
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new ApiError(payload?.error ?? 'Could not export the records. Please try again.', response.status)
  }
  const fileName = /filename="([^"]+)"/.exec(response.headers?.get?.('Content-Disposition') ?? '')?.[1]
    ?? `extra-hours-financial-records-${new Date().toISOString().slice(0, 10)}.csv`
  return { blob: await response.blob(), fileName }
}

// Req 101: resolves with { record } including request history, reversal details and `reverseAction`.
export const getFinanceRecord = (token, id) => request(`/extra-hours-finance/records/${encodeURIComponent(id)}`, { token })

// Req 102: refunds a paid charge to the wallet or cancels an unpaid deferred charge (by request ID).
export const reverseFinanceRecord = (token, requestId, reason) =>
  request(`/extra-hours-finance/${encodeURIComponent(requestId)}/reverse`, { token, method: 'POST', body: { reason } })
