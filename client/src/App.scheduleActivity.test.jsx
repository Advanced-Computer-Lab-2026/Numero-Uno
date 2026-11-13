import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const admin = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }
const normalStudentUser = { id: 'n1', fullName: 'Nour Normal', email: 'nour@student.guc.edu.eg', role: 'normal_student' }

const processed = {
  id: 'e1',
  student: { id: 's1', studentId: '58-1001', fullName: 'Ahmed Hassan' },
  action: 'processed',
  scheduleVersion: 1,
  staff: { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg', role: 'advisor' },
  reason: null,
  createdAt: '2026-11-01T09:00:00.000Z',
}
const reopened = {
  id: 'e2',
  student: { id: 's1', studentId: '58-1001', fullName: 'Ahmed Hassan' },
  action: 'reopened',
  scheduleVersion: 1,
  staff: { fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: 'coordinator' },
  reason: 'Wrong lab group.',
  createdAt: '2026-11-02T09:00:00.000Z',
}

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const advisingStudent = {
  id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001', role: 'advising_student',
  major: 'CS', currentSemester: 3, advisor: null, scheduleStatus: 'Processed', isActive: true,
  updatedAt: '2026-10-07T10:00:00.000Z',
}
const normalStudent = { ...advisingStudent, id: 's2', fullName: 'Rana Wael', studentId: '58-2001', role: 'normal_student' }
const filters = { studentTypes: [], advisors: [], majors: [], academicStandings: [], scheduleStatuses: [], blockingSteps: [] }
const emptyWeek = { student: {}, status: 'No schedule yet', term: null, group: null, schedule: { slots: [] }, canPrint: false }

// Answers every request the Students page and the history make; `history` decides what the history gets.
const stubApi = (history) => {
  const fetchMock = vi.fn(async (url) => {
    if (url.endsWith('/schedule-activity')) return history(url)
    if (/\/schedule-activity\/students\/s\d$/.test(url)) return history(url)
    if (url.endsWith('/users/students/filters')) return response({ filters })
    if (/\/users\/students(\?|$)/.test(url)) return response({ students: [advisingStudent, normalStudent] })
    if (url.endsWith('/users/students/s1')) return response({ student: advisingStudent })
    if (url.endsWith('/users/students/s2')) return response({ student: normalStudent })
    if (/\/schedule-templates\/weekly\/s\d$/.test(url)) return response(emptyWeek)
    return response('Route not found.', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const inMain = () => within(screen.getByRole('main'))
const openHistory = (user) => user.click(screen.getByRole('button', { name: 'Schedule activity' }))
const historyCalls = (fetchMock) => fetchMock.mock.calls.filter(([url]) => url.includes('/schedule-activity'))

afterEach(() => vi.unstubAllGlobals())

describe('Req 123: global schedule activity history', () => {
  it.each([
    ['coordinator', coordinator],
    ['administrator', admin],
  ])('is linked in the sidebar for a %s', (_role, user) => {
    stubApi(() => response({ entries: [], total: 0 }))
    seedSession({ user })
    render(<App />)

    expect(screen.getByRole('button', { name: 'Schedule activity' })).toBeInTheDocument()
  })

  it.each([
    ['advisor', advisorUser],
    ['advising student', studentUser],
    ['normal student', normalStudentUser],
  ])('is not linked for a %s', (_role, user) => {
    stubApi(() => response({ entries: [], total: 0 }))
    seedSession({ user })
    render(<App />)

    expect(screen.queryByRole('button', { name: 'Schedule activity' })).not.toBeInTheDocument()
  })

  it('shows a loading state, then every entry with all the required details, newest first', async () => {
    const user = userEvent.setup()
    let resolve
    const fetchMock = stubApi(() => new Promise((r) => (resolve = r)))
    const token = seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)

    expect(screen.getByText('Loading schedule activity...')).toBeInTheDocument()
    resolve(response({ entries: [reopened, processed], total: 2 }))

    expect(await inMain().findByText('2 entries, newest first.')).toBeInTheDocument()
    expect(inMain().getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Date and time',
      'Student ID',
      'Action',
      'Schedule version',
      'Staff member',
      'Role',
      'Reopening reason',
    ])
    const rows = inMain().getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)

    const first = within(rows[0])
    expect(first.getByText('58-1001')).toBeInTheDocument()
    expect(first.getByText('Ahmed Hassan')).toBeInTheDocument()
    expect(first.getByText('Reopened')).toBeInTheDocument()
    expect(first.getByText('Version 1')).toBeInTheDocument()
    expect(first.getByText('Dr. Tarek Zaki')).toBeInTheDocument()
    expect(first.getByText('tarek.zaki@guc.edu.eg')).toBeInTheDocument()
    expect(first.getByText('Coordinator')).toBeInTheDocument()
    expect(first.getByText('Wrong lab group.')).toBeInTheDocument()
    expect(first.getByText((_, el) => el?.tagName === 'TIME' && el.getAttribute('datetime') === reopened.createdAt)).toBeInTheDocument()

    const second = within(rows[1])
    expect(second.getByText('Processed')).toBeInTheDocument()
    expect(second.getByText('Dr. Nadia Farouk')).toBeInTheDocument()
    expect(second.getByText('nadia.farouk@guc.edu.eg')).toBeInTheDocument()
    expect(second.getByText('Advisor')).toBeInTheDocument()
    // A processing entry has no reopening reason.
    expect(rows[1].lastElementChild).toHaveTextContent('—')

    const [url, options] = historyCalls(fetchMock)[0]
    expect(url).toMatch(/\/schedule-activity$/)
    expect(options.headers.Authorization).toBe(`Bearer ${token}`)
  })

  it('offers no way to add, edit or delete an entry', async () => {
    const user = userEvent.setup()
    stubApi(() => response({ entries: [reopened, processed], total: 2 }))
    seedSession({ user: admin })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('2 entries, newest first.')

    expect(inMain().queryAllByRole('button')).toHaveLength(0)
    expect(inMain().queryAllByRole('textbox')).toHaveLength(0)
  })

  it('explains an empty history', async () => {
    const user = userEvent.setup()
    stubApi(() => response({ entries: [], total: 0 }))
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)

    expect(await inMain().findByText(/No schedule activity has been recorded yet/)).toBeInTheDocument()
    expect(inMain().queryByRole('table')).not.toBeInTheDocument()
  })

  it('says when only the newest entries are shown', async () => {
    const user = userEvent.setup()
    stubApi(() => response({ entries: [reopened, processed], total: 450 }))
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)

    expect(await inMain().findByText('Showing the newest 2 of 450 entries.')).toBeInTheDocument()
  })

  it('shows an error with a retry that loads the history', async () => {
    const user = userEvent.setup()
    let fail = true
    stubApi(() => (fail ? response('Something went wrong on our side. Please try again.', 500) : response({ entries: [processed], total: 1 })))
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)

    expect(await inMain().findByText('Something went wrong on our side. Please try again.')).toBeInTheDocument()
    fail = false
    await user.click(inMain().getByRole('button', { name: 'Try again' }))

    expect(await inMain().findByText('1 entry, newest first.')).toBeInTheDocument()
  })

  it('sends the user back to the login page when the session has expired', async () => {
    const user = userEvent.setup()
    stubApi(() => response('Your session has expired. Please log in again.', 401))
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)

    expect(await screen.findByText('Your session has expired. Please log in again.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Schedule activity' })).not.toBeInTheDocument()
  })
})

