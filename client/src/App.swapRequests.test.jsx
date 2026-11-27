import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import SwapRequestsPage from './pages/SwapRequestsPage'
import { seedSession, studentUser } from './test/helpers'
import { formatDeadline } from './utils/termDisplay'
import { getUnreadCount } from './api/homeStatusApi'

const normalStudent = { id: 'n1', fullName: 'Nour Student', email: 'nour@student.guc.edu.eg', role: 'normal_student' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const slot = (type, groupNumber, day, startTime, endTime, room) => ({ id: `${type}-${groupNumber}-${day}`, type, groupNumber, day, startTime, endTime, room })
const lecture = slot('lecture', 1, 'Sunday', '08:30', '10:00', 'H13')
const tutorial1 = slot('tutorial', 1, 'Monday', '10:15', '11:45', 'C7.01')
const tutorial2 = slot('tutorial', 2, 'Monday', '12:00', '13:30', 'C7.02')
const tutorial3 = slot('tutorial', 3, 'Tuesday', '08:30', '10:00', 'C7.03')

const week = {
  student: { id: 'n1', fullName: 'Nour Student', studentId: '58-9001' },
  status: 'Processed',
  term: 'Winter 2026/2027',
  group: { major: 'CS', semester: 3, studyGroup: 'G2' },
  canPrint: true,
  schedule: {
    slots: [
      { ...lecture, courseCode: 'CSEN 301', courseName: 'Data Structures and Algorithms' },
      { ...tutorial2, courseCode: 'CSEN 301', courseName: 'Data Structures and Algorithms' },
    ],
  },
}
const group = (id, studyGroup, tutorial) => ({
  id,
  major: 'CS',
  semester: 3,
  studyGroup,
  totalCreditHours: 6,
  courses: [{ code: 'CSEN 301', name: 'Data Structures and Algorithms', creditHours: 6, lecture, tutorial, lab: null }],
})
const eligibleGroups = [
  { id: 'g1', term: 'Winter 2026/2027', group: { major: 'CS', semester: 3, studyGroup: 'G1' }, courses: group('g1', 'G1', tutorial1).courses },
  { id: 'g3', term: 'Winter 2026/2027', group: { major: 'CS', semester: 3, studyGroup: 'G3' }, courses: group('g3', 'G3', tutorial3).courses },
]
const ref = (id, studyGroup) => ({ id, major: 'CS', semester: 3, studyGroup })
const openRequest = {
  id: 'r1',
  term: 'Winter 2026/2027',
  swapDeadline: '2026-10-08T21:59:00.000Z',
  currentGroup: group('g1', 'G1', tutorial1),
  desiredGroups: [ref('g2', 'G2'), ref('g3', 'G3')],
  createdAt: '2026-09-28T09:00:00.000Z',
}
const ownOpen = {
  id: 'mine1',
  status: 'Open',
  term: 'Winter 2026/2027',
  swapDeadline: '2026-10-08T21:59:00.000Z',
  currentGroup: group('g2', 'G2', tutorial2),
  desiredGroups: [ref('g1', 'G1')],
  movedTo: null,
  closedReason: null,
  createdAt: '2026-09-29T09:00:00.000Z',
  completedAt: null,
  closedAt: null,
}
const currentTerm = { label: 'Winter 2026/2027', swapDeadline: '2026-10-08T21:59:00.000Z', swapDeadlinePassed: false }
const NOTHING = { currentTerm, submitted: [], completed: [] }

// Answers by method and URL. A route may be a function (called each time) or a list (one answer per call, the last
// one repeating), so a test can change what the page sees after an action.
const stubApi = (routes) => {
  const calls = {}
  const fetchMock = vi.fn(async (url, options = {}) => {
    const key = Object.keys(routes).find((route) => {
      const [method, path] = route.split(' ')
      return (options.method ?? 'GET') === method && url.endsWith(path)
    })
    if (!key) return response('Route not found.', 404)
    const answer = routes[key]
    if (typeof answer === 'function') return answer(options)
    calls[key] = (calls[key] ?? 0) + 1
    return answer[Math.min(calls[key], answer.length) - 1]
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const baseRoutes = (overrides = {}) => ({
  'GET /schedule-templates/weekly': () => response(week),
  'GET /schedule-templates/eligible-swap-groups': () => response({ eligibleGroups }),
  'GET /swap-requests/mine': () => response(NOTHING),
  'GET /swap-requests/open': () => response({ requests: [] }),
  ...overrides,
})

const openSwapRequests = async (user) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Swap requests' }))
  await screen.findByRole('heading', { name: 'Swap requests', level: 1 })
  return screen.findByRole('heading', { name: 'Your swap request', level: 2 })
}

it.each(['breadcrumb', 'browser back', 'menu'])('refreshes the weekly schedule after a swap via %s', async (destination) => {
  const user = userEvent.setup()
  let swapped = false
  stubApi(baseRoutes({
    'GET /schedule-templates/weekly': () => response({ ...week, group: { ...week.group, studyGroup: swapped ? 'G1' : 'G2' } }),
    'GET /schedule-templates/registered-courses': () => response({ totalCreditHours: 6, courses: group('g', 'G', swapped ? tutorial1 : tutorial2).courses }),
    'GET /swap-requests/open': () => response({ requests: swapped ? [] : [openRequest] }),
    'POST /swap-requests/r1/complete': () => {
      swapped = true
      return response({ swap: { movedTo: ref('g1', 'G1'), closedOwnRequest: false } })
    },
  }))
  seedSession({ user: normalStudent })
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'My schedule' }))
  await screen.findByText(/Winter 2026\/2027 · CS · Semester 3 · Group G2/)
  await user.click(screen.getByRole('button', { name: 'Swap requests' }))
  await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
  await user.click(within(screen.getByRole('region', { name: "Swap your schedule for group G1's?" })).getByRole('button', { name: 'Swap into group G1' }))
  await screen.findByText(/Swap completed\. You are now in group G1/)
  if (destination === 'breadcrumb') await user.click(within(document.querySelector('.app-breadcrumb')).getByRole('button', { name: 'My schedule' }))
  else if (destination === 'menu') await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'My schedule' }))
  else {
    window.location.hash = '/my-schedule'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }
  expect(await screen.findByText(/Winter 2026\/2027 · CS · Semester 3 · Group G1/)).toBeInTheDocument()
  expect(screen.queryByText(/Winter 2026\/2027 · CS · Semester 3 · Group G2/)).not.toBeInTheDocument()
})

