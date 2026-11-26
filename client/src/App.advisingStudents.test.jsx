import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })

const students = [
  { id: 's1', studentId: '64-12345', fullName: 'Mariam Mine', email: 'mariam@student.guc.edu.eg', advisor: { id: 'u2', fullName: 'Adam Advisor' }, scheduleStatus: 'Draft', blockingStep: 'Advisor review', updatedAt: '2026-10-01T10:00:00Z' },
  { id: 's2', studentId: '64-54321', fullName: 'Omar Theirs', email: 'omar@student.guc.edu.eg', advisor: { id: 'u9', fullName: 'Dr. Other' }, scheduleStatus: 'Processed', blockingStep: null, updatedAt: '2026-10-02T10:00:00Z' },
]
const filterOptions = {
  advisors: [{ id: 'u2', fullName: 'Adam Advisor' }, { id: 'u9', fullName: 'Dr. Other' }],
  majors: ['CS', 'DMET'],
  advisingReasons: ['Failed course'],
  scheduleStatuses: ['Draft', 'Processed'],
  pendingRequestTypes: ['Slot change'],
}

describe('advisor advising-student directory', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists all students, filters by advisor and opens details', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn()
    fetchMock.mockResolvedValueOnce(response({ success: true, data: { students, filterOptions } }))
    fetchMock.mockResolvedValueOnce(response({ success: true, data: { students: [students[0]], filterOptions } }))
    fetchMock.mockResolvedValueOnce(response({ success: true, data: { student: {
      ...students[0],
      gpa: 2.5,
      major: 'CS',
      advisingReason: 'Failed course',
      creditHourAllowance: { hours: 34, standardHours: 34, probation: false, reductionPercent: 0 },
      bachelorProjectEligibility: { eligible: true, status: 'Eligible', reason: 'All courses are complete.' },
      scheduleStatus: 'Ready for Student Review',
    } } }))
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: advisorUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Advising students' }))

    expect(await screen.findByRole('row', { name: /Omar Theirs.*Dr\. Other.*Processed/ })).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Advisor'), 'u2')
    expect(await screen.findByText('1 advising student(s)')).toBeInTheDocument()
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/advising-students\?advisor=u2$/)

    await user.click(screen.getByRole('button', { name: 'Open Mariam Mine' }))
    expect(await screen.findByText('Failed course', { selector: 'dd' })).toBeInTheDocument()
    expect(await screen.findByText('34 hours', { selector: 'dd' })).toBeInTheDocument()
    expect(await screen.findByText('Eligible — All courses are complete.', { selector: 'dd' })).toBeInTheDocument()
    expect(await screen.findByText('Ready for Student Review', { selector: 'dd' })).toBeInTheDocument()
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/advising-students\/s1$/)
  })

  it('sends the search term when submitted', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue(response({ success: true, data: { students: [], filterOptions } }))
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: advisorUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Advising students' }))
    await user.type(await screen.findByLabelText('Search'), '64-12345')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(await screen.findByText('No advising students match your search or filters.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.at(-1)[0]).toMatch(/\?search=64-12345$/)
  })

  it.each(['coordinator', 'administrator', 'advising_student', 'normal_student'])('is hidden from %s', (role) => {
    seedSession({ user: { ...studentUser, role } })
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Advising students' })).not.toBeInTheDocument()
  })
})
