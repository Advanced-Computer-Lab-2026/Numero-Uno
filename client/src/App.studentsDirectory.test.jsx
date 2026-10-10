import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession, studentUser } from './test/helpers'

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const admin = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const advisor = { id: 'v1', fullName: 'Dr. Nadia Farouk', email: 'nadia@guc.edu.eg' }
const students = [
  {
    id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001', role: 'advising_student',
    major: 'CS', currentSemester: 3, academicStanding: 'Probation', advisor, scheduleStatus: 'Draft',
    blockingStep: 'Advisor review', isActive: true, updatedAt: '2026-10-08T10:00:00.000Z',
  },
  {
    id: 's2', fullName: 'Rana Wael', email: 'rana@student.guc.edu.eg', studentId: '58-2001', role: 'normal_student',
    major: 'DMET', currentSemester: 5, academicStanding: 'Good Academic Standing', advisor: null,
    scheduleStatus: 'Schedule Assigned', blockingStep: null, isActive: true, updatedAt: '2026-10-07T10:00:00.000Z',
  },
]
const filters = {
  studentTypes: ['normal_student', 'advising_student'],
  advisors: [advisor],
  majors: ['CS', 'DMET'],
  academicStandings: ['Good Academic Standing', 'Probation'],
  scheduleStatuses: ['Draft', 'Schedule Assigned'],
  blockingSteps: ['Advisor review'],
}

// Answers by URL; records every directory query so the test can check what was sent.
const stubApi = ({ list = () => response({ students }), details } = {}) => {
  const fetchMock = vi.fn(async (url) => {
    if (url.endsWith('/users/students/filters')) return response({ filters })
    if (/\/users\/students(\?|$)/.test(url)) return list(new URL(url).searchParams)
    const match = url.match(/\/users\/students\/([^/?]+)$/)
    if (match) return details(match[1])
    return response('Route not found.', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const openDirectory = async (user) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Students' }))
  return screen.findByRole('heading', { name: 'Students', level: 1 })
}

describe('Req 6-9: student directory', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists every student with type, advisor, workflow status and blocking step', async () => {
    const user = userEvent.setup()
    stubApi()
    seedSession({ user: coordinator })

    await openDirectory(user)

    expect(await screen.findByText('2 students')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Ahmed Hassan .* 58-1001 Advising Student CS 3 Dr. Nadia Farouk Draft Advisor review/ })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Rana Wael .* 58-2001 Normal Student DMET 5 Unassigned Schedule Assigned/ })).toBeInTheDocument()
  })

  it('searches, combines filters and clears them', async () => {
    const user = userEvent.setup()
    const queries = []
    stubApi({
      list: (params) => {
        queries.push(Object.fromEntries(params))
        return response({ students: params.size ? [students[0]] : students })
      },
    })
    seedSession({ user: admin })

    await openDirectory(user)
    await screen.findByText('2 students')

    await user.type(screen.getByLabelText('Search'), '58-1001')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    expect(await screen.findByText('1 student')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Student type'), 'advising_student')
    await user.selectOptions(screen.getByLabelText('Account status'), 'true')
    await screen.findByText('1 student')
    expect(queries.at(-1)).toEqual({ search: '58-1001', role: 'advising_student', isActive: 'true' })

    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }))
    expect(await screen.findByText('2 students')).toBeInTheDocument()
    expect(queries.at(-1)).toEqual({})
  })

  it('shows the server explanation when a filter is refused', async () => {
    const user = userEvent.setup()
    stubApi({ list: (params) => (params.size ? response('Invalid advisor id.', 400) : response({ students })) })
    seedSession({ user: coordinator })

    await openDirectory(user)
    await screen.findByText('2 students')
    await user.selectOptions(screen.getByLabelText('Advisor'), 'v1')

    expect(await screen.findByText('Invalid advisor id.')).toBeInTheDocument()
  })

  it("opens a student's details and goes back to the list with focus on that student", async () => {
    const user = userEvent.setup()
    stubApi({
      details: (id) =>
        response({ student: { ...students[0], id, gpa: 3.8, faculty: 'MET', studyGroup: 'G2', enrollmentStatus: 'Enrolled', advisingReason: 'Probation', pendingRequestType: null } }),
    })
    seedSession({ user: coordinator })

    await openDirectory(user)
    await user.click(await screen.findByRole('button', { name: 'Open Ahmed Hassan' }))

    const heading = await screen.findByRole('heading', { name: 'Ahmed Hassan', level: 1 })
    expect(heading).toHaveFocus()
    expect(screen.getByText('Dr. Nadia Farouk (nadia@guc.edu.eg)')).toBeInTheDocument()
    expect(screen.getByText('3.8')).toBeInTheDocument()
    expect(screen.getByText('Advising Student')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '← Back to students' }))
    expect(await screen.findByRole('button', { name: 'Open Ahmed Hassan' })).toHaveFocus()
  })

  it('shows a 404 from the details request', async () => {
    const user = userEvent.setup()
    stubApi({ details: () => response('Student not found.', 404) })
    seedSession({ user: coordinator })

    await openDirectory(user)
    await user.click(await screen.findByRole('button', { name: 'Open Rana Wael' }))

    expect(await screen.findByText('Student not found.')).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Rana Wael' })).toBeInTheDocument()
  })

  it('does not show the Students link to other roles', () => {
    seedSession({ user: studentUser })
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Students' })).not.toBeInTheDocument()
  })
})
