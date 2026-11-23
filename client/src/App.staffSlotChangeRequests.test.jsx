import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession } from './test/helpers'

const coordinatorUser = { id: 'c1', fullName: 'Dr. Tarek Zaki', email: 'tarek.zaki@guc.edu.eg', role: 'coordinator' }
const adminUser = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const filterOptions = {
  statuses: ['Pending', 'Approved', 'Rejected', 'Withdrawn'],
  advisors: [
    { id: 'u2', fullName: 'Adam Advisor', email: 'adam@guc.edu.eg' },
    { id: 'u9', fullName: 'Dr. Karim Mansour', email: 'karim@guc.edu.eg' },
  ],
  courses: [
    { id: 'c1', code: 'CSEN 401', name: 'Data Structures' },
    { id: 'c2', code: 'MATH 402', name: 'Elective Math' },
  ],
}

const requests = [
  {
    id: 'r1',
    status: 'Pending',
    term: 'Winter 2026/2027',
    student: { id: 's1', studentId: '61-4301', fullName: 'Req43 Nadia StudentOne', email: 's1@student.guc.edu.eg' },
    advisor: { id: 'u2', fullName: 'Adam Advisor', email: 'adam@guc.edu.eg' },
    course: { id: 'c1', code: 'CSEN 401', name: 'Data Structures' },
    componentType: 'tutorial',
    currentSlot: { id: 'sl1', type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01' },
    note: 'Prefer afternoon tutorial.',
    response: null,
    replacementSlot: null,
    createdAt: '2026-11-22T10:00:00.000Z',
    withdrawnAt: null,
  },
  {
    id: 'r2',
    status: 'Rejected',
    term: 'Winter 2026/2027',
    student: { id: 's3', studentId: '61-4303', fullName: 'Req43 Karim Student', email: 's3@student.guc.edu.eg' },
    advisor: { id: 'u9', fullName: 'Dr. Karim Mansour', email: 'karim@guc.edu.eg' },
    course: { id: 'c2', code: 'MATH 402', name: 'Elective Math' },
    componentType: 'tutorial',
    currentSlot: { id: 'sl2', type: 'tutorial', groupNumber: 1, day: 'Saturday', startTime: '08:50', endTime: '10:20', room: 'C2.203' },
    note: 'Morning clash.',
    response: { note: 'Full.', respondedAt: '2026-11-21T10:00:00.000Z', respondedBy: { fullName: 'Dr. Tarek Zaki', role: 'coordinator' } },
    replacementSlot: null,
    createdAt: '2026-11-20T10:00:00.000Z',
    withdrawnAt: null,
  },
]

describe('Req 43-45: staff slot-change requests list, search and filters', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists assigned requests for an Advisor and all requests for a Coordinator', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue(response({ requests: [requests[0]], filterOptions }))
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: advisorUser })

    const { unmount } = render(<App />)
    await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))

    expect(await screen.findByText('1 slot-change request(s)')).toBeInTheDocument()
    expect(screen.getByText('Req43 Nadia StudentOne')).toBeInTheDocument()
    expect(screen.getByText(/Slot-change requests from your assigned advising students/)).toBeInTheDocument()
    unmount()

    fetchMock.mockResolvedValue(response({ requests, filterOptions }))
    seedSession({ user: coordinatorUser })
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))

    expect(await screen.findByText('2 slot-change request(s)')).toBeInTheDocument()
    expect(screen.getByText('Req43 Karim Student')).toBeInTheDocument()
    expect(screen.getByText(/All advising-student slot-change requests across Advisors/)).toBeInTheDocument()
  })

  it('searches by student ID/name/course code and filters by status, Advisor, course and date range, then clears', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue(response({ requests, filterOptions }))
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: coordinatorUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))
    await screen.findByText('2 slot-change request(s)')

    await user.type(screen.getByLabelText('Search'), 'CSEN 401')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(fetchMock.mock.calls.at(-1)[0]).toContain('search=CSEN+401')

    await user.selectOptions(screen.getByLabelText('Request status'), 'Pending')
    expect(fetchMock.mock.calls.at(-1)[0]).toContain('status=Pending')

    await user.selectOptions(screen.getByLabelText('Advisor'), 'u9')
    expect(fetchMock.mock.calls.at(-1)[0]).toContain('advisor=u9')

    await user.selectOptions(screen.getByLabelText('Course'), 'c1')
    expect(fetchMock.mock.calls.at(-1)[0]).toContain('course=c1')

    await user.type(screen.getByLabelText('Submitted from'), '2026-11-19')
    await user.type(screen.getByLabelText('Submitted to'), '2026-11-23')
    const lastUrl = fetchMock.mock.calls.at(-1)[0]
    expect(lastUrl).toContain('submittedFrom=2026-11-19')
    expect(lastUrl).toContain('submittedTo=2026-11-23')

    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }))
    expect(fetchMock.mock.calls.at(-1)[0]).toMatch(/\/slot-change-requests$/)
  })

  it('blocks an invalid date range before sending and hides the page from Administrators', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue(response({ requests, filterOptions }))
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: coordinatorUser })

    const { unmount } = render(<App />)
    await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))
    await screen.findByText('2 slot-change request(s)')
    const callsBefore = fetchMock.mock.calls.length

    await user.type(screen.getByLabelText('Submitted from'), '2026-11-25')
    await user.type(screen.getByLabelText('Submitted to'), '2026-11-20')
    expect(await screen.findByRole('alert')).toHaveTextContent(/Submitted from must be on or before submitted to/)
    expect(fetchMock.mock.calls.length).toBe(callsBefore + 1) // only the valid Submitted from triggered a fetch
    unmount()

    seedSession({ user: adminUser })
    render(<App />)
    expect(within(screen.getByRole('navigation')).queryByRole('button', { name: 'Slot-change requests' })).not.toBeInTheDocument()
  })
})
