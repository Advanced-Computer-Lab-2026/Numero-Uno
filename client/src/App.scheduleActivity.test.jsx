import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'
import { activityCsv, activityFileName } from './utils/activityExport'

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

    // Nothing in the table can be clicked or typed into, and no control anywhere changes an entry.
    const table = within(inMain().getByRole('table'))
    expect(table.queryAllByRole('button')).toHaveLength(0)
    expect(table.queryAllByRole('textbox')).toHaveLength(0)
    expect(inMain().queryByRole('button', { name: /add|new|edit|delete|remove/i })).not.toBeInTheDocument()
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
    expect(filterGroup().queryByRole('button', { name: 'Clear search and filters' })).not.toBeInTheDocument()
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

    await user.click(filterGroup().getByRole('button', { name: 'Clear search and filters' }))

    expect(await inMain().findByText('2 entries, newest first.')).toBeInTheDocument()
    expect(filterGroup().getByLabelText('Action type')).toHaveValue('')
    expect(filterGroup().getByLabelText('From date')).toHaveValue('')
    expect(filterGroup().getByLabelText('To date')).toHaveValue('')
    expect(filterGroup().queryByRole('button', { name: 'Clear search and filters' })).not.toBeInTheDocument()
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
    expect(filterGroup().getByRole('button', { name: 'Clear search and filters' })).toBeInTheDocument()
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

