import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const response = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

const lecture = { id: 'l1', type: 'lecture', groupNumber: 1, day: 'Saturday', startTime: '08:30', endTime: '10:00', room: 'H13', maxCapacity: 30, assignedStudentCount: 1, remainingCapacity: 29 }
const tutorial = { id: 't1', type: 'tutorial', groupNumber: 1, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01', maxCapacity: 25, assignedStudentCount: 4, remainingCapacity: 21 }

const draft = {
  id: 'd1',
  status: 'draft',
  statusLabel: 'Draft',
  version: 0,
  readyAt: null,
  processedAt: null,
  student: { id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001', major: 'CS', currentSemester: 4, gpa: 2.1 },
  creditHours: { selected: 4, allowed: 34, extra: 0, remaining: 30 },
  term: { id: 't1', label: 'Winter 2026/2027', season: 'Winter', academicYear: '2026/2027' },
  preferences: null,
  issues: [],
  entries: [
    {
      offering: { id: 'o1', course: { id: 'c401', code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4, prerequisites: [] }, remainingSlots: 50, slotTypes: ['lecture', 'tutorial'] },
      mandatory: false,
      slots: { lecture, tutorial, lab: null },
    },
  ],
  updatedAt: '2026-11-15T10:00:00.000Z',
}
const readyDraft = { ...draft, status: 'ready_for_review', statusLabel: 'Ready for Student Review', readyAt: '2026-11-15T11:00:00.000Z' }
const processedDraft = { ...readyDraft, status: 'processed', statusLabel: 'Processed', version: 1, processedAt: '2026-11-15T12:00:00.000Z' }

// The draft page's requests. `current` is what GET returns, so the page sees each change after it reloads.
const stubDraftApi = ({ ready = () => response({ draft: readyDraft }), processSchedule = () => response({ draft: processedDraft }) } = {}) => {
  let current = draft
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (url.endsWith('/advising-schedule-drafts/context')) {
      return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }], terms: [{ id: 't1', label: 'Winter 2026/2027' }] })
    }
    if (url.includes('/advising-drafts/students?')) return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }] })
    if (url.endsWith('/advising-schedule-drafts') && options.method === 'POST') return response({ draft: current })
    if (url.endsWith('/advising-schedule-drafts/d1')) return response({ draft: current })
    if (url.endsWith('/advising-schedule-drafts/d1/eligible-courses')) return response({ courses: [] })
    if (url.endsWith('/advising-schedule-drafts/d1/mandatory-courses')) return response({ courses: [] })
    if (url.endsWith('/scheduling-preferences/students/s1')) return response({ term: null, preferences: null })
    if (url.endsWith('/advising-schedule-drafts/d1/ready') && options.method === 'POST') {
      const result = ready()
      if (result.ok) current = readyDraft
      return result
    }
    if (url.endsWith('/advising-schedule-drafts/d1/process') && options.method === 'POST') {
      const result = processSchedule()
      if (result.ok) current = processedDraft
      return result
    }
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

