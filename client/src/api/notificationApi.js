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
