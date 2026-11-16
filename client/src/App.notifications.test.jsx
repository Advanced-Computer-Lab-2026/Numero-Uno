import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession } from './test/helpers'

const unread = { id: 'n1', type: 'general', message: 'Registration opens Sunday.', read: false, createdAt: '2026-10-02T10:00:00.000Z' }
const read = { id: 'n2', type: 'general', message: 'Welcome aboard.', read: true, createdAt: '2026-10-01T10:00:00.000Z' }

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
const listResponse = (notifications) =>
  jsonResponse({
    success: true,
    data: { notifications, unreadCount: notifications.filter((n) => !n.read).length },
  })

function mockFetch(...responses) {
  const fetchMock = vi.fn()
  responses.forEach((r) => fetchMock.mockImplementationOnce(() => r))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const inMain = () => within(screen.getByRole('main'))
const openNotifications = () => userEvent.click(screen.getByRole('button', { name: 'Notifications' }))

afterEach(() => vi.unstubAllGlobals())

describe('notifications page', () => {
  it('shows a skeleton while loading, then each notification with a read/unread badge', async () => {
    let resolve
    const fetchMock = mockFetch(new Promise((r) => (resolve = r)))
    const token = seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()

    expect(screen.getByText('Loading your notifications...')).toBeInTheDocument()

    resolve(listResponse([unread, read]))
    expect(await inMain().findByText('Registration opens Sunday.')).toBeInTheDocument()
    expect(screen.queryByText('Loading your notifications...')).not.toBeInTheDocument()
    expect(inMain().getByText('Welcome aboard.')).toBeInTheDocument()
    expect(inMain().getByText('Unread')).toBeInTheDocument()
    expect(inMain().getByText('Read')).toBeInTheDocument()
    expect(inMain().getByText('1 unread')).toBeInTheDocument()

    // The token identifies the user; no user id is sent.
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/notifications$/)
    expect(options.headers.Authorization).toBe(`Bearer ${token}`)
  })

  it('shows an info message when there are no notifications', async () => {
    mockFetch(listResponse([]))
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()

    expect(await inMain().findByText(/You have no notifications yet/)).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument()
  })

  it('shows an error with Try again, and recovers on retry', async () => {
    mockFetch(
      jsonResponse({ success: false, error: 'Something went wrong on our side. Please try again.' }, 500),
      listResponse([read]),
    )
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await inMain().findByText('Welcome aboard.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('marks one notification as read and keeps the list on screen', async () => {
    const fetchMock = mockFetch(
      listResponse([unread, read]),
      jsonResponse({ success: true, data: { notification: { ...unread, read: true } } }),
    )
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()
    await inMain().findByText('Registration opens Sunday.')

    await userEvent.click(inMain().getByRole('button', { name: /^Mark as read/ }))

    expect(await inMain().findByText('Marked as read.')).toBeInTheDocument()
    expect(inMain().queryByRole('button', { name: /^Mark as read/ })).not.toBeInTheDocument()
    expect(inMain().queryByText('Unread')).not.toBeInTheDocument()
    expect(inMain().getByText('All caught up')).toBeInTheDocument()
    expect(inMain().getByText('Registration opens Sunday.')).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/notifications\/n1\/read$/)
    expect(options.method).toBe('PATCH')
  })

  it('marks all notifications as read', async () => {
    const second = { ...unread, id: 'n3', message: 'Advising starts next week.' }
    const fetchMock = mockFetch(
      listResponse([unread, second, read]),
      jsonResponse({ success: true, data: { updated: 2 } }),
    )
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()
    await inMain().findByText('2 unread')

    await userEvent.click(inMain().getByRole('button', { name: 'Mark all as read' }))

    expect(await inMain().findByText('All notifications marked as read.')).toBeInTheDocument()
    expect(inMain().queryByText('Unread')).not.toBeInTheDocument()
    expect(inMain().getAllByText('Read')).toHaveLength(3)
    expect(inMain().queryByRole('button', { name: 'Mark all as read' })).not.toBeInTheDocument()
    expect(inMain().getByText('All caught up')).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/notifications\/read-all$/)
    expect(options.method).toBe('PATCH')
  })

  it('shows an error and keeps the notification unread when marking fails', async () => {
    mockFetch(
      listResponse([unread]),
      jsonResponse({ success: false, error: 'Something went wrong on our side. Please try again.' }, 500),
    )
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()
    await inMain().findByText('Registration opens Sunday.')

    await userEvent.click(inMain().getByRole('button', { name: /^Mark as read/ }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong on our side')
    expect(alert).toHaveFocus() // keyboard users land on the explanation, not back at the top
    expect(inMain().getByText('Unread')).toBeInTheDocument()
    expect(inMain().getByRole('button', { name: /^Mark as read/ })).toBeEnabled()
  })

  it('logs out with a notice when the server says the session is invalid', async () => {
    mockFetch(jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401))
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()

    const notice = await screen.findByText('Your session has expired. Please log in again.')
    expect(notice).toHaveClass('message-warning')
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument()
  })

  it('can go back to Home from the header', async () => {
    mockFetch(listResponse([read]))
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()
    await inMain().findByText('Welcome aboard.')

    await userEvent.click(screen.getByRole('button', { name: 'Home' }))
    expect(screen.getByRole('heading', { name: /^Welcome,/ })).toBeInTheDocument()
  })

  it('Req 121: checks advising deadline reminders and adds created reminder notifications to the list', async () => {
    const reminder = {
      id: 'n-rem-1',
      type: 'deadline_reminder',
      message: 'Reminder before the Winter 2026/2027 advising deadline (2026-11-20): 1 assigned schedule(s) remain open — Nour OpenSchedule (61-44444).',
      read: false,
      createdAt: '2026-11-15T12:00:00.000Z',
    }
    const fetchMock = mockFetch(
      listResponse([read]),
      jsonResponse({
        success: true,
        data: {
          remindersSent: 1,
          remindersCreated: 1,
          openCount: 1,
          openSchedulesCount: 1,
          terms: [{ id: 't1', label: 'Winter 2026/2027', advisingDeadline: '2026-11-20T00:00:00.000Z' }],
          openSchedules: [
            {
              student: { id: 's1', fullName: 'Nour OpenSchedule', studentId: '61-44444', email: 'nour@student.guc.edu.eg' },
              advisor: { id: 'u2', fullName: 'Adam Advisor', email: 'adam@guc.edu.eg' },
              term: { id: 't1', label: 'Winter 2026/2027', advisingDeadline: '2026-11-20T00:00:00.000Z' },
              scheduleStatus: 'Draft',
            },
          ],
        },
      }),
      listResponse([reminder, read]),
    )
    seedSession({ user: advisorUser })
    render(<App />)
    await openNotifications()
    await inMain().findByText('Welcome aboard.')

    await userEvent.click(inMain().getByRole('button', { name: 'Check advising deadline reminders' }))

    expect(
      await inMain().findByText(/1 assigned schedule\(s\) remain open before the advising deadline/i),
    ).toBeInTheDocument()
    expect(inMain().getByText(reminder.message)).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[1]
    expect(url).toMatch(/\/notifications\/deadline-reminders$/)
    expect(options.method).toBe('POST')
  })
})
