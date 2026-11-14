import { request } from './apiClient'

// Req 116. Resolves with { configured, provider, connected, connectedAt, lastSyncedAt, eventCount }.
export const getCalendarStatus = (token) => request('/calendar', { token })

// Resolves with { authUrl }: Google's sign-in page, where the student allows access to their calendar events.
export const startGoogleConnection = (token) => request('/calendar/google/connect', { method: 'POST', token })

// Resolves with { eventCount, lastSyncedAt }.
export const syncCalendar = (token) => request('/calendar/sync', { method: 'POST', token })

// Resolves with { connected: false }.
export const disconnectCalendar = (token) => request('/calendar', { method: 'DELETE', token })
