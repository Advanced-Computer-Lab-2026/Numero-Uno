import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import SlotChangeRequestsPage from './pages/SlotChangeRequestsPage'
import { seedSession, studentUser } from './test/helpers'
import { formatDeadline } from './utils/termDisplay'

// studentUser is an Advising Student.
const normalStudent = { id: 'n1', fullName: 'Nour Student', email: 'nour@student.guc.edu.eg', role: 'normal_student' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const slot = (id, type, groupNumber, day, startTime, endTime, room) => ({ id, type, groupNumber, day, startTime, endTime, room })
const csen401 = { id: 'c401', code: 'CSEN 401', name: 'Computer Programming Lab' }
const csen403 = { id: 'c403', code: 'CSEN 403', name: 'Concepts of Programming Languages' }
const lecture = slot('s-l2', 'lecture', 2, 'Sunday', '08:30', '10:00', 'H13')
const tutorial = slot('s-t1', 'tutorial', 1, 'Monday', '10:15', '11:45', 'C7.01')
const lab = slot('s-lab1', 'lab', 1, 'Tuesday', '12:00', '13:30', 'C6.204')
const assigned = (course, item, pendingRequestId = null) => ({ course, componentType: item.type, slot: item, pendingRequestId })

const DEADLINE = '2027-01-15T23:59:00.000Z'
const readySchedule = (overrides = {}) => ({
  term: 'Winter 2026/2027',
  status: 'Ready for Student Review',
  advisingDeadline: DEADLINE,
  advisingDeadlinePassed: false,
  canRequest: true,
  unavailableReason: null,
  slots: [assigned(csen401, lecture), assigned(csen401, tutorial), assigned(csen403, lab)],
  ...overrides,
})
const closed = (unavailableReason, overrides = {}) => readySchedule({ canRequest: false, unavailableReason, slots: [], ...overrides })

const pendingRequest = {
  id: 'r1',
  status: 'Pending',
  term: 'Winter 2026/2027',
  course: csen401,
  componentType: 'tutorial',
  currentSlot: tutorial,
  note: 'Group 2 if possible',
  response: null,
  replacementSlot: null,
  createdAt: '2026-11-20T09:00:00.000Z',
  withdrawnAt: null,
}
const ANSWERED_AT = '2026-11-21T10:00:00.000Z'
const approvedRequest = {
  ...pendingRequest,
  id: 'r2',
  status: 'Approved',
  response: { note: 'Moved you to tutorial 2.', respondedAt: ANSWERED_AT, respondedBy: { fullName: 'Nadia Farouk', role: 'advisor' } },
  replacementSlot: slot('s-t2', 'tutorial', 2, 'Saturday', '08:30', '10:00', 'C7.02'),
}
const rejectedRequest = {
  ...pendingRequest,
  id: 'r3',
  status: 'Rejected',
  course: csen403,
  componentType: 'lab',
  currentSlot: lab,
  note: null,
  response: { note: null, respondedAt: ANSWERED_AT, respondedBy: { fullName: 'Tarek Zaki', role: 'coordinator' } },
}
const withdrawnRequest = {
  ...pendingRequest,
  id: 'r4',
  status: 'Withdrawn',
  componentType: 'lecture',
  currentSlot: lecture,
  note: null,
  withdrawnAt: '2026-11-20T12:00:00.000Z',
}

// The value shown for a details label inside a request.
const detail = (region, label) => within(region).getByText(label, { selector: 'dt' }).nextElementSibling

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

const mine = (schedule = readySchedule(), requests = []) => response({ schedule, requests })
const baseRoutes = (overrides = {}) => ({ 'GET /slot-change-requests/mine': () => mine(), ...overrides })

const openPage = async (user) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))
  await screen.findByRole('heading', { name: 'Slot-change requests', level: 1 })
  return screen.findByRole('heading', { name: 'Request a slot change', level: 2 })
}

const posts = (fetchMock) => fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')

