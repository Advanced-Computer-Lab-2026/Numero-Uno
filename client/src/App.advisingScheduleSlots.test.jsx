import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const lecture1 = { id: 'l1', type: 'lecture', groupNumber: 1, day: 'Saturday', startTime: '08:30', endTime: '10:00', room: 'H13', maxCapacity: 30, assignedStudentCount: 1, remainingCapacity: 29 }

const draft = {
  id: 'd1',
  status: 'draft',
  student: { id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001', major: 'CS', currentSemester: 4, gpa: 2.1 },
  creditHours: { selected: 4, allowed: 34, extra: 0, remaining: 30 },
  term: { id: 't1', label: 'Winter 2026/2027', season: 'Winter', academicYear: '2026/2027' },
  preferences: null,
  entries: [
    {
      offering: { id: 'o1', course: { id: 'c401', code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4, prerequisites: [] }, remainingSlots: 80, slotTypes: ['lecture', 'tutorial'] },
      mandatory: false,
      slots: { lecture: lecture1, tutorial: null, lab: null },
    },
  ],
  updatedAt: '2026-11-15T10:00:00.000Z',
}

const courseSlots = {
  draftId: 'd1',
  status: 'draft',
  course: { code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4 },
  offering: { id: 'o1', published: true },
  types: [
    {
      type: 'lecture',
      assignedSlotId: 'l1',
      slots: [
        { ...lecture1, assigned: true, full: false, clash: null },
        { id: 'l2', type: 'lecture', groupNumber: 2, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H14', maxCapacity: 1, assignedStudentCount: 1, remainingCapacity: 0, assigned: false, full: true, clash: null },
      ],
    },
    {
      type: 'tutorial',
      assignedSlotId: null,
      slots: [
        { id: 't1', type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01', maxCapacity: 25, assignedStudentCount: 3, remainingCapacity: 22, assigned: false, full: false, clash: null },
        { id: 't2', type: 'tutorial', groupNumber: 2, day: 'Saturday', startTime: '08:30', endTime: '10:00', room: 'C7.02', maxCapacity: 25, assignedStudentCount: 0, remainingCapacity: 25, assigned: false, full: false, clash: 'CSEN 403 lecture group 1 (Saturday 08:30-10:00)' },
      ],
    },
  ],
}

const stubApi = (slots = () => response(courseSlots)) => {
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (url.endsWith('/advising-schedule-drafts/context')) {
      return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }], terms: [{ id: 't1', label: 'Winter 2026/2027' }] })
    }
    if (url.endsWith('/advising-schedule-drafts') && options.method === 'POST') return response({ draft })
    if (url.endsWith('/advising-schedule-drafts/d1')) return response({ draft })
    if (url.endsWith('/advising-schedule-drafts/d1/eligible-courses')) return response({ courses: [] })
    if (url.endsWith('/scheduling-preferences/students/s1')) return response({ term: null, preferences: null })
    if (url.endsWith('/advising-schedule-drafts/d1/courses/o1/slots')) return slots()
    return response('Route not found.', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const openDraft = async (user) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Advising schedule draft' }))
  await user.selectOptions(await screen.findByLabelText('Advising student'), 's1')
  await user.selectOptions(screen.getByLabelText('Academic term'), 't1')
  await user.click(screen.getByRole('button', { name: 'Create or Open draft' }))
  return screen.findByRole('row', { name: /CSEN 401/ })
}

describe("Req 75: view a draft course's lecture, tutorial and lab groups", () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the chosen slots in the courses table and opens the groups with their seats', async () => {
    const user = userEvent.setup()
    const fetchMock = stubApi()
    seedSession({ user: coordinator })

    const row = await openDraft(user)
    expect(within(row).getByText('Lecture 1 · Sat 08:30-10:00 · H13')).toBeInTheDocument()
    expect(within(row).getByText('Tutorial: not chosen')).toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Choose slots for CSEN 401' }))

    const panel = await screen.findByRole('region', { name: 'Slots for CSEN 401 Computer Programming Lab' })
    expect(within(panel).getByRole('row', { name: /Lecture 1 Saturday 08:30-10:00 H13 29 of 30 Chosen/ })).toBeInTheDocument()
    expect(within(panel).getByRole('row', { name: /Lecture 2 Sunday 08:30-10:00 H14 0 of 1 Full/ })).toBeInTheDocument()
    expect(within(panel).getByRole('row', { name: /Tutorial 1 Monday 10:15-11:45 C7.01 22 of 25 Available/ })).toBeInTheDocument()
    expect(within(panel).getByText('Clashes with CSEN 403 lecture group 1 (Saturday 08:30-10:00)')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/advising-schedule-drafts\/d1\/courses\/o1\/slots$/), expect.anything())

    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('region', { name: /Slots for CSEN 401/ })).not.toBeInTheDocument()
  })

  it("shows the server's explanation when the groups can't be loaded", async () => {
    const user = userEvent.setup()
    stubApi(() => response('This course is not in the draft.', 404))
    seedSession({ user: coordinator })

    const row = await openDraft(user)
    await user.click(within(row).getByRole('button', { name: 'Choose slots for CSEN 401' }))

    expect(await screen.findByText('This course is not in the draft.')).toBeInTheDocument()
  })
})
