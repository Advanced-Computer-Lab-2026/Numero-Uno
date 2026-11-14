import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import CalendarSyncPage from './pages/CalendarSyncPage'
import { advisorUser, fakeToken, seedSession, studentUser } from './test/helpers'

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })
const failure = (error, status) => ({ ok: false, status, json: async () => ({ success: false, error }) })
const status = (overrides = {}) => ({
  configured: true,
  provider: 'google',
  connected: false,
  connectedAt: null,
  lastSyncedAt: null,
  eventCount: 0,
  ...overrides,
})

function mockApi(routes) {
  const fetchMock = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname.replace(/^\/api/, '')}`
    const handler = routes[key]
    if (!handler) throw new Error(`Unexpected request: ${key}`)
    return typeof handler === 'function' ? handler() : handler
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const inMain = () => within(screen.getByRole('main'))
const renderPage = (props = {}) =>
  render(<CalendarSyncPage token={fakeToken()} onSessionExpired={vi.fn()} navigate={vi.fn()} {...props} />)

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('calendar sync (Req 116)', () => {
  it('is linked for students only', () => {
    seedSession({ user: advisorUser })
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Calendar sync' })).not.toBeInTheDocument()
  })

  it('connects through Google sign-in without ever asking for a password', async () => {
    mockApi({
      'GET /calendar': ok(status()),
      'POST /calendar/google/connect': ok({ authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc' }),
    })
    const navigate = vi.fn()
    renderPage({ navigate })
    await userEvent.click(await inMain().findByRole('button', { name: 'Connect Google Calendar' }))
    expect(navigate).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=abc')
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('refuses to leave the app for anything but Google sign-in over HTTPS', async () => {
    for (const authUrl of ['javascript:alert(1)', 'https://evil.example/o/oauth2', 'http://accounts.google.com/x']) {
      mockApi({ 'GET /calendar': ok(status()), 'POST /calendar/google/connect': ok({ authUrl }) })
      const navigate = vi.fn()
      const { unmount } = renderPage({ navigate })
      await userEvent.click(await inMain().findByRole('button', { name: 'Connect Google Calendar' }))
      expect(await inMain().findByText('Could not start Google sign-in. Please try again.')).toBeInTheDocument()
      expect(navigate).not.toHaveBeenCalled()
      unmount()
    }
  })

  it('synchronizes the schedule and shows how many weekly events were added', async () => {
    mockApi({
      'GET /calendar': ok(status({ connected: true })),
      'POST /calendar/sync': ok({ eventCount: 6, lastSyncedAt: '2026-11-14T10:00:00Z' }),
    })
    renderPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Synchronize schedule' }))
    expect(await inMain().findByText('Your schedule is in Google Calendar: 6 weekly events.')).toBeInTheDocument()
    expect(inMain().getByText('6')).toBeInTheDocument()
  })

  it("shows the server's reason when synchronizing fails", async () => {
    mockApi({
      'GET /calendar': ok(status({ connected: true })),
      'POST /calendar/sync': failure('You have no processed schedule to synchronize yet.', 409),
    })
    renderPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Synchronize schedule' }))
    expect(await inMain().findByText('You have no processed schedule to synchronize yet.')).toBeInTheDocument()
  })

  it('disconnects', async () => {
    mockApi({ 'GET /calendar': ok(status({ connected: true, eventCount: 4 })), 'DELETE /calendar': ok({ connected: false }) })
    renderPage()
    await userEvent.click(await inMain().findByRole('button', { name: 'Disconnect' }))
    expect(await inMain().findByText(/Google Calendar disconnected/)).toBeInTheDocument()
    expect(inMain().getByRole('button', { name: 'Connect Google Calendar' })).toBeInTheDocument()
  })

  it('explains when the server has no calendar provider set up', async () => {
    mockApi({ 'GET /calendar': ok(status({ configured: false })) })
    renderPage()
    expect(await inMain().findByText(/Calendar sync is not available yet/)).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Connect Google Calendar' })).not.toBeInTheDocument()
  })

  it("opens on Google's redirect back with the outcome, then clears it from the address", async () => {
    mockApi({ 'GET /calendar': ok(status({ connected: true })) })
    window.history.replaceState(null, '', '/?calendar=connected')
    seedSession({ user: { ...studentUser, role: 'normal_student' } })
    render(<App />)
    expect(await inMain().findByRole('heading', { name: 'Calendar sync' })).toBeInTheDocument()
    expect(inMain().getByText('Google Calendar connected. Synchronize to add your schedule.')).toBeInTheDocument()
    expect(window.location.search).toBe('')
  })
})