// These walk the whole draft page (now with the Schedule Strength Meter) through several steps; with every test
// file running at once they can pass 5 seconds, so they get more time.
describe('Req 80 & 81: mark a schedule ready for review, then process it', { timeout: 15000 }, () => {
  afterEach(() => vi.unstubAllGlobals())

  it('marks a complete draft ready, locks it, then processes it', async () => {
    const user = userEvent.setup()
    const fetchMock = stubDraftApi()
    seedSession({ user: advisorUser })

    const row = await openDraft(user)
    expect(within(row).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
    expect(screen.getByText('Draft', { selector: '.status-badge' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mark ready for student review' }))
    // It asks first, because the schedule can't be edited afterwards.
    expect(screen.getByText("Send this schedule to Ahmed Hassan for review? They'll see it, and it can't be edited here any more.")).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/\/ready$/), expect.anything())
    await user.click(screen.getByRole('button', { name: 'Mark ready' }))

    expect(await screen.findByText("Marked ready for Ahmed Hassan's review. The student can now see this schedule.")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/advising-schedule-drafts\/d1\/ready$/), expect.objectContaining({ method: 'POST' }))
    expect(screen.getByText('Ready for Student Review', { selector: '.status-badge' })).toBeInTheDocument()
    expect(screen.getByText(/The student can see this schedule and request slot changes/)).toBeInTheDocument()
    const lockedRow = screen.getByRole('row', { name: /^CSEN 401/ })
    expect(within(lockedRow).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
    expect(within(lockedRow).getByRole('button', { name: 'View slots for CSEN 401' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Eligible courses/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark ready for student review' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Process schedule' }))
    expect(screen.getByText('Process this schedule? Ahmed Hassan gets the final version. Changing it later needs a reopen with a reason.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Process now' }))

    expect(await screen.findByText('Schedule processed. Ahmed Hassan can now view and print it.')).toBeInTheDocument()
    expect(screen.getByText('Processed', { selector: '.status-badge' })).toBeInTheDocument()
    expect(screen.getByText(/^Processed \(version 1\) on /)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Process schedule' })).not.toBeInTheDocument()
  })

  it("shows the server's reasons when the schedule isn't complete yet", async () => {
    const user = userEvent.setup()
    stubDraftApi({ ready: () => response("This schedule isn't ready for review yet. Choose a lab group for CSEN 403.", 409) })
    seedSession({ user: advisorUser })

    await openDraft(user)
    await user.click(screen.getByRole('button', { name: 'Mark ready for student review' }))
    await user.click(screen.getByRole('button', { name: 'Mark ready' }))

    expect(await screen.findByText("This schedule isn't ready for review yet. Choose a lab group for CSEN 403.")).toBeInTheDocument()
    expect(screen.getByText('Draft', { selector: '.status-badge' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark ready for student review' })).toBeInTheDocument()
  })

  it('lists what is still needed and keeps the button off until it is chosen', async () => {
    const user = userEvent.setup()
    const incomplete = { ...draft, issues: ['CSEN 401 requires one tutorial slot.'], entries: [{ ...draft.entries[0], slots: { lecture, tutorial: null, lab: null } }] }
    const fetchMock = vi.fn(async (url, options = {}) => {
      if (url.endsWith('/advising-schedule-drafts/context')) {
        return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }], terms: [{ id: 't1', label: 'Winter 2026/2027' }] })
      }
      if (url.includes('/advising-drafts/students?')) return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }] })
      if (url.endsWith('/advising-schedule-drafts') && options.method === 'POST') return response({ draft: incomplete })
      if (url.endsWith('/advising-schedule-drafts/d1')) return response({ draft: incomplete })
      if (url.endsWith('/advising-schedule-drafts/d1/eligible-courses')) return response({ courses: [] })
      if (url.endsWith('/advising-schedule-drafts/d1/mandatory-courses')) return response({ courses: [] })
      if (url.endsWith('/scheduling-preferences/students/s1')) return response({ term: null, preferences: null })
      return response('Route not found.', 404)
    })
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: advisorUser })

    await openDraft(user)

    expect(screen.getByText('Not ready for student review yet: resolve the 1 validation issue listed under Validation issues.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Validation issues' })).getByText('CSEN 401 requires one tutorial slot.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark ready for student review' })).toBeDisabled()
  })

  it('sends a ready schedule back to draft after asking for a reason', async () => {
    const user = userEvent.setup()
    let current = readyDraft
    let sent = null
    const fetchMock = vi.fn(async (url, options = {}) => {
      if (url.endsWith('/advising-schedule-drafts/context')) {
        return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }], terms: [{ id: 't1', label: 'Winter 2026/2027' }] })
      }
      if (url.includes('/advising-drafts/students?')) return response({ students: [{ id: 's1', fullName: 'Ahmed Hassan', email: 'ahmed@student.guc.edu.eg', studentId: '58-1001' }] })
      if (url.endsWith('/advising-schedule-drafts') && options.method === 'POST') return response({ draft: current })
      if (url.endsWith('/advising-schedule-drafts/d1')) return response({ draft: current })
      if (url.endsWith('/advising-schedule-drafts/d1/eligible-courses')) return response({ courses: [] })
      if (url.endsWith('/advising-schedule-drafts/d1/mandatory-courses')) return response({ courses: [] })
      if (url.endsWith('/advising-schedule-drafts/d1/return-to-draft') && options.method === 'POST') {
        sent = JSON.parse(options.body)
        current = draft
        return response({ draft })
      }
      return response('Route not found.', 404)
    })
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: advisorUser })

    await openDraft(user)
    await user.click(screen.getByRole('button', { name: 'Send back to draft' }))
    expect(screen.getByText(/Send this schedule back to draft\? Ahmed Hassan won't see it/)).toBeInTheDocument()
    const confirm = screen.getByRole('button', { name: 'Send back' })
    expect(confirm).toBeDisabled()

    await user.type(screen.getByLabelText(/^Reason/), 'A new exam result changed his courses.')
    await user.click(confirm)

    expect(await screen.findByText('Sent back to draft. Change what is needed, then mark it ready again.')).toBeInTheDocument()
    expect(sent).toEqual({ reason: 'A new exam result changed his courses.' })
    expect(screen.getByText('Draft', { selector: '.status-badge' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark ready for student review' })).toBeInTheDocument()
  })

  it('does nothing when the confirmation is cancelled', async () => {
    const user = userEvent.setup()
    const fetchMock = stubDraftApi()
    seedSession({ user: advisorUser })

    await openDraft(user)
    await user.click(screen.getByRole('button', { name: 'Mark ready for student review' }))
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))

    expect(screen.queryByText(/Send this schedule to Ahmed Hassan for review\?/)).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/\/ready$/), expect.anything())
    expect(screen.getByText('Draft', { selector: '.status-badge' })).toBeInTheDocument()
  })
})

