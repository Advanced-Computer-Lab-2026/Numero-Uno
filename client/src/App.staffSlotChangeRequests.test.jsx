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

  it('Req 46-48: opens a request from filtered results, compares alternatives/seats/clashes, approves with replacement slot, and returns to preserved filters', async () => {
    const user = userEvent.setup()
    const detailData = {
      request: requests[0],
      currentSlot: { ...requests[0].currentSlot, maxCapacity: 30, assignedStudentCount: 5, remainingCapacity: 25 },
      alternatives: [
        { id: 'alt-ok', type: 'tutorial', groupNumber: 2, day: 'Wednesday', startTime: '13:45', endTime: '15:15', room: 'C7.202', maxCapacity: 30, assignedStudentCount: 29, remainingCapacity: 1, full: false, clashes: [], clash: null, selectable: true },
        { id: 'alt-clash', type: 'tutorial', groupNumber: 3, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C7.203', maxCapacity: 30, assignedStudentCount: 10, remainingCapacity: 20, full: false, clashes: ['MATH 402 tutorial group 2 (Tuesday 12:00-13:30)'], clash: 'MATH 402 tutorial group 2 (Tuesday 12:00-13:30)', selectable: false },
        { id: 'alt-full', type: 'tutorial', groupNumber: 4, day: 'Thursday', startTime: '10:15', endTime: '11:45', room: 'C7.204', maxCapacity: 30, assignedStudentCount: 30, remainingCapacity: 0, full: true, clashes: [], clash: null, selectable: false },
      ],
      scheduleSlots: [{ course: { id: 'c2', code: 'MATH 402', name: 'Elective Math' }, slot: { id: 'sl-m', type: 'tutorial', groupNumber: 2, day: 'Tuesday', startTime: '12:00', endTime: '13:30', room: 'C2.204' } }],
      draftStatus: 'Ready for Student Review',
      advisingDeadline: '2026-11-30T21:59:00.000Z',
      canDecide: true,
      cannotDecideReason: null,
    }
    const approvedDetail = {
      ...detailData,
      request: {
        ...requests[0],
        status: 'Approved',
        replacementSlot: detailData.alternatives[0],
        response: { note: 'Approved.', respondedAt: '2026-11-24T02:00:00.000Z', respondedBy: { fullName: 'Adam Advisor', role: 'advisor' } },
      },
      canDecide: false,
      cannotDecideReason: 'This request has already been approved.',
    }

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ requests: [requests[0]], filterOptions }))
      .mockResolvedValueOnce(response({ requests: [requests[0]], filterOptions }))
      .mockResolvedValueOnce(response(detailData))
      .mockResolvedValueOnce(response(approvedDetail))
      .mockResolvedValueOnce(response({ requests: [approvedDetail.request], filterOptions }))
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: advisorUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Slot-change requests' }))
    await screen.findByText('1 slot-change request(s)')

    // Filter first, then open from displayed results (Req 46)
    await user.selectOptions(screen.getByLabelText('Request status'), 'Pending')
    await screen.findByText('1 slot-change request(s)')

    await user.click(screen.getByRole('button', { name: /Open request for Req43 Nadia StudentOne/ }))

    // Req 47: alternatives, remaining seats, clash & full indicators shown
    expect(await screen.findByText(/1 remaining \(29\/30 assigned\)/)).toBeInTheDocument()
    expect(screen.getByText(/Clashes with MATH 402/)).toBeInTheDocument()
    expect(screen.getByText('Full')).toBeInTheDocument()

    // Clashing and full alternatives are disabled; Approve is disabled until an available slot is chosen
    expect(screen.getByRole('radio', { name: /Select group 3/ })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /Select group 4/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Approve request' })).toBeDisabled()

    // Req 48: select available slot, enter optional note, approve
    await user.click(screen.getByRole('radio', { name: /Select group 2/ }))
    await user.type(screen.getByLabelText('Response note (optional)'), 'Approved.')
    await user.click(screen.getByRole('button', { name: 'Approve request' }))

    expect(await screen.findByText(/Slot-change request approved/)).toBeInTheDocument()
    const decisionCall = fetchMock.mock.calls.find(([url, opts]) => /\/slot-change-requests\/r1\/decision$/.test(url) && opts?.method === 'PATCH')
    expect(decisionCall).toBeDefined()
    expect(JSON.parse(decisionCall[1].body)).toEqual({ decision: 'approve', replacementSlotId: 'alt-ok', note: 'Approved.' })

    // Back to results keeps the Pending filter active
    await user.click(screen.getByRole('button', { name: 'Back to results' }))
    expect(await screen.findByLabelText('Request status')).toHaveValue('Pending')
  })
})
