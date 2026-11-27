import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import AdvisingScheduleDraftPage from './pages/AdvisingScheduleDraftPage'

const entry = (id, code, extraRequest = null) => ({ offering: { id, course: { code, name: code, creditHours: 2, prerequisites: [] } }, mandatory: false, extraRequest })
const draft = { id: 'd1', status: 'draft', student: { fullName: 'Student One' }, term: { label: 'Winter 2030/2031' },
  creditHours: { selected: 30, allowed: 28, extra: 2, remaining: 0 }, updatedAt: '2030-09-01',
  entries: [entry('o1','CSEN 701'),entry('o2','CSEN 702','settled-request')],
  preferences: { updatedAt: '2030-09-01', items: [], note: 'Preferences for the selected draft term.' } }
function setup(view = draft, eligibleCourses = [], role = 'advisor') {
  let currentView = view
  const fetch = vi.fn(async (url, options = {}) => {
    let data
    if (url.endsWith('/context')) data = { students: [{ id: 's1', fullName: 'Student One', studentId: '58-ONE' }], terms: [{ id: 't1', label: 'Winter 2030/2031' }] }
    else if (url.includes('/advising-drafts/students?')) data = { students: [{ id: 's1', fullName: 'Student One', studentId: '58-ONE', email: 'student.one@student.guc.edu.eg' }] }
    else if (url.endsWith('/extra-hours')) data = { request: { id: 'r1' } }
    else if (url.endsWith('/reopen')) { currentView = { ...currentView, status: 'draft', history: [...(currentView.history ?? []), { at: '2030-09-03', event: 'Reopened', note: JSON.parse(options.body).reason }] }; data = { draft: currentView } }
    else if (url.endsWith('/eligible-courses')) data = { courses: currentView.status === 'draft' ? eligibleCourses : [] }
    else if (url.endsWith('/mandatory-courses')) data = { courses: [] }
    else if (url.includes('/advising-schedule-drafts')) data = { draft: currentView }
    else throw new Error(`Unexpected API ${url}`)
    return { ok: true, status: 200, json: async () => ({ success: true, data }) }
  })
  vi.stubGlobal('fetch',fetch)
  render(<AdvisingScheduleDraftPage user={{ role }} token="test" onSessionExpired={vi.fn()} />)
  return fetch
}
async function open() {
  await userEvent.type(await screen.findByLabelText('Search advising students'), 'Student One')
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))
  await userEvent.click(await screen.findByRole('button', { name: /Select Student One/ }))
  await userEvent.selectOptions(screen.getByLabelText('Academic term'),'t1')
  await userEvent.click(screen.getByRole('button',{name:'Create or Open draft'}))
  await screen.findByText('Schedule loaded. Course edits are available while its status is Draft.')
}
afterEach(()=>vi.unstubAllGlobals())
it('main UI displays preferences for the selected draft term instead of fetching an unrelated current term',async()=>{
  const fetch=setup();await open()
  expect(screen.getByText('Preferences for the selected draft term.')).toBeInTheDocument()
  expect(fetch.mock.calls.some(([url])=>url.includes('/scheduling-preferences/'))).toBe(false)
})
it('main UI protects settled extra courses from the ordinary remove action',async()=>{
  setup();await open()
  expect(screen.getByText('Settled extra course — cancellation required')).toBeInTheDocument()
  expect(screen.getAllByRole('button',{name:'Remove'})).toHaveLength(1)
  expect(screen.getByText('Active approved extra hours: 2.')).toBeInTheDocument()
})
it('main UI accurately displays a processed schedule and disables ordinary course edits',async()=>{
  setup({...draft,status:'processed',statusLabel:'Processed',version:1,processedAt:'2030-09-02'});await open()
  expect(screen.getByText('Processed',{selector:'.status-badge'})).toBeInTheDocument()
  expect(screen.getByText(/^Processed \(version 1\) on /)).toBeInTheDocument()
  // Read-only once processed: no ordinary remove action, and no course list to add from.
  expect(screen.queryByRole('button',{name:'Remove'})).not.toBeInTheDocument()
  expect(screen.queryByRole('heading',{name:/Eligible courses/})).not.toBeInTheDocument()
})

it('Advisor can request eligible courses with server-derived credit hours', async () => {
  const courses = [{ id: 'o3', course: { id: 'c3', code: 'CSEN 703', name: 'Networks', creditHours: 3, prerequisites: [] }, slotTypes: [] }]
  const fetch = setup(draft, courses)
  await open()
  expect(screen.getByRole('button', { name: 'Submit extra-hours request' })).toBeDisabled()
  await userEvent.click(screen.getByRole('checkbox', { name: 'CSEN 703 · 3 hours' }))
  expect(screen.getByText(/Requested hours:/).parentElement).toHaveTextContent('Requested hours: 3')
  await userEvent.click(screen.getByRole('button', { name: 'Submit extra-hours request' }))
  await screen.findByText('Extra-hours request submitted. The Coordinator can now review it.')
  const call = fetch.mock.calls.find(([url]) => url.endsWith('/extra-hours'))
  expect(JSON.parse(call[1].body)).toEqual({ courses: ['c3'], requestedHours: 3, purpose: 'general' })
})

it('Coordinator can build schedules but cannot submit an extra-hours request', async () => {
  const courses = [{ id: 'o3', course: { id: 'c3', code: 'CSEN 703', name: 'Networks', creditHours: 3, prerequisites: [] }, slotTypes: [] }]
  setup(draft, courses, 'coordinator')
  await open()
  expect(screen.queryByRole('button', { name: 'Submit extra-hours request' })).not.toBeInTheDocument()
})

it('reopens only a processed schedule with a nonblank reason capped at the server limit', async () => {
  const processed = { ...draft, status: 'processed', statusLabel: 'Processed', version: 2, processedAt: '2030-09-02' }
  const fetch = setup(processed, [])
  await open()
  expect(screen.getByRole('heading', { name: 'Reopen processed schedule' })).toBeInTheDocument()
  const reason = screen.getByLabelText('Reason for reopening')
  expect(reason).toHaveAttribute('maxLength', '500')
  await userEvent.type(reason, '   ')
  expect(screen.getByRole('button', { name: 'Reopen as draft' })).toBeDisabled()
  await userEvent.clear(reason)
  await userEvent.type(reason, 'Corrected exam result')
  await userEvent.click(screen.getByRole('button', { name: 'Reopen as draft' }))
  await screen.findByText('Schedule reopened as a draft. The student has been notified.')
  const call = fetch.mock.calls.find(([url]) => url.endsWith('/reopen'))
  expect(JSON.parse(call[1].body)).toEqual({ reason: 'Corrected exam result' })
  expect(screen.getByRole('heading', { name: 'Request extra hours' })).toBeInTheDocument()
  expect(screen.getByText(/Reopened · Corrected exam result/)).toBeInTheDocument()
})
