import { request } from './apiClient'

// The server decides whose notifications these are from the token; no user id is ever sent.

// Resolves with { notifications: [{ id, type, message, link, read, createdAt }], unreadCount }, newest first.
// `link` is the key of the app page the notification is about (e.g. 'swap-requests'), or null (Req 117).
export const getMyNotifications = (token) => request('/notifications', { token })

// Resolves with { notification } (the updated one). Marking an already-read notification is fine.
export const markNotificationRead = (token, id) =>
  request(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH', token })

// Resolves with { updated } (how many were unread).
export const markAllNotificationsRead = (token) =>
  request('/notifications/read-all', { method: 'PATCH', token })

// Req 121: resolves with { terms, openSchedules } for Advisors and Coordinators.
export const getOpenAssignedSchedules = (token, termId) => {
  const query = termId ? `?${new URLSearchParams({ termId })}` : ''
  return request(`/notifications/open-schedules${query}`, { token })
}

// Req 121: checks open assigned schedules before the advising deadline and records deduplicated reminders.
export const sendDeadlineReminders = (token, termId) =>
  request('/notifications/deadline-reminders', {
    method: 'POST',
    token,
    body: termId ? { termId } : {},
  })