const studentWeek = (status, canPrint) => ({
  student: { id: 'u1', fullName: 'Sara Student', studentId: '58-1003' },
  status,
  term: 'Winter 2026/2027',
  group: null,
  canPrint,
  schedule: {
    slots: [
      { ...lecture, courseCode: 'CSEN 401', courseName: 'Computer Programming Lab' },
      { ...tutorial, courseCode: 'CSEN 401', courseName: 'Computer Programming Lab' },
    ],
  },
})
const registered = {
  term: 'Winter 2026/2027',
  totalCreditHours: 4,
  courses: [{ offeringId: 'o1', code: 'CSEN 401', name: 'Computer Programming Lab', creditHours: 4, lecture, tutorial, lab: null }],
}

const stubStudentApi = (week) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url.endsWith('/schedule-templates/weekly')) return response(week)
      if (url.endsWith('/schedule-templates/registered-courses')) return response(registered)
      return response('Route not found.', 404)
    }),
  )

describe('Req 80 & 81: the advising student sees their schedule read-only, and prints it once processed', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows a schedule that is ready for review, without a print button', async () => {
    const user = userEvent.setup()
    stubStudentApi(studentWeek('Ready for Student Review', false))
    seedSession({ user: studentUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'My schedule' }))

    expect(await screen.findByText('Winter 2026/2027 · Ready for Student Review')).toBeInTheDocument()
    // Twice in the week (lecture and tutorial) and once in the registered courses.
    expect(screen.getAllByText('CSEN 401 Computer Programming Lab')).toHaveLength(3)
    expect(screen.getByRole('row', { name: /CSEN 401 Computer Programming Lab 4/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Print or save as PDF' })).not.toBeInTheDocument()
  })

  it('offers printing once the schedule is processed', async () => {
    const user = userEvent.setup()
    stubStudentApi(studentWeek('Processed', true))
    seedSession({ user: studentUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'My schedule' }))

    expect(await screen.findByText('Winter 2026/2027 · Processed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeInTheDocument()
  })
})
