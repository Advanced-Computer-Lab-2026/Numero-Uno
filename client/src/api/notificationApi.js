import { request } from './apiClient'

// The server decides whose notifications these are from the token; no user id is ever sent.

// Resolves with { notifications: [{ id, type, message, read, createdAt }], unreadCount }, newest first.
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

// Req 121: sends reminder notifications before the advising deadline for open assigned schedules.
export const sendDeadlineReminders = (token, termId) =>
  request('/notifications/deadline-reminders', {
    method: 'POST',
    token,
    body: termId ? { termId } : {},
  })

// Req 119: records a slot-change submission or withdrawal and notifies the assigned Advisor.
export const recordSlotChangeNotification = (token, { action, courseCode, slotType }) =>
  request('/notifications/slot-change', {
    method: 'POST',
    token,
    body: { action, courseCode, slotType },
  })
