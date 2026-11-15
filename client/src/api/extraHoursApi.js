import { request } from './apiClient'
export const listExtraHours = (token, filters = {}) => {
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v))
  return request(`/extra-hours?${query}`, { token })
}
export const extraHoursAction = (token, id, action, body = {}) =>
  request(`/extra-hours/${id}/${action}`, { token, method: 'POST', body })
export const reverseExtraHours = async (token, id, body) => {
  await request(`/extra-hours-finance/${id}/reverse`, { token, method: 'POST', body })
  return request(`/extra-hours/${id}`, { token })
}
