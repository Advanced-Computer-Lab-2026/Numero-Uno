import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const admin = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const student = {
  id: 's2', fullName: 'Rana Wael', email: 'rana@student.guc.edu.eg', studentId: '58-2001', role: 'normal_student',
  major: 'DMET', currentSemester: 5, advisor: null, scheduleStatus: 'Schedule Assigned', isActive: true,
  updatedAt: '2026-10-07T10:00:00.000Z',
}
const filters = { studentTypes: [], advisors: [], majors: [], academicStandings: [], scheduleStatuses: [], blockingSteps: [] }
const week = {
  student: { id: 's2', fullName: 'Rana Wael', studentId: '58-2001' },
  status: 'Processed',
  term: 'Winter 2026',
  group: { major: 'DMET', semester: 5, studyGroup: 'G1' },
  schedule: {
    slots: [
      { day: 'Sunday', startTime: '08:30', endTime: '10:00', courseCode: 'DMET 502', courseName: 'Computer Graphics', type: 'lecture', groupNumber: 1, room: 'H14' },
    ],
  },
  canPrint: true,
}

const stubApi = (weekly) => {
  const fetchMock = vi.fn(async (url) => {
    if (url.endsWith('/users/students/filters')) return response({ filters })
    if (/\/users\/students(\?|$)/.test(url)) return response({ students: [student] })
    if (/\/users\/students\/s2$/.test(url)) return response({ student })
    if (url.endsWith('/schedule-templates/weekly/s2')) return weekly()
    return response('Route not found.', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const openStudent = async (user) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Students' }))
  await user.click(await screen.findByRole('button', { name: 'Open Rana Wael' }))
}

describe("Req 31: staff view a student's weekly schedule", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("shows the selected student's weekly calendar with days off", async () => {
    const user = userEvent.setup()
    const fetchMock = stubApi(() => response(week))
    seedSession({ user: coordinator })

    await openStudent(user)

    expect(await screen.findByText('DMET 502 Computer Graphics')).toBeInTheDocument()
    expect(screen.getByText('Winter 2026 · DMET · Semester 5 · Group G1 · Processed')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Sunday' })).getByText('Lecture 1 · H14')).toBeInTheDocument()
    expect(screen.getAllByText('Day off')).toHaveLength(5)
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/schedule-templates\/weekly\/s2$/), expect.anything())
  })

  it('tells an administrator when the student has no schedule yet', async () => {
    const user = userEvent.setup()
    stubApi(() => response({ ...week, group: null, term: null, status: 'No schedule yet', schedule: { slots: [] } }))
    seedSession({ user: admin })

    await openStudent(user)

    expect(await screen.findByText('This student has no schedule yet.')).toBeInTheDocument()
  })

  it('shows the server explanation when the schedule cannot be loaded', async () => {
    const user = userEvent.setup()
    stubApi(() => response('Student not found.', 404))
    seedSession({ user: coordinator })

    await openStudent(user)

    expect(await screen.findByText('Student not found.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