it('refreshes the completer notification badge as soon as the swap succeeds', async () => {
  const user = userEvent.setup()
  let swapped = false
  getUnreadCount.mockImplementation(async () => swapped ? 1 : 0)
  stubApi(baseRoutes({
    'GET /swap-requests/open': () => response({ requests: swapped ? [] : [openRequest] }),
    'POST /swap-requests/r1/complete': () => {
      swapped = true
      return response({ swap: { movedTo: ref('g1', 'G1'), closedOwnRequest: false } })
    },
  }))
  try {
    seedSession({ user: normalStudent })
    await openSwapRequests(user)
    await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
    await user.click(within(screen.getByRole('region', { name: "Swap your schedule for group G1's?" })).getByRole('button', { name: 'Swap into group G1' }))
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument()
  } finally {
    getUnreadCount.mockImplementation(() => new Promise(() => {}))
  }
})

it('revalidates a restored swap page when another student submits a matching request', async () => {
  stubApi(baseRoutes({ 'GET /swap-requests/open': [response({ requests: [] }), response({ requests: [openRequest] })] }))
  const props = { token: 'token', onSessionExpired: vi.fn() }
  const { rerender } = render(<SwapRequestsPage {...props} />)
  await screen.findByText(/No open request asks for your group/)
  rerender(<SwapRequestsPage {...props} active={false} />)
  rerender(<SwapRequestsPage {...props} active />)
  expect(await screen.findByRole('button', { name: 'Swap into group G1' })).toBeInTheDocument()
})