it('revalidates a restored slot-change page after an advisor decision', async () => {
  stubApi(baseRoutes({ 'GET /slot-change-requests/mine': [mine(readySchedule(), [pendingRequest]), mine(readySchedule(), [approvedRequest])] }))
  const props = { token: 'token', onSessionExpired: vi.fn() }
  const { rerender } = render(<SlotChangeRequestsPage {...props} />)
  await screen.findByRole('region', { name: 'CSEN 401 tutorial request, Pending' })
  rerender(<SlotChangeRequestsPage {...props} active={false} />)
  rerender(<SlotChangeRequestsPage {...props} active />)
  expect(await screen.findByText('Moved you to tutorial 2.')).toBeInTheDocument()
})

describe('Req 40-42: Slot-change requests', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is in the sidebar for Advising Students only', () => {
    stubApi(baseRoutes())
    seedSession({ user: normalStudent })
    render(<App />)

    expect(screen.queryByRole('button', { name: 'Slot-change requests' })).not.toBeInTheDocument()
  })

  it('shows a skeleton while loading, then the page', async () => {
    const user = userEvent.setup()
    let answer
    stubApi(baseRoutes({ 'GET /slot-change-requests/mine': () => new Promise((resolve) => (answer = resolve)) }))
    seedSession({ user: studentUser })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))

    expect(await screen.findByText('Loading your slot-change requests...')).toBeInTheDocument()
    answer(mine())
    expect(await screen.findByRole('heading', { name: 'Request a slot change', level: 2 })).toBeInTheDocument()
  })

  it('shows an error with Try again when the page fails to load', async () => {
    const user = userEvent.setup()
    stubApi(baseRoutes({ 'GET /slot-change-requests/mine': [response('Something went wrong on our side. Please try again.', 500), mine()] }))
    seedSession({ user: studentUser })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side. Please try again.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Request a slot change', level: 2 })).toBeInTheDocument()
  })

  describe('Req 40: request a slot change', () => {
    it('shows the advising deadline, and lists only my assigned slots, with no way to pick a replacement', async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes())
      seedSession({ user: studentUser })
      await openPage(user)

      const deadline = screen.getByText('Advising deadline').nextElementSibling
      expect(within(deadline).getByText(formatDeadline(DEADLINE))).toHaveAttribute('dateTime', DEADLINE)
      expect(screen.getByText('Academic term').nextElementSibling).toHaveTextContent('Winter 2026/2027')
      // The same spaced block as Scheduling preferences, kept apart from the form rather than run into it.
      const block = deadline.closest('dl')
      expect(block).toHaveClass('advising-details')
      expect(block.closest('form')).toBeNull()
      const select = screen.getByRole('combobox', { name: 'Slot to change' })
      expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
        'Choose a slot',
        'CSEN 401 · Lecture 2 · Sun 08:30-10:00 · H13',
        'CSEN 401 · Tutorial 1 · Mon 10:15-11:45 · C7.01',
        'CSEN 403 · Lab 1 · Tue 12:00-13:30 · C6.204',
      ])
      expect(select).toHaveAccessibleDescription("Your Advisor or Coordinator chooses the new slot; you can't change it yourself.")
      expect(screen.getAllByRole('combobox')).toHaveLength(1)
      expect(screen.getByRole('textbox', { name: 'Preference note (optional)' })).toHaveAccessibleDescription(
        /Mention a slot or day you would prefer, if any \(for example tutorial 3, or any Tuesday\)\. Your Advisor or Coordinator .* 0\/500 characters/,
      )
    })

    it('says "slot" for what changes and "Advisor or Coordinator" for who decides, everywhere on the page', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': () =>
            mine(readySchedule({ slots: [assigned(csen401, lecture), assigned(csen401, tutorial, 'r1')] }), [
              pendingRequest,
              approvedRequest,
            ]),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)
      await user.click(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' })) // its text too

      const page = screen.getByRole('main')
      const text = [page.textContent, ...[...page.querySelectorAll('[aria-label]')].map((el) => el.getAttribute('aria-label'))].join(' ')
      expect(text).not.toMatch(/\bgroups?\b/i)
      // Only who answered may be named by role alone, e.g. "Nadia Farouk (Advisor)".
      expect(text.replace(/\((Advisor|Coordinator)\)/g, '')).not.toMatch(/\bAdvisor\b(?! or Coordinator)/)
    })

    it('leaves out slots that already have a pending request, and says so', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': () =>
            mine(readySchedule({ slots: [assigned(csen401, lecture), assigned(csen401, tutorial, 'r1')] }), [pendingRequest]),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      const select = screen.getByRole('combobox', { name: 'Slot to change' })
      expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
        'Choose a slot',
        'CSEN 401 · Lecture 2 · Sun 08:30-10:00 · H13',
      ])
      expect(select).toHaveAccessibleDescription(/Slots that already have a pending request aren't listed\./)
    })

    it('asks for a slot before sending anything', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(baseRoutes())
      seedSession({ user: studentUser })
      await openPage(user)

      await user.click(screen.getByRole('button', { name: 'Submit request' }))

      const select = screen.getByRole('combobox', { name: 'Slot to change' })
      expect(select).toHaveFocus()
      expect(select).toHaveAccessibleDescription(/Choose the slot you want changed\./)
      expect(select).toHaveAttribute('aria-invalid', 'true')
      expect(posts(fetchMock)).toHaveLength(0)
    })

    it('sends the course, component type, current slot and note, then confirms and shows a fresh form', async () => {
      const user = userEvent.setup()
      let release
      const fetchMock = stubApi(
        baseRoutes({
          'POST /slot-change-requests': () =>
            new Promise((resolve) => (release = () => resolve(response({ request: pendingRequest }, 201)))),
          'GET /slot-change-requests/mine': [
            mine(),
            mine(readySchedule({ slots: [assigned(csen401, lecture), assigned(csen401, tutorial, 'r1'), assigned(csen403, lab)] }), [
              pendingRequest,
            ]),
          ],
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.selectOptions(screen.getByRole('combobox', { name: 'Slot to change' }), 'CSEN 401 · Tutorial 1 · Mon 10:15-11:45 · C7.01')
      await user.type(screen.getByRole('textbox', { name: 'Preference note (optional)' }), '  Group 2 if possible  ')
      expect(screen.getByText('23/500 characters')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Submit request' }))

      // While the request is in flight the button says so and nothing can be changed.
      expect(screen.getByRole('button', { name: 'Submitting...' })).toBeDisabled()
      expect(screen.getByRole('combobox', { name: 'Slot to change' })).toBeDisabled()
      release()

      const notice = await screen.findByText(
        'Your request to change your CSEN 401 tutorial slot is pending. Your Advisor or Coordinator will answer it here.',
      )
      await waitFor(() => expect(notice).toHaveFocus())
      expect(JSON.parse(posts(fetchMock)[0][1].body)).toEqual({
        courseId: 'c401',
        componentType: 'tutorial',
        currentSlotId: 's-t1',
        note: 'Group 2 if possible',
      })
      const select = screen.getByRole('combobox', { name: 'Slot to change' })
      expect(select).toHaveValue('')
      expect(within(select).queryByText(/Tutorial 1/)).not.toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'Preference note (optional)' })).toHaveValue('')
    })

    it('leaves an empty note out of the request', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(baseRoutes({ 'POST /slot-change-requests': () => response({ request: pendingRequest }, 201) }))
      seedSession({ user: studentUser })
      await openPage(user)

      await user.selectOptions(screen.getByRole('combobox', { name: 'Slot to change' }), 'CSEN 403 · Lab 1 · Tue 12:00-13:30 · C6.204')
      await user.type(screen.getByRole('textbox', { name: 'Preference note (optional)' }), '   ')
      await user.click(screen.getByRole('button', { name: 'Submit request' }))

      await screen.findByText(/is pending\./)
      expect(JSON.parse(posts(fetchMock)[0][1].body)).toEqual({ courseId: 'c403', componentType: 'lab', currentSlotId: 's-lab1' })
    })

    it('when the deadline passed meanwhile, reloads and says why instead of keeping a form that cannot succeed', async () => {
      const user = userEvent.setup()
      const reason = 'The advising deadline for Winter 2026/2027 has passed.'
      const fetchMock = stubApi(
        baseRoutes({
          'POST /slot-change-requests': () => response(reason, 403),
          'GET /slot-change-requests/mine': [mine(), mine(closed(reason, { advisingDeadlinePassed: true }))],
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.selectOptions(screen.getByRole('combobox', { name: 'Slot to change' }), 'CSEN 401 · Lecture 2 · Sun 08:30-10:00 · H13')
      await user.click(screen.getByRole('button', { name: 'Submit request' }))

      const notice = await screen.findByText(reason)
      expect(notice).toHaveFocus()
      expect(notice).toHaveClass('message-error')
      expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/slot-change-requests/mine'))).toHaveLength(2)
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
      expect(screen.getByText(/passed on .*Slot changes can no longer be requested\./)).toHaveClass('message-warning')
      expect(screen.queryByText(/reload/i)).not.toBeInTheDocument()
    })

    it('when the slot got a pending request meanwhile, reloads, so that slot is no longer offered', async () => {
      const user = userEvent.setup()
      const reason = 'You already have a pending request to change your CSEN 401 tutorial slot. Withdraw it before submitting another.'
      stubApi(
        baseRoutes({
          'POST /slot-change-requests': () => response(reason, 409),
          'GET /slot-change-requests/mine': [
            mine(),
            mine(readySchedule({ slots: [assigned(csen401, lecture), assigned(csen401, tutorial, 'r1'), assigned(csen403, lab)] }), [
              pendingRequest,
            ]),
          ],
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.selectOptions(screen.getByRole('combobox', { name: 'Slot to change' }), 'CSEN 401 · Tutorial 1 · Mon 10:15-11:45 · C7.01')
      await user.click(screen.getByRole('button', { name: 'Submit request' }))

      expect(await screen.findByText(reason)).toHaveFocus()
      const select = screen.getByRole('combobox', { name: 'Slot to change' })
      expect(within(select).queryByText(/Tutorial 1/)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Submit request' })).toBeEnabled()
      expect(screen.getByRole('region', { name: 'CSEN 401 tutorial request, Pending' })).toBeInTheDocument()
    })

    it('shows any other failure next to the button and keeps what was entered', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(
        baseRoutes({ 'POST /slot-change-requests': () => response('Something went wrong on our side. Please try again.', 500) }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.selectOptions(screen.getByRole('combobox', { name: 'Slot to change' }), 'CSEN 401 · Lecture 2 · Sun 08:30-10:00 · H13')
      await user.type(screen.getByRole('textbox', { name: 'Preference note (optional)' }), 'Any Tuesday')
      await user.click(screen.getByRole('button', { name: 'Submit request' }))

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Something went wrong on our side. Please try again.')
      expect(alert).toHaveFocus()
      expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/slot-change-requests/mine'))).toHaveLength(1)
      expect(screen.getByRole('combobox', { name: 'Slot to change' })).toHaveValue('s-l2')
      expect(screen.getByRole('textbox', { name: 'Preference note (optional)' })).toHaveValue('Any Tuesday')
      expect(screen.getByRole('button', { name: 'Submit request' })).toBeEnabled()
    })

    it("explains why a request can't be made while the schedule isn't ready for review, instead of the form", async () => {
      const user = userEvent.setup()
      const reason = "Your schedule isn't ready for your review yet. You can request a slot change once your Advisor or Coordinator marks it ready."
      stubApi(baseRoutes({ 'GET /slot-change-requests/mine': () => mine(closed(reason, { term: null, status: null, advisingDeadline: null })) }))
      seedSession({ user: studentUser })
      await openPage(user)

      expect(screen.getByText(reason)).toHaveClass('message-info')
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
      expect(screen.queryByText('Advising deadline')).not.toBeInTheDocument()
    })

    it('says requests are closed once the schedule is processed', async () => {
      const user = userEvent.setup()
      const reason = 'Your Winter 2026/2027 schedule is processed, so slot changes can no longer be requested.'
      stubApi(baseRoutes({ 'GET /slot-change-requests/mine': () => mine(closed(reason, { status: 'Processed' })) }))
      seedSession({ user: studentUser })
      await openPage(user)

      expect(screen.getByText(reason)).toHaveClass('message-info')
      expect(screen.queryByRole('button', { name: 'Submit request' })).not.toBeInTheDocument()
    })

    it('once the advising deadline has passed, says when instead of offering the form', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': () =>
            mine(closed('The advising deadline for Winter 2026/2027 has passed.', { advisingDeadlinePassed: true })),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      expect(
        screen.getByText(
          `The advising deadline for Winter 2026/2027 passed on ${formatDeadline(DEADLINE)}. Slot changes can no longer be requested.`,
        ),
      ).toHaveClass('message-warning')
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    })

    it('says so when every slot already has a pending request', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': () => mine(readySchedule({ slots: [assigned(csen401, tutorial, 'r1')] }), [pendingRequest]),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      expect(
        screen.getByText('Every slot in your schedule already has a pending request. Withdraw one to ask about that slot again.'),
      ).toBeInTheDocument()
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    })
  })

  describe('Req 41: view my requests, their statuses and the response', () => {
    it('colours each status the way the other request pages do, Pending in amber like My exit exam', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': () =>
            mine(readySchedule(), [pendingRequest, approvedRequest, rejectedRequest, withdrawnRequest]),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      const badge = (name) => within(screen.getByRole('region', { name })).getByText(name.split(', ')[1], { selector: '.badge' })
      expect(badge('CSEN 401 tutorial request, Pending')).toHaveClass('badge-warning')
      expect(badge('CSEN 401 tutorial request, Approved')).toHaveClass('badge-success')
      expect(badge('CSEN 403 lab request, Rejected')).toHaveClass('badge-error')
      expect(badge('CSEN 401 lecture request, Withdrawn')).toHaveClass('badge-neutral')
    })

    it('shows each request with its slot, my note, its status and the Advisor or Coordinator response', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': () =>
            mine(readySchedule(), [pendingRequest, approvedRequest, rejectedRequest, withdrawnRequest]),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)
      await screen.findByRole('heading', { name: 'Your requests', level: 2 })

      const pending = screen.getByRole('region', { name: 'CSEN 401 tutorial request, Pending' })
      expect(within(pending).getByRole('heading', { name: 'CSEN 401 Computer Programming Lab · Tutorial' })).toBeInTheDocument()
      expect(detail(pending, 'Status')).toHaveTextContent('Pending')
      expect(detail(pending, 'Academic term')).toHaveTextContent('Winter 2026/2027')
      expect(detail(pending, 'Slot')).toHaveTextContent('Tutorial 1 · Mon 10:15-11:45 · C7.01')
      expect(detail(pending, 'Your note')).toHaveTextContent('Group 2 if possible')
      expect(detail(pending, 'Response')).toHaveTextContent('Waiting for your Advisor or Coordinator')
      expect(within(pending).getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' })).toBeInTheDocument()

      const approved = screen.getByRole('region', { name: 'CSEN 401 tutorial request, Approved' })
      expect(detail(approved, 'Previous slot')).toHaveTextContent('Tutorial 1 · Mon 10:15-11:45 · C7.01')
      expect(detail(approved, 'New slot')).toHaveTextContent('Tutorial 2 · Sat 08:30-10:00 · C7.02')
      expect(detail(approved, 'Answered by')).toHaveTextContent('Nadia Farouk (Advisor)')
      expect(within(detail(approved, 'Answered by')).getByText(formatDeadline(ANSWERED_AT))).toHaveAttribute('dateTime', ANSWERED_AT)
      expect(detail(approved, 'Response')).toHaveTextContent('Moved you to tutorial 2.')
      expect(within(approved).queryByRole('button')).not.toBeInTheDocument()

      const rejected = screen.getByRole('region', { name: 'CSEN 403 lab request, Rejected' })
      expect(detail(rejected, 'Answered by')).toHaveTextContent('Tarek Zaki (Coordinator)')
      // An empty note is "—", as the app shows any empty value.
      expect(detail(rejected, 'Response').textContent).toBe('—')
      expect(detail(rejected, 'Your note').textContent).toBe('—')
      expect(screen.queryByText(/No note/)).not.toBeInTheDocument()
      expect(within(rejected).queryByText('New slot')).not.toBeInTheDocument()
      expect(within(rejected).queryByRole('button')).not.toBeInTheDocument()

      const withdrawn = screen.getByRole('region', { name: 'CSEN 401 lecture request, Withdrawn' })
      expect(detail(withdrawn, 'Withdrawn')).toHaveTextContent(formatDeadline(withdrawnRequest.withdrawnAt))
      expect(within(withdrawn).queryByText('Response')).not.toBeInTheDocument()
      expect(within(withdrawn).queryByRole('button')).not.toBeInTheDocument()
    })

    it("says so when I haven't made any request", async () => {
      const user = userEvent.setup()
      stubApi(baseRoutes())
      seedSession({ user: studentUser })
      await openPage(user)

      expect(screen.getByText("You haven't requested a slot change yet.")).toHaveClass('message-info')
    })

    it('shows which term each request belongs to, so requests from different terms can be told apart', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': () =>
            mine(readySchedule({ term: 'Spring 2026/2027' }), [
              { ...pendingRequest, term: 'Spring 2026/2027' },
              { ...rejectedRequest, course: csen401, componentType: 'tutorial', currentSlot: tutorial },
            ]),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      expect(detail(screen.getByRole('region', { name: 'CSEN 401 tutorial request, Pending' }), 'Academic term')).toHaveTextContent(
        'Spring 2026/2027',
      )
      expect(detail(screen.getByRole('region', { name: 'CSEN 401 tutorial request, Rejected' }), 'Academic term')).toHaveTextContent(
        'Winter 2026/2027',
      )
    })

    it('still shows my requests when a new one can no longer be made', async () => {
      const user = userEvent.setup()
      const reason = 'Your Winter 2026/2027 schedule is processed, so slot changes can no longer be requested.'
      stubApi(baseRoutes({ 'GET /slot-change-requests/mine': () => mine(closed(reason, { status: 'Processed' }), [approvedRequest]) }))
      seedSession({ user: studentUser })
      await openPage(user)

      expect(screen.getByRole('region', { name: 'CSEN 401 tutorial request, Approved' })).toBeInTheDocument()
    })
  })

  describe('Req 42: withdraw my pending request', () => {
    const withPending = (overrides = {}) =>
      baseRoutes({
        'GET /slot-change-requests/mine': [
          mine(readySchedule({ slots: [assigned(csen401, lecture), assigned(csen401, tutorial, 'r1')] }), [pendingRequest]),
          mine(readySchedule({ slots: [assigned(csen401, lecture), assigned(csen401, tutorial)] }), [
            { ...pendingRequest, status: 'Withdrawn', withdrawnAt: '2026-11-20T12:00:00.000Z' },
          ]),
        ],
        ...overrides,
      })

    it('withdraws it after a confirmation, then shows it as Withdrawn and offers the slot again', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(
        withPending({ 'POST /slot-change-requests/r1/withdraw': () => response({ request: { ...pendingRequest, status: 'Withdrawn' } }) }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.click(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' }))
      const confirm = screen.getByRole('region', { name: 'Withdraw your request to change your CSEN 401 tutorial slot?' })
      expect(confirm).toHaveFocus()
      expect(posts(fetchMock)).toHaveLength(0)

      await user.click(within(confirm).getByRole('button', { name: 'Withdraw request' }))

      expect(await screen.findByText('Your request to change your CSEN 401 tutorial slot was withdrawn.')).toHaveFocus()
      expect(posts(fetchMock).map(([url]) => url)).toEqual([expect.stringMatching(/\/slot-change-requests\/r1\/withdraw$/)])
      const withdrawn = screen.getByRole('region', { name: 'CSEN 401 tutorial request, Withdrawn' })
      expect(within(withdrawn).queryByRole('button')).not.toBeInTheDocument()
      expect(within(screen.getByRole('combobox', { name: 'Slot to change' })).getByText(/Tutorial 1/)).toBeInTheDocument()
    })

    it('cancelling the confirmation sends nothing and returns focus to the button', async () => {
      const user = userEvent.setup()
      const fetchMock = stubApi(withPending())
      seedSession({ user: studentUser })
      await openPage(user)

      await user.click(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' }))
      await user.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' })).toHaveFocus()
      expect(posts(fetchMock)).toHaveLength(0)
    })

    it('holds the other actions while withdrawing, and the button says so', async () => {
      const user = userEvent.setup()
      let release
      stubApi(
        withPending({
          'POST /slot-change-requests/r1/withdraw': () =>
            new Promise((resolve) => (release = () => resolve(response({ request: { ...pendingRequest, status: 'Withdrawn' } })))),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.click(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' }))
      await user.click(within(screen.getByRole('region', { name: /Withdraw your request/ })).getByRole('button', { name: 'Withdraw request' }))

      expect(screen.getByRole('button', { name: 'Withdrawing...' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Submit request' })).toBeDisabled()
      release()
      expect(await screen.findByText('Your request to change your CSEN 401 tutorial slot was withdrawn.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Submit request' })).toBeEnabled()
    })

    it('when the request was answered meanwhile, reloads and says why', async () => {
      const user = userEvent.setup()
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': [mine(readySchedule(), [pendingRequest]), mine(readySchedule(), [{ ...approvedRequest, id: 'r1' }])],
          'POST /slot-change-requests/r1/withdraw': () =>
            response('This request has already been approved, so it can no longer be withdrawn.', 409),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.click(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' }))
      await user.click(within(screen.getByRole('region', { name: /Withdraw your request/ })).getByRole('button', { name: 'Withdraw request' }))

      const notice = await screen.findByText('This request has already been approved, so it can no longer be withdrawn.')
      expect(notice).toHaveFocus()
      expect(notice).toHaveClass('message-error')
      expect(screen.getByRole('region', { name: 'CSEN 401 tutorial request, Approved' })).toBeInTheDocument()
    })

    it("clears the last action's success message, so a new error never sits under it", async () => {
      const user = userEvent.setup()
      const submitted = 'Your request to change your CSEN 401 tutorial slot is pending. Your Advisor or Coordinator will answer it here.'
      stubApi(
        baseRoutes({
          'GET /slot-change-requests/mine': [
            mine(),
            mine(readySchedule({ slots: [assigned(csen401, lecture), assigned(csen401, tutorial, 'r1'), assigned(csen403, lab)] }), [
              pendingRequest,
            ]),
          ],
          'POST /slot-change-requests': [
            response({ request: pendingRequest }, 201),
            response('Something went wrong on our side. Please try again.', 500),
          ],
          'POST /slot-change-requests/r1/withdraw': () => response('Something went wrong on our side. Please try again.', 500),
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)
      await user.selectOptions(screen.getByRole('combobox', { name: 'Slot to change' }), 'CSEN 401 · Tutorial 1 · Mon 10:15-11:45 · C7.01')
      await user.click(screen.getByRole('button', { name: 'Submit request' }))
      expect(await screen.findByText(submitted)).toBeInTheDocument()

      // A failed withdrawal: its error shows in the confirmation, and the success message is gone.
      await user.click(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' }))
      const confirm = screen.getByRole('region', { name: /Withdraw your request/ })
      await user.click(within(confirm).getByRole('button', { name: 'Withdraw request' }))
      expect(await within(confirm).findByRole('alert')).toHaveTextContent('Something went wrong on our side.')
      expect(screen.queryByText(submitted)).not.toBeInTheDocument()
      await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))

      // A failed submission, after another success: the same.
      await user.selectOptions(screen.getByRole('combobox', { name: 'Slot to change' }), 'CSEN 403 · Lab 1 · Tue 12:00-13:30 · C6.204')
      await user.click(screen.getByRole('button', { name: 'Submit request' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side.')
      expect(screen.queryByText(submitted)).not.toBeInTheDocument()
      expect(screen.getAllByRole('alert')).toHaveLength(1)
    })

    it('keeps the confirmation open with the error when the server fails, so it can be retried', async () => {
      const user = userEvent.setup()
      stubApi(
        withPending({
          'POST /slot-change-requests/r1/withdraw': [
            response('Something went wrong on our side. Please try again.', 500),
            response({ request: { ...pendingRequest, status: 'Withdrawn' } }),
          ],
        }),
      )
      seedSession({ user: studentUser })
      await openPage(user)

      await user.click(screen.getByRole('button', { name: 'Withdraw request: CSEN 401 tutorial' }))
      const confirm = screen.getByRole('region', { name: /Withdraw your request/ })
      await user.click(within(confirm).getByRole('button', { name: 'Withdraw request' }))

      expect(await within(confirm).findByRole('alert')).toHaveTextContent('Something went wrong on our side. Please try again.')
      await user.click(within(confirm).getByRole('button', { name: 'Withdraw request' }))
      expect(await screen.findByText('Your request to change your CSEN 401 tutorial slot was withdrawn.')).toBeInTheDocument()
    })
  })
})
