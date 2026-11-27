import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import NotificationsPage from './pages/NotificationsPage'
import { advisorUser, seedSession, studentUser } from './test/helpers'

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
// The bell now opens a drop-down (NotificationsPanel); the full Notifications page is opened by its address, as
// "View all notifications" in the drop-down does.
const openNotifications = () =>
  act(async () => {
    window.location.hash = '/notifications'
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

afterEach(() => vi.unstubAllGlobals())

it('revalidates a restored inbox after notifications changed elsewhere', async () => {
  mockFetch(listResponse([unread]), listResponse([{ ...unread, read: true }, read]))
  const props = { user: studentUser, token: 'token', onSessionExpired: vi.fn(), onNavigate: vi.fn() }
  const { rerender } = render(<NotificationsPage {...props} />)
  await screen.findByText('1 unread')
  rerender(<NotificationsPage {...props} active={false} />)
  rerender(<NotificationsPage {...props} active />)
  expect(await screen.findByText('Welcome aboard.')).toBeInTheDocument()
  expect(screen.queryByText('1 unread')).not.toBeInTheDocument()
})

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

  describe('Req 117: a notification opens the page it is about', () => {
    const normalStudent = { id: 'u3', fullName: 'Nour Normal', email: 'nour@student.guc.edu.eg', role: 'normal_student' }
    const swapOpened = {
      id: 's1',
      type: 'swap',
      message: 'Your Winter 2026/2027 swap request is open.',
      link: 'swap-requests',
      read: false,
      createdAt: '2026-11-20T10:00:00.000Z',
    }
    const exitExam = {
      id: 'e1',
      type: 'exit_exam',
      message: 'Your exit-exam request for CSEN 801 was approved.',
      link: 'my-exit-exam',
      read: false,
      createdAt: '2026-11-20T09:00:00.000Z',
    }

    it('shows "Open <page>" and goes there without marking the notification read', async () => {
      // The list, then whatever Swap requests asks for (left pending: only its heading matters here).
      const fetchMock = mockFetch(listResponse([swapOpened]))
      fetchMock.mockImplementation(() => new Promise(() => {}))
      seedSession({ user: normalStudent })
      render(<App />)
      await openNotifications()
      await inMain().findByText(swapOpened.message)

      await userEvent.click(inMain().getByRole('button', { name: `Open Swap requests: ${swapOpened.message}` }))

      expect(screen.getByRole('heading', { name: 'Swap requests', level: 1 })).toBeInTheDocument()
      const calls = fetchMock.mock.calls.map(([url, options]) => [url, options?.method ?? 'GET'])
      expect(calls.some(([url, method]) => /\/notifications/.test(url) && method === 'PATCH')).toBe(false)
    })

    it("offers no link to a page the user's role doesn't have, to an unknown page, or when there is none", async () => {
      mockFetch(
        listResponse([
          { ...swapOpened, id: 'x1', message: 'Swap page, wrong role.' }, // advising students have no Swap requests page
          { ...swapOpened, id: 'x2', message: 'Unknown page.', link: 'constructor' },
          { ...swapOpened, id: 'x3', message: 'No link.', link: null },
          exitExam,
        ]),
      )
      seedSession({ user: studentUser }) // an advising student
      render(<App />)
      await openNotifications()
      await inMain().findByText(exitExam.message)

      const links = inMain().getAllByRole('button', { name: /^Open / })
      expect(links).toHaveLength(1)
      expect(links[0]).toHaveTextContent('Open My exit exam')
    })
  })

  describe('Req 120: Coordinator action notification links', () => {
    const coordinatorUser = { id: 'coord-1', fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: 'coordinator' }

    it('offers the matching Coordinator action link for all five Req 120 notification categories', async () => {
      mockFetch(
        listResponse([
          { id: 'r1', type: 'graduation_plan', message: 'Graduation plan submitted.', link: 'graduation-plans', read: false, createdAt: '2026-11-23T10:00:00.000Z' },
          { id: 'r2', type: 'exit_exam', message: 'Exit-exam request requires action.', link: 'exit-exam-requests', read: false, createdAt: '2026-11-23T09:59:00.000Z' },
          { id: 'r3', type: 'mandatory_course_removal', message: 'Mandatory-course removal requires action.', link: 'mandatory-course-removals', read: false, createdAt: '2026-11-23T09:58:00.000Z' },
          { id: 'r4', type: 'extra_hours', message: 'Extra-hours request requires action.', link: 'extra-hours', read: false, createdAt: '2026-11-23T09:57:00.000Z' },
          { id: 'r5', type: 'financial_reversal', message: 'Financial-reversal request requires action.', link: 'extra-hours-finance', read: false, createdAt: '2026-11-23T09:56:00.000Z' },
        ]),
      )
      seedSession({ user: coordinatorUser })
      render(<App />)
      await openNotifications()
      await inMain().findByText('Graduation plan submitted.')

      expect(inMain().getByRole('button', { name: 'Open Graduation plans: Graduation plan submitted.' })).toBeInTheDocument()
      expect(inMain().getByRole('button', { name: 'Open Exit-exam requests: Exit-exam request requires action.' })).toBeInTheDocument()
      expect(inMain().getByRole('button', { name: 'Open Mandatory-course removals: Mandatory-course removal requires action.' })).toBeInTheDocument()
      expect(inMain().getByRole('button', { name: 'Open Extra-hours requests: Extra-hours request requires action.' })).toBeInTheDocument()
      expect(inMain().getByRole('button', { name: 'Open Financial records: Financial-reversal request requires action.' })).toBeInTheDocument()
    })
  })

  describe('Req 121: advising deadline reminders for Advisors and Coordinators', () => {
    const coordinatorUser = { id: 'coord-1', fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: 'coordinator' }

    it('lets an Advisor check advising deadline reminders, shows open assigned schedules and opens Advising schedule draft', async () => {
      const reminderNote = {
        id: 'rem1',
        type: 'deadline_reminder',
        message: 'Reminder before the Winter 2026/2027 advising deadline (2026-11-30): 1 assigned schedule(s) remain open — Req121 Nadia OpenDraft (61-1211).',
        link: 'advising-schedule-draft',
        read: false,
        createdAt: '2026-11-24T01:00:00.000Z',
      }
      const fetchMock = mockFetch(
        listResponse([]),
        jsonResponse({
          success: true,
          data: {
            remindersSent: 1,
            openCount: 1,
            terms: [{ id: 't1', label: 'Winter 2026/2027', advisingDeadline: '2026-11-30T21:59:00.000Z' }],
            openSchedules: [
              {
                student: { id: 's1', fullName: 'Req121 Nadia OpenDraft', studentId: '61-1211', email: 'req121.nadia.draft@student.guc.edu.eg' },
                advisor: { id: 'u2', fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg' },
                term: { id: 't1', label: 'Winter 2026/2027', advisingDeadline: '2026-11-30T21:59:00.000Z' },
                scheduleStatus: 'Draft',
              },
            ],
          },
        }),
        listResponse([reminderNote]),
      )
      seedSession({ user: advisorUser })
      render(<App />)
      await openNotifications()
      await inMain().findByText(/You have no notifications yet/)

      await userEvent.click(inMain().getByRole('button', { name: 'Check advising deadline reminders' }))

      expect(await inMain().findByText(/1 assigned schedule\(s\) remain open before the advising deadline/)).toBeInTheDocument()
      expect(inMain().getByText(reminderNote.message)).toBeInTheDocument()
      expect(inMain().getByRole('button', { name: `Open Advising schedule draft: ${reminderNote.message}` })).toBeInTheDocument()
      const postCall = fetchMock.mock.calls.find(([url, opts]) => /\/notifications\/deadline-reminders$/.test(url) && opts?.method === 'POST')
      expect(postCall).toBeDefined()
    })

    it('shows the advising deadline reminders button for Coordinators and hides it from students', async () => {
      mockFetch(listResponse([]))
      seedSession({ user: coordinatorUser })
      const { unmount } = render(<App />)
      await openNotifications()
      await inMain().findByText(/You have no notifications yet/)
      expect(inMain().getByRole('button', { name: 'Check advising deadline reminders' })).toBeInTheDocument()
      unmount()

      mockFetch(listResponse([]))
      seedSession({ user: studentUser })
      render(<App />)
      await openNotifications()
      await inMain().findByText(/You have no notifications yet/)
      expect(inMain().queryByRole('button', { name: 'Check advising deadline reminders' })).not.toBeInTheDocument()
    })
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
})