describe('Req 35-39: Swap requests', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is in the sidebar for Normal Students only', () => {
    stubApi(baseRoutes())
    seedSession({ user: studentUser }) // an advising student
    render(<App />)

    expect(screen.queryByRole('button', { name: 'Swap requests' })).not.toBeInTheDocument()
  })

  describe('Req 35: submit a request', () => {
    it('shows the current group and full week read-only, and the eligible groups with their schedules', async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes())
      seedSession({ user: normalStudent })

      await openSwapRequests(user)

      const current = await screen.findByRole('region', { name: 'Your current group' })
      expect(within(current).getByRole('heading', { name: 'Your current group: CS · Semester 3 · Group G2' })).toBeInTheDocument()
      expect(within(within(current).getByRole('group', { name: 'Monday' })).getByText('Tutorial 2 · C7.02').closest('li'))
        .toHaveTextContent(/^12:00–13:30CSEN 301/)
      expect(within(current).queryByRole('textbox')).not.toBeInTheDocument()
      expect(within(current).queryByRole('checkbox')).not.toBeInTheDocument()

      const choices = screen.getByRole('group', { name: 'Groups you want to move to' })
      expect(within(choices).getAllByRole('checkbox').map((box) => box.labels[0].textContent)).toEqual([
        'CS · Semester 3 · Group G1',
        'CS · Semester 3 · Group G3',
      ])
      expect(within(choices).getByRole('row', { name: /CSEN 301 Lecture 1 · Sun 08:30-10:00 · H13 Tutorial 3 · Tue 08:30-10:00 · C7.03/ })).toBeInTheDocument()
    })

    it('asks for at least one group before sending anything', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(baseRoutes())
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('button', { name: 'Submit swap request' }))

      expect(screen.getByText('Choose at least one group you want to move to.')).toBeInTheDocument()
      const firstChoice = screen.getByRole('checkbox', { name: 'CS · Semester 3 · Group G1' })
      expect(firstChoice).toHaveFocus()
      expect(screen.getByRole('group', { name: 'Groups you want to move to' })).toHaveAccessibleDescription(
        /Choose at least one group you want to move to\./,
      )
      // Pressing submit again with nothing chosen brings focus back again.
      await user.click(screen.getByRole('button', { name: 'Submit swap request' }))
      expect(firstChoice).toHaveFocus()
      expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false)
    })

    it('sends only the chosen group ids, then shows the open request with a success message', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(
        baseRoutes({
          'POST /swap-requests': () => response({ request: { ...ownOpen, desiredGroups: [ref('g1', 'G1'), ref('g3', 'G3')] } }, 201),
          'GET /swap-requests/mine': [response(NOTHING), response({ submitted: [ownOpen], completed: [] })],
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('checkbox', { name: 'CS · Semester 3 · Group G1' }))
      await user.click(screen.getByRole('checkbox', { name: 'CS · Semester 3 · Group G3' }))
      await user.click(screen.getByRole('button', { name: 'Submit swap request' }))

      const notice = await screen.findByText('Your swap request is open. Students in group G1, G3 can now take it.')
      expect(notice).toHaveFocus()
      const post = fetchMock.mock.calls.find(([, options]) => options?.method === 'POST')
      expect(JSON.parse(post[1].body)).toEqual({ desiredGroupIds: ['g1', 'g3'] })
      const own = screen.getByRole('region', { name: 'Your open swap request' })
      expect(within(own).getByText('Open')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Submit swap request' })).not.toBeInTheDocument()
    })

    it("shows the server's refusal next to the button and keeps the choices", async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes({ 'POST /swap-requests': () => response('The schedule swap deadline for Winter 2026/2027 has passed.', 403) }))
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('checkbox', { name: 'CS · Semester 3 · Group G1' }))
      await user.click(screen.getByRole('button', { name: 'Submit swap request' }))

      expect(await screen.findByRole('alert')).toHaveTextContent('The schedule swap deadline for Winter 2026/2027 has passed.')
      expect(screen.getByRole('checkbox', { name: 'CS · Semester 3 · Group G1' })).toBeChecked()
    })

    it('shows the swap deadline before the student submits', async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes())
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      const deadline = screen.getByText('Swap deadline').nextElementSibling
      expect(within(deadline).getByText(formatDeadline(currentTerm.swapDeadline))).toHaveAttribute('dateTime', currentTerm.swapDeadline)
      expect(screen.getByRole('button', { name: 'Submit swap request' })).toBeInTheDocument()
    })

    it('once the deadline has passed, says so instead of offering the form', async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes({ 'GET /swap-requests/mine': () => response({ ...NOTHING, currentTerm: { ...currentTerm, swapDeadlinePassed: true } }) }))
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      expect(
        screen.getByText(
          `The swap deadline for Winter 2026/2027 passed on ${formatDeadline(currentTerm.swapDeadline)}. Swap requests can no longer be submitted, taken or withdrawn.`,
        ),
      ).toHaveClass('message-warning')
      expect(screen.queryByRole('button', { name: 'Submit swap request' })).not.toBeInTheDocument()
      expect(screen.queryByRole('group', { name: 'Groups you want to move to' })).not.toBeInTheDocument()
    })

    it('explains when no other group has exactly the same courses', async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes({ 'GET /schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: [] }) }))
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      expect(screen.getByText('No other group in Winter 2026/2027 has exactly your courses, so there is no group to swap into.')).toBeInTheDocument()
    })
  })

  describe('Req 36 & 37: requests I can take', () => {
    it("shows each request's group, schedule and wanted groups, without the requester's identity", async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes({ 'GET /swap-requests/open': () => response({ requests: [openRequest] }) }))
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      const request = await screen.findByRole('region', { name: 'Request from group G1' })
      expect(within(request).getByRole('heading', { name: 'CS · Semester 3 · Group G1' })).toBeInTheDocument()
      expect(within(request).getByText('G2, G3')).toBeInTheDocument()
      expect(within(request).getByRole('row', { name: /CSEN 301 Lecture 1 .* Tutorial 1 · Mon 10:15-11:45 · C7.01/ })).toBeInTheDocument()
    })

    it('swaps after a confirmation, then shows the new group', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(
        baseRoutes({
          'GET /swap-requests/open': [response({ requests: [openRequest] }), response({ requests: [] })],
          'POST /swap-requests/r1/complete': () =>
            response({ swap: { term: 'Winter 2026/2027', movedFrom: ref('g2', 'G2'), movedTo: ref('g1', 'G1'), closedOwnRequest: false } }),
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
      const confirm = screen.getByRole('region', { name: "Swap your schedule for group G1's?" })
      expect(confirm).toHaveFocus()
      expect(within(confirm).getByText(/The other student moves to your group,\s+G2/)).toBeInTheDocument()
      expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/complete'))).toBe(false)

      await user.click(within(confirm).getByRole('button', { name: 'Swap into group G1' }))

      expect(await screen.findByText('Swap completed. You are now in group G1, and your weekly schedule has changed.')).toHaveFocus()
      expect(screen.queryByRole('region', { name: 'Request from group G1' })).not.toBeInTheDocument()
    })

    it('cancelling the confirmation sends nothing and returns focus to the button', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(baseRoutes({ 'GET /swap-requests/open': () => response({ requests: [openRequest] }) }))
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
      await user.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.getByRole('button', { name: 'Swap into group G1' })).toHaveFocus()
      expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/complete'))).toBe(false)
    })

    it('when another student got there first, reloads and says why', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /swap-requests/open': [response({ requests: [openRequest] }), response({ requests: [] })],
          'POST /swap-requests/r1/complete': () => response('This request has already been completed by another student.', 409),
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
      await user.click(within(screen.getByRole('region', { name: /Swap your schedule/ })).getByRole('button', { name: 'Swap into group G1' }))

      expect(await screen.findByText('This request has already been completed by another student.')).toHaveFocus()
      expect(screen.getByText('No open request asks for your group, G2, right now.')).toBeInTheDocument()
    })

    it('after a "changed meanwhile" refusal for a request that is still listed, offers the button again', async () => {
      const user = userEvent.setup()
      let attempts = 0
      stubApi(
        baseRoutes({
          'GET /swap-requests/open': () => response({ requests: [openRequest] }), // still open and still eligible
          'POST /swap-requests/r1/complete': () => {
            attempts += 1
            return attempts === 1
              ? response('One of these schedules changed while saving. Reload and try again.', 409)
              : response({ swap: { term: 'Winter 2026/2027', movedFrom: ref('g2', 'G2'), movedTo: ref('g1', 'G1'), closedOwnRequest: false } })
          },
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
      await user.click(within(screen.getByRole('region', { name: /Swap your schedule/ })).getByRole('button', { name: 'Swap into group G1' }))

      expect(await screen.findByText('One of these schedules changed while saving. Reload and try again.')).toHaveFocus()
      expect(screen.queryByRole('button', { name: 'Swapping...' })).not.toBeInTheDocument()
      expect(screen.queryByRole('region', { name: /Swap your schedule/ })).not.toBeInTheDocument()

      // Trying again works.
      await user.click(screen.getByRole('button', { name: 'Swap into group G1' }))
      await user.click(within(screen.getByRole('region', { name: /Swap your schedule/ })).getByRole('button', { name: 'Swap into group G1' }))
      expect(await screen.findByText('Swap completed. You are now in group G1, and your weekly schedule has changed.')).toBeInTheDocument()
    })

    it('holds every other action while a swap is running, then frees them', async () => {
      const user = userEvent.setup()
      let finish
      const secondRequest = { ...openRequest, id: 'r3', currentGroup: group('g3', 'G3', tutorial3) }
      stubApi(
        baseRoutes({
          'GET /swap-requests/open': () => response({ requests: [openRequest, secondRequest] }),
          'POST /swap-requests/r1/complete': () =>
            new Promise((resolve) => {
              finish = () => resolve(response('Something went wrong on our side. Please try again.', 500))
            }),
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
      await user.click(within(screen.getByRole('region', { name: /Swap your schedule/ })).getByRole('button', { name: 'Swap into group G1' }))

      expect(await screen.findByRole('button', { name: 'Swapping...' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Swap into group G3' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Submit swap request' })).toBeDisabled()
      expect(screen.getByRole('checkbox', { name: 'CS · Semester 3 · Group G1' })).toBeDisabled()

      finish()

      expect(await within(screen.getByRole('region', { name: /Swap your schedule/ })).findByRole('alert')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Swap into group G3' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Submit swap request' })).toBeEnabled()
    })

    it('keeps the confirmation open with the reason when the server fails', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /swap-requests/open': () => response({ requests: [openRequest] }),
          'POST /swap-requests/r1/complete': () => response('Something went wrong on our side. Please try again.', 500),
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      await user.click(await screen.findByRole('button', { name: 'Swap into group G1' }))
      const confirm = screen.getByRole('region', { name: /Swap your schedule/ })
      await user.click(within(confirm).getByRole('button', { name: 'Swap into group G1' }))

      expect(await within(confirm).findByRole('alert')).toHaveTextContent('Something went wrong on our side.')
      expect(within(confirm).getByRole('button', { name: 'Swap into group G1' })).toBeEnabled()
    })
  })

  describe('Req 38 & 39: my requests', () => {
    it('withdraws my open request after a confirmation', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(
        baseRoutes({
          'GET /swap-requests/mine': [
            response({ submitted: [ownOpen], completed: [] }),
            response({ submitted: [{ ...ownOpen, status: 'Withdrawn', closedAt: '2026-09-30T09:00:00.000Z' }], completed: [] }),
          ],
          'POST /swap-requests/mine1/withdraw': () => response({ request: { ...ownOpen, status: 'Withdrawn' } }),
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      const own = await screen.findByRole('region', { name: 'Your open swap request' })
      expect(within(own).getByText('CS · Semester 3 · Group G2')).toBeInTheDocument()
      await user.click(within(own).getByRole('button', { name: 'Withdraw request' }))
      await user.click(within(screen.getByRole('region', { name: 'Withdraw your swap request?' })).getByRole('button', { name: 'Withdraw request' }))

      expect(await screen.findByText('Your swap request was withdrawn.')).toHaveFocus()
      expect(fetchMock.mock.calls.some(([url, options]) => url.endsWith('/mine1/withdraw') && options.method === 'POST')).toBe(true)
      expect(screen.getByRole('button', { name: 'Submit swap request' })).toBeInTheDocument() // a new one can be made
    })

    it('lists every request with its groups, status and outcome, and the ones I took', async () => {
      const user = userEvent.setup()
      const g1 = ref('g1', 'G1')
      stubApi(
        baseRoutes({
          'GET /swap-requests/mine': () =>
            response({
              submitted: [
                { ...ownOpen, id: 'a', status: 'Completed', movedTo: g1 },
                { ...ownOpen, id: 'b', status: 'Withdrawn', closedReason: 'moved_by_another_swap' },
                { ...ownOpen, id: 'c', status: 'Withdrawn' },
                { ...ownOpen, id: 'd', status: 'Expired' },
              ],
              completed: [{ id: 'e', status: 'Completed', term: 'Winter 2026/2027', tookGroup: ref('g3', 'G3'), leftGroup: g1, completedAt: '2026-09-29T10:00:00.000Z' }],
            }),
        }),
      )
      seedSession({ user: normalStudent })
      await openSwapRequests(user)

      const submitted = await screen.findByRole('region', { name: 'Requests you submitted' })
      const rows = within(submitted).getAllByRole('row').slice(1)
      expect(rows.map((row) => within(row).getAllByRole('cell').slice(3).map((cell) => cell.textContent))).toEqual([
        ['Completed', 'You moved to group G1'],
        ['Withdrawn', 'Closed when you took another request'],
        ['Withdrawn', 'You withdrew it'],
        ['Expired', 'The swap deadline passed'],
      ])
      const took = screen.getByRole('region', { name: 'Requests you took' })
      expect(within(took).getAllByRole('cell').slice(1).map((cell) => cell.textContent)).toEqual(['G1', 'G3', 'Completed'])
    })
  })

  it('labels every table cell, so the stacked phone layout still says what each value is', async () => {
    const user = userEvent.setup()
    stubApi(
      baseRoutes({
        'GET /swap-requests/open': () => response({ requests: [openRequest] }),
        'GET /swap-requests/mine': () =>
          response({
            submitted: [{ ...ownOpen, status: 'Withdrawn' }],
            completed: [{ id: 'e', status: 'Completed', term: 'Winter 2026/2027', tookGroup: ref('g3', 'G3'), leftGroup: ref('g1', 'G1'), completedAt: '2026-09-29T10:00:00.000Z' }],
          }),
      }),
    )
    seedSession({ user: normalStudent })
    await openSwapRequests(user)
    await screen.findByRole('region', { name: 'Requests you took' })

    const cells = screen.getAllByRole('table').flatMap((table) => [...table.querySelectorAll('tbody td, tbody th')])
    expect(cells.length).toBeGreaterThan(20)
    expect(cells.filter((cell) => !cell.dataset.label)).toEqual([])
  })

  it('shows every "nothing here" message the same way, as an info message', async () => {
    const user = userEvent.setup()
    stubApi(baseRoutes({ 'GET /schedule-templates/eligible-swap-groups': () => response({ eligibleGroups: [] }) }))
    seedSession({ user: normalStudent })
    await openSwapRequests(user)

    for (const text of [
      'No other group in Winter 2026/2027 has exactly your courses, so there is no group to swap into.',
      'No open request asks for your group, G2, right now.',
      "You haven't submitted or taken a swap request yet.",
    ]) {
      expect(screen.getByText(text)).toHaveClass('message', 'message-info')
    }
  })

  it('sets each request and each group to choose apart as its own list item', async () => {
    const user = userEvent.setup()
    stubApi(baseRoutes({ 'GET /swap-requests/open': () => response({ requests: [openRequest, { ...openRequest, id: 'r3' }] }) }))
    seedSession({ user: normalStudent })
    await openSwapRequests(user)

    for (const request of await screen.findAllByRole('region', { name: 'Request from group G1' })) expect(request).toHaveClass('swap-item')
    const options = screen.getAllByRole('checkbox').map((box) => box.closest('.swap-item'))
    expect(options.every(Boolean)).toBe(true)
    expect(within(options[0]).getAllByRole('table')).toHaveLength(1) // each checkbox with its own table only
  })

  it('explains that swaps open once the student is assigned to a group', async () => {
    const user = userEvent.setup()
    stubApi(baseRoutes({ 'GET /schedule-templates/weekly': () => response({ ...week, term: null, group: null, schedule: { slots: [] } }) }))
    seedSession({ user: normalStudent })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Swap requests' }))

    expect(await screen.findByText("You haven't been assigned to a study group yet. You can swap once the Coordinator assigns you.")).toBeInTheDocument()
  })

  it('offers Try again when the page fails to load', async () => {
    const user = userEvent.setup()
    stubApi(baseRoutes({ 'GET /swap-requests/open': [response('Something went wrong on our side. Please try again.', 500), response({ requests: [] })] }))
    seedSession({ user: normalStudent })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Swap requests' }))

    expect(await screen.findByText('Something went wrong on our side. Please try again.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Your swap request', level: 2 })).toBeInTheDocument()
  })
})