describe("Req 123: one student's schedule activity, from the student's details", () => {
  const openStudent = async (user, name) => {
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Students' }))
    await user.click(await screen.findByRole('button', { name: `Open ${name}` }))
  }

  it.each([
    ['coordinator', coordinator],
    ['administrator', admin],
  ])("shows a %s the selected advising student's history only", async (_role, staff) => {
    const user = userEvent.setup()
    const fetchMock = stubApi(() => response({ student: reopened.student, entries: [reopened, processed], total: 2 }))
    seedSession({ user: staff })
    await openStudent(user, 'Ahmed Hassan')

    const section = within(await screen.findByRole('region', { name: 'Schedule activity' }))
    expect(await section.findByText('2 entries, newest first.')).toBeInTheDocument()
    expect(section.getAllByRole('row').slice(1)).toHaveLength(2)
    expect(section.getByText('Wrong lab group.')).toBeInTheDocument()

    const calls = historyCalls(fetchMock)
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toMatch(/\/schedule-activity\/students\/s1$/)
  })

  it('explains when the student has no history yet', async () => {
    const user = userEvent.setup()
    stubApi(() => response({ student: reopened.student, entries: [], total: 0 }))
    seedSession({ user: coordinator })
    await openStudent(user, 'Ahmed Hassan')

    const section = within(await screen.findByRole('region', { name: 'Schedule activity' }))
    expect(await section.findByText(/No schedule activity has been recorded for this student yet/)).toBeInTheDocument()
  })

  it('is not shown for a normal student, who has no advising schedule', async () => {
    const user = userEvent.setup()
    const fetchMock = stubApi(() => response({ entries: [], total: 0 }))
    seedSession({ user: coordinator })
    await openStudent(user, 'Rana Wael')

    await screen.findByRole('region', { name: 'Weekly schedule' })
    expect(screen.queryByRole('region', { name: 'Schedule activity' })).not.toBeInTheDocument()
    expect(historyCalls(fetchMock)).toHaveLength(0)
  })
})