describe("Req 125: search the schedule activity history by student ID or staff member's name or GUC email", () => {
  // Answers like the server: looks for the text in the student ID and the staff member's name and email.
  const stubSearchApi = () => {
    const fetchMock = vi.fn(async (url) => {
      if (!url.includes('/schedule-activity')) return response('Route not found.', 404)
      const params = new URL(url, 'http://localhost').searchParams
      const text = (params.get('search') ?? '').toLowerCase()
      const entries = [reopened, processed].filter(
        (entry) =>
          (!params.get('action') || entry.action === params.get('action')) &&
          [entry.student.studentId, entry.staff.fullName, entry.staff.email].some((value) => value.toLowerCase().includes(text)),
      )
      return response({ entries, total: entries.length })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  const lastQuery = (fetchMock) => new URL(historyCalls(fetchMock).at(-1)[0], 'http://localhost').searchParams
  const searchForm = () => within(screen.getByRole('search'))
  const searchBox = () => searchForm().getByRole('searchbox', { name: 'Search' })
  const filterGroup = () => within(screen.getByRole('group', { name: 'Filter the history' }))

  const openSearchable = async (user, staff = coordinator) => {
    const fetchMock = stubSearchApi()
    seedSession({ user: staff })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('2 entries, newest first.')
    return fetchMock
  }

  it.each([
    ['coordinator', coordinator],
    ['administrator', admin],
  ])('gives a %s a search box that says what it searches', async (_role, staff) => {
    const user = userEvent.setup()
    await openSearchable(user, staff)

    expect(searchBox()).toHaveValue('')
    expect(searchBox()).toHaveAccessibleDescription("Student ID or name (e.g. 58-1001), or a staff member's name or GUC email.")
    expect(searchForm().getByRole('button', { name: 'Search' })).toBeInTheDocument()
  })

  it.each([
    ['a student ID', '58-1001', 2],
    ["a staff member's name", 'Tarek', 1],
    ["a staff member's GUC email", 'nadia.farouk@guc.edu.eg', 1],
  ])('finds entries by %s with the Search button', async (_what, text, count) => {
    const user = userEvent.setup()
    const fetchMock = await openSearchable(user)

    await user.type(searchBox(), text)
    await user.click(searchForm().getByRole('button', { name: 'Search' }))

    expect(
      await inMain().findByText(count === 1 ? '1 matching entry, newest first.' : `${count} matching entries, newest first.`),
    ).toBeInTheDocument()
    expect(inMain().getAllByRole('row').slice(1)).toHaveLength(count)
    expect(lastQuery(fetchMock).get('search')).toBe(text)
  })

  it('searches with Enter, and only then: typing alone sends nothing', async () => {
    const user = userEvent.setup()
    const fetchMock = await openSearchable(user)
    const callsBefore = historyCalls(fetchMock).length

    await user.type(searchBox(), 'tarek')
    expect(historyCalls(fetchMock)).toHaveLength(callsBefore)

    await user.keyboard('{Enter}')

    expect(await inMain().findByText('1 matching entry, newest first.')).toBeInTheDocument()
    expect(inMain().getByText('Dr. Tarek Zaki')).toBeInTheDocument()
    expect(inMain().queryByText('Dr. Nadia Farouk')).not.toBeInTheDocument()
    expect(historyCalls(fetchMock)).toHaveLength(callsBefore + 1)
  })

  it('ignores spaces around the text and does not search again for the same text', async () => {
    const user = userEvent.setup()
    const fetchMock = await openSearchable(user)

    await user.type(searchBox(), '  tarek  {Enter}')
    await inMain().findByText('1 matching entry, newest first.')
    const calls = historyCalls(fetchMock).length
    await user.click(searchForm().getByRole('button', { name: 'Search' }))

    expect(lastQuery(fetchMock).get('search')).toBe('tarek')
    expect(historyCalls(fetchMock)).toHaveLength(calls)
  })

  it('says what was searched for and where it looks when nothing matches', async () => {
    const user = userEvent.setup()
    await openSearchable(user)

    await user.type(searchBox(), 'Ahmed{Enter}')

    expect(
      await inMain().findByText(
        'No entries match "Ahmed". Search looks in the student ID and the staff member\'s name and GUC email.',
      ),
    ).toBeInTheDocument()
    expect(inMain().queryByRole('table')).not.toBeInTheDocument()
  })

  it('combines with the action type filter', async () => {
    const user = userEvent.setup()
    const fetchMock = await openSearchable(user)

    await user.type(searchBox(), '58-1001{Enter}')
    await inMain().findByText('2 matching entries, newest first.')
    await user.selectOptions(filterGroup().getByLabelText('Action type'), 'Reopened')

    expect(await inMain().findByText('1 matching entry, newest first.')).toBeInTheDocument()
    const query = lastQuery(fetchMock)
    expect(query.get('search')).toBe('58-1001')
    expect(query.get('action')).toBe('reopened')
  })

  it('shows the whole history again when the search box is emptied', async () => {
    const user = userEvent.setup()
    const fetchMock = await openSearchable(user)
    await user.type(searchBox(), 'tarek{Enter}')
    await inMain().findByText('1 matching entry, newest first.')

    await user.clear(searchBox())

    expect(await inMain().findByText('2 entries, newest first.')).toBeInTheDocument()
    expect(lastQuery(fetchMock).get('search')).toBeNull()
  })

  it('clears the search together with the filters', async () => {
    const user = userEvent.setup()
    const fetchMock = await openSearchable(user)
    await user.type(searchBox(), 'tarek{Enter}')
    await user.selectOptions(filterGroup().getByLabelText('Action type'), 'Reopened')
    await inMain().findByText('1 matching entry, newest first.')

    await user.click(filterGroup().getByRole('button', { name: 'Clear search and filters' }))

    expect(await inMain().findByText('2 entries, newest first.')).toBeInTheDocument()
    expect(searchBox()).toHaveValue('')
    expect(filterGroup().getByLabelText('Action type')).toHaveValue('')
    expect([...lastQuery(fetchMock).keys()]).toEqual([])
  })

  it('does not accept more text than the server allows', async () => {
    const user = userEvent.setup()
    await openSearchable(user)

    expect(searchBox()).toHaveAttribute('maxlength', '100')
  })

  it("has no search box on one student's history", async () => {
    const user = userEvent.setup()
    stubApi(() => response({ student: reopened.student, entries: [reopened, processed], total: 2 }))
    seedSession({ user: coordinator })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Students' }))
    await user.click(await screen.findByRole('button', { name: 'Open Ahmed Hassan' }))

    const section = within(await screen.findByRole('region', { name: 'Schedule activity' }))
    await section.findByText('2 entries, newest first.')
    expect(section.queryByRole('searchbox')).not.toBeInTheDocument()
  })
})

describe('Req 126: export the displayed schedule activity history', () => {
  // The browser's file-saving pieces do not exist in the test environment, so they are replaced with
  // recorders: `saved` collects { fileName, text } for every file the page hands to the browser.
  const captureDownloads = () => {
    const saved = []
    const blobs = new Map()
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: vi.fn((blob) => {
        const url = `blob:test-${blobs.size + 1}`
        blobs.set(url, blob)
        return url
      }),
      revokeObjectURL: vi.fn(),
    }))
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      saved.push({ fileName: this.download, blob: blobs.get(this.href) })
    })
    return saved
  }
  const textOf = (blob) =>
    new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsText(blob)
    })
  const linesOf = async (blob) => (await textOf(blob)).replace(/^\uFEFF/, '').trimEnd().split('\r\n')

  const stubSearchableApi = () => {
    const fetchMock = vi.fn(async (url) => {
      if (!url.includes('/schedule-activity')) return response('Route not found.', 404)
      const params = new URL(url, 'http://localhost').searchParams
      const entries = [reopened, processed].filter((entry) => !params.get('action') || entry.action === params.get('action'))
      return response({ entries, total: entries.length })
    })
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  const today = activityFileName()
  const HEADER = 'Date and time,Student ID,Student name,Action,Schedule version,Staff member,Staff GUC email,Staff role,Reopening reason'

  afterEach(() => vi.restoreAllMocks())

  it.each([
    ['coordinator', coordinator],
    ['administrator', admin],
  ])('lets a %s export every displayed entry, with all its details, in the displayed order', async (_role, staff) => {
    const user = userEvent.setup()
    const saved = captureDownloads()
    stubSearchableApi()
    seedSession({ user: staff })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('2 entries, newest first.')

    await user.click(inMain().getByRole('button', { name: 'Export CSV' }))

    expect(saved).toHaveLength(1)
    expect(saved[0].fileName).toBe(today)
    expect(saved[0].fileName).toMatch(/^schedule-activity-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(saved[0].blob.type).toBe('text/csv;charset=utf-8')
    const lines = await linesOf(saved[0].blob)
    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe(HEADER)
    expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2},58-1001,Ahmed Hassan,Reopened,1,Dr\. Tarek Zaki,tarek\.zaki@guc\.edu\.eg,Coordinator,Wrong lab group\.$/)
    expect(lines[2]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2},58-1001,Ahmed Hassan,Processed,1,Dr\. Nadia Farouk,nadia\.farouk@guc\.edu\.eg,Advisor,$/)
    expect(await inMain().findByText(`Exported 2 entries to ${today}.`)).toBeInTheDocument()
  })

  it('exports only what the filters leave on screen', async () => {
    const user = userEvent.setup()
    const saved = captureDownloads()
    stubSearchableApi()
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('2 entries, newest first.')
    await user.selectOptions(screen.getByLabelText('Action type'), 'Reopened')
    await inMain().findByText('1 matching entry, newest first.')

    await user.click(inMain().getByRole('button', { name: 'Export CSV' }))

    const lines = await linesOf(saved[0].blob)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('Reopened')
    expect(lines.join('\n')).not.toContain('Processed')
    expect(inMain().getByText(`Exported 1 entry to ${today}.`)).toBeInTheDocument()
  })

  it('forgets the export confirmation when the list changes', async () => {
    const user = userEvent.setup()
    captureDownloads()
    stubSearchableApi()
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('2 entries, newest first.')
    await user.click(inMain().getByRole('button', { name: 'Export CSV' }))
    expect(inMain().getByText(/^Exported 2 entries/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Action type'), 'Reopened')

    await inMain().findByText('1 matching entry, newest first.')
    expect(inMain().queryByText(/^Exported/)).not.toBeInTheDocument()
  })

  it.each([
    ['when there is nothing to export', () => response({ entries: [], total: 0 }), /No schedule activity has been recorded yet/],
    ['when the history failed to load', () => response('Something went wrong on our side. Please try again.', 500), 'Something went wrong on our side. Please try again.'],
  ])('has no Export button %s', async (_when, history, message) => {
    const user = userEvent.setup()
    stubApi(history)
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)

    await inMain().findByText(message)
    expect(inMain().queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument()
  })

  it("exports one student's displayed history, named after the student", async () => {
    const user = userEvent.setup()
    const saved = captureDownloads()
    stubApi(() => response({ student: reopened.student, entries: [reopened, processed], total: 2 }))
    seedSession({ user: admin })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Students' }))
    await user.click(await screen.findByRole('button', { name: 'Open Ahmed Hassan' }))
    const section = within(await screen.findByRole('region', { name: 'Schedule activity' }))
    await section.findByText('2 entries, newest first.')

    await user.click(section.getByRole('button', { name: 'Export CSV' }))

    expect(saved[0].fileName).toBe(activityFileName({ studentId: '58-1001' }))
    expect(saved[0].fileName).toMatch(/^schedule-activity-58-1001-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(await linesOf(saved[0].blob)).toHaveLength(3)
  })

  it('starts the file with a byte-order mark so spreadsheet programs read it as UTF-8', async () => {
    const user = userEvent.setup()
    const saved = captureDownloads()
    stubSearchableApi()
    seedSession({ user: coordinator })
    render(<App />)
    await openHistory(user)
    await inMain().findByText('2 entries, newest first.')

    await user.click(inMain().getByRole('button', { name: 'Export CSV' }))

    const bytes = new Uint8Array(await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsArrayBuffer(saved[0].blob)
    }))
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  })
})

