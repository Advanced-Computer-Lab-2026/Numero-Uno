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
export async function request(path, { method = 'GET', body, token } = {}) {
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
