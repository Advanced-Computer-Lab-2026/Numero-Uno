import { ApiError, request } from './apiClient'
export const listExtraHours = (token, filters = {}, signal) => {
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v))
  return request(`/extra-hours?${query}`, { token, signal })
}
export const getExtraHoursRequest = (token, id, signal) =>
  request(`/extra-hours/${encodeURIComponent(id)}`, { token, signal })
export const extraHoursAction = (token, id, action, body = {}) =>
  request(`/extra-hours/${id}/${action}`, { token, method: 'POST', body })
export const reverseExtraHours = async (token, id, body) => {
  await request(`/extra-hours-finance/${id}/reverse`, { token, method: 'POST', body })
  return request(`/extra-hours/${id}`, { token })
}

// Req 94: resolves with { receipt }, either a paid receipt or a deferred-payment confirmation (see `kind`).
export const getExtraHoursReceipt = (token, id) =>
  request(`/extra-hours/${encodeURIComponent(id)}/receipt`, { token })

// Req 94: downloads the same document as a PDF Blob. `request` only handles JSON, so this fetches
// directly (as the transcript download does). Error responses still use the JSON envelope.
export async function downloadExtraHoursReceiptPdf(token, id) {
  const baseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'
  let response
  try {
    response = await fetch(`${baseUrl}/extra-hours/${encodeURIComponent(id)}/receipt/pdf`, { headers: { Authorization: `Bearer ${token}` } })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0)
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new ApiError(payload?.error ?? 'Could not download the document. Please try again.', response.status)
  }
  return response.blob()
}