describe('Req 126: the exported file', () => {
  const entry = (overrides = {}) => ({ ...reopened, ...overrides })
  const rows = (entries) => activityCsv(entries).trimEnd().split('\r\n')

  it('has only the header row for an empty list, and ends every line with CRLF', () => {
    expect(activityCsv([])).toBe(
      'Date and time,Student ID,Student name,Action,Schedule version,Staff member,Staff GUC email,Staff role,Reopening reason\r\n',
    )
    expect(activityCsv([processed]).endsWith('\r\n')).toBe(true)
  })

  it('writes the date and time in the viewer\'s own time zone as YYYY-MM-DD HH:MM', () => {
    const when = new Date(2026, 10, 2, 9, 5)

    expect(rows([entry({ createdAt: when.toISOString() })])[1].startsWith('2026-11-02 09:05,')).toBe(true)
  })

  it('quotes a reason that holds a comma, a quote or a line break', () => {
    const csv = activityCsv([entry({ reason: 'Clash, see "lab 2"\nthen retry' })])

    expect(csv).toContain(',"Clash, see ""lab 2""\nthen retry"\r\n')
  })

  it.each(['=1+1', '+SUM(A1)', '-2', '@cmd', '\tx'])('stops the reason %p from running as a spreadsheet formula', (reason) => {
    const csv = activityCsv([entry({ reason })])

    expect(csv).toContain(`,'${reason}`)
    expect(csv).not.toContain(`,${reason}\r\n`)
  })

  it('leaves the reason empty for a processing entry and keeps a student ID with a dash as it is', () => {
    const line = rows([processed])[1]

    expect(line.endsWith(',Advisor,')).toBe(true)
    expect(line).toContain(',58-1001,')
  })

  it('names the file after today, and after the student for one student\'s history', () => {
    const date = new Date(2026, 10, 13, 23, 59)

    expect(activityFileName({ date })).toBe('schedule-activity-2026-11-13.csv')
    expect(activityFileName({ studentId: '58-1001', date })).toBe('schedule-activity-58-1001-2026-11-13.csv')
    expect(activityFileName({ studentId: '58/10:01 ..', date })).toBe('schedule-activity-581001-2026-11-13.csv')
  })
})