describe('Req 124: filter the schedule activity history by action type and date range', () => {
  // Answers like the server: narrows [reopened (2 Nov), processed (1 Nov)] by the query it is sent.
  const stubFilteredApi = () => {
    const fetchMock = vi.fn(async (url) => {
      if (!url.includes('/schedule-activity')) return response('Route not found.', 404)
      const params = new URL(url, 'http://localhost').searchParams
      const entries = [reopened, processed].filter(
        (entry) =>
          (!params.get('action') || entry.action === params.get('action')) &&
          (!params.get('from') || new Date(entry.createdAt) >= new Date(params.get('from'))) &&
          (!params.get('to') || new Date(entry.createdAt) <= new Date(params.get('to'))),
      )
      return response({ entries, total: entries.length })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  const lastQuery = (fetchMock) => new URL(historyCalls(fetchMock).at(-1)[0], 'http://localhost').searchParams
  const filterGroup = () => within(screen.getByRole('group', { name: 'Filter the history' }))
  const setDate = (label, value) => fireEvent.change(filterGroup().getByLabelText(label), { target: { value } })

  const openFiltered = async (user, staff = coordinator) => {
    const fetchMock = stubFilteredApi()
    seedSession({ user: staff })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('2 entries, newest first.')
    return fetchMock
  }

  it.each([
    ['coordinator', coordinator],
    ['administrator', admin],
  ])('gives a %s an action type filter and a date range, all empty at first', async (_role, staff) => {
    const user = userEvent.setup()
    const fetchMock = await openFiltered(user, staff)

    const action = filterGroup().getByLabelText('Action type')
    expect(action).toHaveValue('')
    expect(within(action).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'All actions',
      'Processed',
      'Reopened',
    ])
    expect(filterGroup().getByLabelText('From date')).toHaveValue('')
    expect(filterGroup().getByLabelText('To date')).toHaveValue('')
    expect(filterGroup().queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
    expect([...lastQuery(fetchMock).keys()]).toEqual([])
  })

  it.each([
    ['Processed', 'processed', 'Dr. Nadia Farouk', 'Dr. Tarek Zaki'],
    ['Reopened', 'reopened', 'Dr. Tarek Zaki', 'Dr. Nadia Farouk'],
  ])('shows only %s entries when that action type is chosen', async (label, value, shown, hidden) => {
    const user = userEvent.setup()
    const fetchMock = await openFiltered(user)

    await user.selectOptions(filterGroup().getByLabelText('Action type'), label)

    expect(await inMain().findByText('1 matching entry, newest first.')).toBeInTheDocument()
    expect(inMain().getAllByRole('row').slice(1)).toHaveLength(1)
    expect(inMain().getByText(shown)).toBeInTheDocument()
    expect(inMain().queryByText(hidden)).not.toBeInTheDocument()
    expect(lastQuery(fetchMock).get('action')).toBe(value)
  })

  it('sends the date range as whole days in the viewer\'s time zone, both ends included', async () => {
    const user = userEvent.setup()
    const fetchMock = await openFiltered(user)

    setDate('From date', '2026-11-02')
    await inMain().findByText('1 matching entry, newest first.')
    setDate('To date', '2026-11-02')
    await inMain().findByText('1 matching entry, newest first.')

    const query = lastQuery(fetchMock)
    expect(query.get('from')).toBe(new Date(2026, 10, 2, 0, 0, 0, 0).toISOString())
    expect(query.get('to')).toBe(new Date(2026, 10, 2, 23, 59, 59, 999).toISOString())
    expect(query.get('action')).toBeNull()
    expect(inMain().getByText('Reopened', { selector: '.badge' })).toBeInTheDocument()
  })

  it('combines the action type with the date range', async () => {
    const user = userEvent.setup()
    const fetchMock = await openFiltered(user)

    await user.selectOptions(filterGroup().getByLabelText('Action type'), 'Processed')
    await inMain().findByText('1 matching entry, newest first.')
    setDate('From date', '2026-11-02')

    expect(await inMain().findByText(/No entries match these filters/)).toBeInTheDocument()
    expect(inMain().queryByRole('table')).not.toBeInTheDocument()
    const query = lastQuery(fetchMock)
    expect(query.get('action')).toBe('processed')
    expect(query.get('from')).toBe(new Date(2026, 10, 2).toISOString())
  })

  it('clears every filter at once and shows the whole history again', async () => {
    const user = userEvent.setup()
    const fetchMock = await openFiltered(user)
    await user.selectOptions(filterGroup().getByLabelText('Action type'), 'Reopened')
    setDate('From date', '2026-11-01')
    setDate('To date', '2026-11-03')
    await inMain().findByText('1 matching entry, newest first.')

    await user.click(filterGroup().getByRole('button', { name: 'Clear filters' }))

    expect(await inMain().findByText('2 entries, newest first.')).toBeInTheDocument()
    expect(filterGroup().getByLabelText('Action type')).toHaveValue('')
    expect(filterGroup().getByLabelText('From date')).toHaveValue('')
    expect(filterGroup().getByLabelText('To date')).toHaveValue('')
    expect(filterGroup().queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
    expect([...lastQuery(fetchMock).keys()]).toEqual([])
  })

  it('explains an end date before the start date instead of sending it', async () => {
    const user = userEvent.setup()
    const fetchMock = await openFiltered(user)
    setDate('From date', '2026-11-05')
    await inMain().findByText(/No entries match these filters/)
    const callsBefore = historyCalls(fetchMock).length

    setDate('To date', '2026-11-01')

    expect(await inMain().findByText('The end date must not be before the start date.')).toBeInTheDocument()
    expect(filterGroup().getByLabelText('To date')).toHaveAttribute('aria-invalid', 'true')
    expect(inMain().queryByRole('table')).not.toBeInTheDocument()
    expect(historyCalls(fetchMock)).toHaveLength(callsBefore)

    // Fixing the range loads the history for it.
    setDate('To date', '2026-11-06')
    expect(await inMain().findByText(/No entries match these filters/)).toBeInTheDocument()
    expect(inMain().queryByText('The end date must not be before the start date.')).not.toBeInTheDocument()
    expect(historyCalls(fetchMock)).toHaveLength(callsBefore + 1)
  })

  it("shows the server's message when it refuses a filter, and keeps the filters to change", async () => {
    const user = userEvent.setup()
    // The unfiltered history loads; any filtered request is refused.
    const refusing = vi.fn(async (url) =>
      url.includes('?') ? response('Action type must be "processed" or "reopened".', 400) : response({ entries: [processed], total: 1 }),
    )
    vi.stubGlobal('fetch', refusing)
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('1 entry, newest first.')

    await user.selectOptions(filterGroup().getByLabelText('Action type'), 'Reopened')

    expect(await inMain().findByText('Action type must be "processed" or "reopened".')).toBeInTheDocument()
    expect(filterGroup().getByLabelText('Action type')).toHaveValue('reopened')
    expect(filterGroup().getByRole('button', { name: 'Clear filters' })).toBeInTheDocument()
  })

  it("has no filter bar on one student's history", async () => {
    const user = userEvent.setup()
    stubApi(() => response({ student: reopened.student, entries: [reopened, processed], total: 2 }))
    seedSession({ user: coordinator })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Students' }))
    await user.click(await screen.findByRole('button', { name: 'Open Ahmed Hassan' }))

    const section = within(await screen.findByRole('region', { name: 'Schedule activity' }))
    await section.findByText('2 entries, newest first.')
    expect(screen.queryByRole('group', { name: 'Filter the history' })).not.toBeInTheDocument()
  })
})
