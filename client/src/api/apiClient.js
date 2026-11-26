import { networkActivity } from '../utils/networkActivity'
import { toast } from '../utils/toast'

const BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:5000/api'

// An error whose message is already safe and friendly to show to the user.
export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

// Calls the API and unwraps the { success, data | error } envelope.
// Resolves with `data`; rejects with an ApiError carrying a readable message.
export async function request(path, options = {}) {
  // Counted while in flight, so the loading bar at the top of the app shows something is happening.
  networkActivity.begin()
  try {
    const data = await send(path, options)
    confirmChange(path, options.method)
    return data
    // No error toast: every page shows and announces its own error next to the action that failed, so a toast
    // would only repeat it (and background requests would raise toasts for failures nobody asked about).
  } finally {
    networkActivity.end()
  }
}

// A short "Saved" toast after a change succeeds (not after reads, signing in or out, or marking notifications read).
const CHANGE_MESSAGES = { POST: 'Done', PUT: 'Changes saved', PATCH: 'Changes saved', DELETE: 'Deleted' }
function confirmChange(path, method = 'GET') {
  const message = CHANGE_MESSAGES[method]
  if (message && !path.startsWith('/auth') && !path.startsWith('/notifications')) toast.show(message)
}

async function send(path, { method = 'GET', body, token } = {}) {
  let response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0)
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('The server sent an unexpected response. Please try again.', response.status)
  }

  if (!response.ok || !payload.success) {
    throw new ApiError(payload.error ?? 'Something went wrong. Please try again.', response.status)
  }
  return payload.data
}
