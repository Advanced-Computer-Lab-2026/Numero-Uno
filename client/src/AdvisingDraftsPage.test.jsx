import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import AdvisingDraftsPage from './pages/AdvisingDraftsPage'
const options = { students: [{ _id: 's1', fullName: 'Student One', studentId: '58-ONE' }], terms: [{ _id: 't1', season: 'Winter', academicYear: '2026/2027' }], drafts: [] }
const draft = { id: 'd1', student: { fullName: 'Student One' }, term: 'Winter 2026/2027', status: 'Draft', selectedHours: 28, allowance: 28, extraHours: 0, remainingHours: 0,
  courses: [], eligibleCourses: [{ id: 'c1', code: 'CSEN 701', name: 'Embedded', creditHours: 2 }], mandatoryCourses: [], preferences: null, issues: ['Select at least one course.'], history: [] }
function setup(role) {
  const fetch = vi.fn().mockImplementation(async (url, opts = {}) => ({ ok: true, status: 200, json: async () => ({ success: true, data: opts.method === 'POST' ? url.endsWith('/extra-hours') ? { request: { id: 'r1' } } : { draft } : options }) }))
  vi.stubGlobal('fetch', fetch)
  render(<AdvisingDraftsPage user={{ role }} token="test" onSessionExpired={vi.fn()} />)
  return fetch
}
async function create() {
  await userEvent.selectOptions(await screen.findByLabelText('Advising student'), 's1')
  await userEvent.selectOptions(screen.getByLabelText('Academic term'), 't1')
  await userEvent.click(screen.getByRole('button', { name: 'Create draft' }))
  await screen.findByText('No preferences submitted. You can continue building the schedule.')
}
afterEach(() => vi.unstubAllGlobals())
it('Advisor submits selected courses and derived requested hours without browser-supplied prices or allowance', async () => {
  const fetch = setup('advisor'); await create()
  await userEvent.click(screen.getByRole('checkbox', { name: 'CSEN 701 · 2 hours' }))
  await userEvent.click(screen.getByRole('button', { name: 'Submit extra-hours request' }))
  await screen.findByText('Extra-hours request submitted. The Coordinator can now review it.')
  const call = fetch.mock.calls.find(([url]) => url.endsWith('/extra-hours'))
  expect(JSON.parse(call[1].body)).toEqual({ courses: ['c1'], requestedHours: 2 })
})
it('Coordinator can build a draft but does not receive the Advisor-only request submission control', async () => {
  setup('coordinator'); await create()
  expect(screen.getByRole('button', { name: 'Add course' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Submit extra-hours request' })).not.toBeInTheDocument()
})
