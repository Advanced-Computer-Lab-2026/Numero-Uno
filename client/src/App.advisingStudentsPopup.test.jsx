import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession } from './test/helpers'

const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })

const students = Array.from({ length: 23 }, (_, i) => ({
  id: `s${i + 1}`,
  studentId: `64-${String(10000 + i)}`,
  fullName: `Student ${i + 1}`,
  email: `student${i + 1}@student.guc.edu.eg`,
  advisor: { id: 'u2', fullName: 'Adam Advisor' },
  scheduleStatus: 'Draft',
  blockingStep: 'Advisor review',
  updatedAt: '2026-10-01T10:00:00Z',
}))

const pendingRequest = {
  id: 'x1', status: 'pending', reason: 'Not offered before graduation.', createdAt: '2026-11-27T19:27:00Z',
  course: { id: 'c1', code: 'CSEN 1001', name: 'Computer and Network Security' },
  requestedBy: { fullName: 'Adam Advisor' }, response: null,
}

function mockApi() {
  let requested = false
  return vi.fn(async (url, options = {}) => {
    if (url.includes('/exit-exam-requests/students/s2') && options.method === 'POST') {
      requested = true
      return response({ success: true, data: { request: pendingRequest } }, 201)
    }
    if (url.includes('/exit-exam-requests/students/s2') && requested) {
      return response({ success: true, data: { requests: [pendingRequest], eligibility: {
        eligible: false, failedCourseCount: 1, message: "An exit-exam request for CSEN 1001 is already waiting for the Coordinator's decision.",
        course: { id: 'c1', code: 'CSEN 1001', name: 'Computer and Network Security', creditHours: 4 },
      } } })
    }
    if (url.includes('/exit-exam-requests/students/s2')) {
      return response({ success: true, data: { requests: [], eligibility: {
        eligible: true, failedCourseCount: 1, message: null,
        course: { id: 'c1', code: 'CSEN 1001', name: 'Computer and Network Security', creditHours: 4 },
      } } })
    }
    if (url.includes('/exit-exam-requests/students/')) {
      return response({ success: true, data: { requests: [], eligibility: { eligible: false, message: 'No exit exam needed.' } } })
    }
    const detail = url.match(/\/advising-students\/(s\d+)$/)
    if (detail) {
      const student = students.find((s) => s.id === detail[1])
      return response({ success: true, data: { student: { ...student, major: 'CS', gpa: 2.4 } } })
    }
    if (url.includes('/advising-students')) return response({ success: true, data: { students, filterOptions: {} } })
    return response({ success: false, message: 'Not found' }, 404)
  })
}

describe('Advising students list size and details popup', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows 10 students at first and 10 more each time "Show more students" is pressed', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockApi())
    seedSession({ user: advisorUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Advising students' }))

    expect(await screen.findByText('Showing 10 of 23 advising students')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Open Student/ })).toHaveLength(10)

    await user.click(screen.getByRole('button', { name: 'Show more students (13 more)' }))
    expect(screen.getByText('Showing 20 of 23 advising students')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Open Student/ })).toHaveLength(20)

    await user.click(screen.getByRole('button', { name: 'Show more students (3 more)' }))
    expect(screen.getByText('23 advising student(s)')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Open Student/ })).toHaveLength(23)
    expect(screen.queryByRole('button', { name: /Show more students/ })).not.toBeInTheDocument()
  })

  it("opens a student's details in a popup card and closes it with the Close button", async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockApi())
    seedSession({ user: advisorUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Advising students' }))
    await user.click(await screen.findByRole('button', { name: 'Open Student 1' }))

    const dialog = await screen.findByRole('dialog', { name: 'Student 1' })
    expect(await within(dialog).findByText('64-10000 · student1@student.guc.edu.eg', { selector: 'span' })).toBeInTheDocument()
    expect(within(dialog).getByText('CS', { selector: '.modal-card-tag' })).toBeInTheDocument()
    expect(within(dialog).getByText('2.4', { selector: 'dd' })).toBeInTheDocument()
    expect(within(dialog).getByText('Draft', { selector: '.badge' })).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: 'Advising' })).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: 'Eligibility' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Close details' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open Student 1' })).toBeInTheDocument()
  })

  it('Req 108: shows the only remaining failed course and refuses an empty reason', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi()
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: advisorUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Advising students' }))
    await user.click(await screen.findByRole('button', { name: 'Open Student 2' }))
    const dialog = await screen.findByRole('dialog', { name: 'Student 2' })
    const exitExam = await within(dialog).findByRole('region', { name: 'Exit exam' })

    expect(await within(exitExam).findByText('CSEN 1001')).toBeInTheDocument()
    expect(within(exitExam).getByText('Computer and Network Security')).toBeInTheDocument()
    expect(within(exitExam).getByText('4 credit hours')).toBeInTheDocument()
    expect(within(exitExam).getByText('Eligible')).toBeInTheDocument()
    expect(within(exitExam).getByText('0 / 1000')).toBeInTheDocument()

    const calls = fetchMock.mock.calls.length
    await user.click(within(exitExam).getByRole('button', { name: 'Request exit exam' }))
    expect(within(exitExam).getByText(/Explain why the course cannot be placed/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.length).toBe(calls)

    await user.type(within(exitExam).getByLabelText('Reason'), 'Not offered')
    expect(within(exitExam).getByText('11 / 1000')).toBeInTheDocument()

    // After requesting: one green confirmation and the request's card, no repeated "already waiting" note.
    await user.click(within(exitExam).getByRole('button', { name: 'Request exit exam' }))
    expect(await within(exitExam).findByText(/Exit exam requested for CSEN 1001/)).toBeInTheDocument()
    expect(await within(exitExam).findByText('Pending')).toBeInTheDocument()
    expect(within(exitExam).getByText("Awaiting the Coordinator's decision")).toBeInTheDocument()
    expect(within(exitExam).queryByText(/already waiting/)).not.toBeInTheDocument()
    expect(within(exitExam).queryByRole('button', { name: 'Request exit exam' })).not.toBeInTheDocument()
  })
})
