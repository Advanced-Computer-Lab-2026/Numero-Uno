import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import AdvisingDraftsPage from './pages/AdvisingDraftsPage'
const options = { students: [{ _id: 's1', fullName: 'Student One', studentId: '58-ONE' }], terms: [{ _id: 't1', season: 'Winter', academicYear: '2026/2027' }], drafts: [] }
const matches = { students: [{ id: 's1', fullName: 'Student One', studentId: '58-ONE', email: 'one@student.guc.edu.eg' }], hasMore: false }
const draft = { id: 'd1', student: { fullName: 'Student One' }, term: 'Winter 2026/2027', status: 'Draft', selectedHours: 28, allowance: 28, extraHours: 0, remainingHours: 0,
  courses: [], eligibleCourses: [{ id: 'c1', code: 'CSEN 701', name: 'Embedded', creditHours: 2 }], mandatoryCourses: [], preferences: null, issues: ['Select at least one course.'], history: [] }
function setup(role, openedDraft = draft) {
  const fetch = vi.fn().mockImplementation(async (url, opts = {}) => ({ ok: true, status: 200, json: async () => ({ success: true, data: opts.method === 'POST' ? url.endsWith('/extra-hours') ? { request: { id: 'r1' } } : { draft: openedDraft } : url.includes('/advising-drafts/students?') ? matches : options }) }))
  vi.stubGlobal('fetch', fetch)
  render(<AdvisingDraftsPage user={{ role }} token="test" onSessionExpired={vi.fn()} />)
  return fetch
}
async function create() {
  await userEvent.type(await screen.findByLabelText('Search advising students'), '58-ONE')
  await userEvent.click(screen.getByRole('button', { name: 'Search', exact: true }))
  await userEvent.click(await screen.findByRole('button', { name: 'Select Student One (58-ONE)' }))
  await userEvent.selectOptions(screen.getByLabelText('Academic term'), 't1')
  await userEvent.click(screen.getByRole('button', { name: 'Open schedule' }))
  await screen.findByText('No preferences submitted. You can continue building the schedule.')
}
afterEach(() => vi.unstubAllGlobals())
it('Advisor submits selected courses and derived requested hours without browser-supplied prices or allowance', async () => {
  const fetch = setup('advisor'); await create()
  await userEvent.click(screen.getByRole('checkbox', { name: 'CSEN 701 · 2 hours' }))
  await userEvent.click(screen.getByRole('button', { name: 'Submit extra-hours request' }))
  await screen.findByText('Extra-hours request submitted. The Coordinator can now review it.')
  const call = fetch.mock.calls.find(([url]) => url.endsWith('/extra-hours'))
  expect(JSON.parse(call[1].body)).toEqual({ courses: ['c1'], requestedHours: 2, purpose: 'general' })
})
it('Coordinator can build a draft but does not receive the Advisor-only request submission control', async () => {
  setup('coordinator'); await create()
  expect(screen.getByRole('button', { name: 'Add course' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Submit extra-hours request' })).not.toBeInTheDocument()
})
it('explains an empty eligible-course list, blocks an empty request and allows returning to the schedule list', async () => {
  const fetch = setup('advisor', { ...draft, eligibleCourses: [] }); await create()
  expect(screen.getByText(/No additional eligible courses are available/)).toBeInTheDocument()
  expect(screen.queryByLabelText('Eligible course')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Submit extra-hours request' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Back to schedules' }))
  expect(screen.getByLabelText('Search advising students')).toBeInTheDocument()
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/extra-hours'))).toBe(false)
})

it('shows chosen groups read-only and sends group choice, review and processing to the Advising schedule draft page', async () => {
  const withCourse = { ...draft, courses: [{ id: 'c2', code: 'CSEN 702', name: 'Microprocessors', creditHours: 4, mandatory: false, extraRequest: null,
    offering: { id: 'o2', slots: [
      { _id: 'l1', type: 'lecture', groupNumber: 1, day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H13', remainingCapacity: 29 },
      { _id: 't2', type: 'tutorial', groupNumber: 2, day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C7.01', remainingCapacity: 20 },
    ] }, selectedSlots: ['l1'] }] }
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => ({ ok: true, status: 200, json: async () => ({ success: true, data: opts.method === 'POST' ? { draft: withCourse } : url.includes('/advising-drafts/students?') ? matches : options }) })))
  const navigate = vi.fn()
  render(<AdvisingDraftsPage user={{ role: 'advisor' }} token="test" onSessionExpired={vi.fn()} onNavigate={navigate} />)
  await create()

  expect(screen.getByText('Lecture 1 · Sunday 08:30–10:00 · H13')).toBeInTheDocument()
  expect(screen.getByText('Tutorial: not chosen')).toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: /CSEN 702 lecture/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Mark Ready for Student Review/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Process schedule' })).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Open Advising schedule draft' }))
  expect(navigate).toHaveBeenCalledWith('advising-schedule-draft')
})
