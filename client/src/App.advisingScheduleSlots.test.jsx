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
  issues: ['CSEN 401 requires one tutorial slot.'],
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

const notStubbed = () => response('Route not found.', 404)

const stubApi = ({ slots = () => response(courseSlots), choose = notStubbed, remove = notStubbed } = {}) => {
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (url.endsWith('/advising-schedule-drafts/context')) {
      return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }], terms: [{ id: 't1', label: 'Winter 2026/2027' }] })
    }
    if (url.includes('/advising-drafts/students?')) return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }] })
    if (url.endsWith('/advising-schedule-drafts') && options.method === 'POST') return response({ draft })
    if (url.endsWith('/advising-schedule-drafts/d1')) return response({ draft })
    if (url.endsWith('/advising-schedule-drafts/d1/eligible-courses')) return response({ courses: [] })
    if (url.endsWith('/advising-schedule-drafts/d1/mandatory-courses')) return response({ courses: [] })
    if (url.endsWith('/scheduling-preferences/students/s1')) return response({ term: null, preferences: null })
    if (url.endsWith('/advising-schedule-drafts/d1/courses/o1/slots')) return slots()
    if (/\/advising-schedule-drafts\/d1\/courses\/o1\/slots\/\w+$/.test(url) && options.method === 'PUT') return choose(url, JSON.parse(options.body))
    if (/\/advising-schedule-drafts\/d1\/courses\/o1\/slots\/\w+$/.test(url) && options.method === 'DELETE') return remove(url)
    return response('Route not found.', 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const openDraft = async (user) => {
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Advising schedules' }))
  await user.type(await screen.findByLabelText('Search advising students'), 'Ahmed Hassan')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await user.click(await screen.findByRole('button', { name: /Select Ahmed Hassan/ }))
  await user.selectOptions(screen.getByLabelText('Academic term'), 't1')
  await user.click(screen.getByRole('button', { name: 'Create or Open draft' }))
  return screen.findByRole('row', { name: /CSEN 401/ })
}

describe("Req 75: view a draft course's lecture, tutorial and lab groups", { timeout: 15000 }, () => {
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
    stubApi({ slots: () => response('This course is not in the draft.', 404) })
    seedSession({ user: coordinator })

    const row = await openDraft(user)
    await user.click(within(row).getByRole('button', { name: 'Choose slots for CSEN 401' }))

    expect(await screen.findByText('This course is not in the draft.')).toBeInTheDocument()
  })
})

const tutorial1 = courseSlots.types[1].slots[0]
const draftWithTutorial = {
  ...draft,
  issues: [],
  entries: [{ ...draft.entries[0], slots: { lecture: lecture1, tutorial: { ...tutorial1, assignedStudentCount: 4, remainingCapacity: 21 }, lab: null } }],
}
// After tutorial group 1 is chosen: it is the chosen one, and group 2 is free (no clash) to change to.
const slotsWithTutorial = {
  ...courseSlots,
  types: [
    courseSlots.types[0],
    {
      type: 'tutorial',
      assignedSlotId: 't1',
      slots: [
        { ...tutorial1, assignedStudentCount: 4, remainingCapacity: 21, assigned: true },
        { ...courseSlots.types[1].slots[1], clash: null },
      ],
    },
  ],
}

describe("Req 76 & 77: choose and change a draft course's groups", { timeout: 15000 }, () => {
  afterEach(() => vi.unstubAllGlobals())

  it('chooses a free group, updates the courses table, and then offers to change it', async () => {
    const user = userEvent.setup()
    let current = courseSlots
    const choose = vi.fn(() => {
      current = slotsWithTutorial
      return response({ draft: draftWithTutorial })
    })
    stubApi({ slots: () => response(current), choose })
    seedSession({ user: coordinator })

    const row = await openDraft(user)
    await user.click(within(row).getByRole('button', { name: 'Choose slots for CSEN 401' }))
    const panel = await screen.findByRole('region', { name: 'Slots for CSEN 401 Computer Programming Lab' })

    // The chosen, full and clashing groups can't be chosen.
    expect(within(panel).queryByRole('button', { name: /^(Choose|Change to) Lecture 1$/ })).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: /^(Choose|Change to) Lecture 2$/ })).not.toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: /^(Choose|Change to) Tutorial 2$/ })).not.toBeInTheDocument()

    await user.click(within(panel).getByRole('button', { name: 'Choose Tutorial 1' }))

    expect(await within(panel).findByText('CSEN 401 tutorial group 1 chosen.')).toBeInTheDocument()
    expect(choose).toHaveBeenCalledWith(expect.stringMatching(/\/advising-schedule-drafts\/d1\/courses\/o1\/slots\/tutorial$/), { slotId: 't1' })
    expect(within(screen.getByRole('row', { name: /^CSEN 401/ })).getByText('Tutorial 1 · Mon 10:15-11:45 · C7.01')).toBeInTheDocument()
    expect(await within(panel).findByRole('button', { name: 'Change to Tutorial 2' })).toBeInTheDocument()
    // Req 79 & 80: the validation list and Mark ready follow the change, without reloading the page.
    expect(within(screen.getByRole('region', { name: 'Validation issues' })).getByText('No validation issues. The schedule can be marked ready for student review.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark ready for student review' })).toBeEnabled()
  })

  it("shows the server's refusal, for example when someone else took the last seat", async () => {
    const user = userEvent.setup()
    stubApi({ choose: () => response('CSEN 401 tutorial group 1 has 0 seats left, but 1 is needed.', 409) })
    seedSession({ user: coordinator })

    const row = await openDraft(user)
    await user.click(within(row).getByRole('button', { name: 'Choose slots for CSEN 401' }))
    const panel = await screen.findByRole('region', { name: 'Slots for CSEN 401 Computer Programming Lab' })
    await user.click(within(panel).getByRole('button', { name: 'Choose Tutorial 1' }))

    expect(await within(panel).findByText('CSEN 401 tutorial group 1 has 0 seats left, but 1 is needed.')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /^CSEN 401/ })).getByText('Tutorial: not chosen')).toBeInTheDocument()
  })
})

describe("Req 78: remove a draft course's chosen group", { timeout: 15000 }, () => {
  afterEach(() => vi.unstubAllGlobals())

  it('removes the chosen group, so the courses table shows it as not chosen', async () => {
    const user = userEvent.setup()
    const remove = vi.fn(() => response({ draft: { ...draft, entries: [{ ...draft.entries[0], slots: { lecture: null, tutorial: null, lab: null } }] } }))
    stubApi({ remove })
    seedSession({ user: coordinator })

    const row = await openDraft(user)
    await user.click(within(row).getByRole('button', { name: 'Choose slots for CSEN 401' }))
    const panel = await screen.findByRole('region', { name: 'Slots for CSEN 401 Computer Programming Lab' })
    await user.click(within(panel).getByRole('button', { name: 'Remove Lecture 1' }))

    expect(await within(panel).findByText('CSEN 401 lecture group 1 removed.')).toBeInTheDocument()
    expect(remove).toHaveBeenCalledWith(expect.stringMatching(/\/advising-schedule-drafts\/d1\/courses\/o1\/slots\/lecture$/))
    expect(within(screen.getByRole('row', { name: /^CSEN 401/ })).getByText('Lecture: not chosen')).toBeInTheDocument()
  })
})
