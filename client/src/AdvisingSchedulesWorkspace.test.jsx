import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import AdvisingScheduleDraftPage from './pages/AdvisingScheduleDraftPage'
import App from './App'
import { advisorUser, seedSession } from './test/helpers'

const student = { id: 's1', fullName: 'Mazen Adel', studentId: '58-1003', email: 'mazen.adel@student.guc.edu.eg' }
const courses = [{ id: 'c1', code: 'CSEN 703', name: 'Analysis and Design of Algorithms', creditHours: 4 },
  { id: 'c2', code: 'AS 102', name: 'English for Academic Purposes', creditHours: 2 }]
const initial = { id: 'd1', student, term: { id: 't1', label: 'Winter 2030/2031' }, status: 'draft', statusLabel: 'Draft',
  creditHours: { selected: 27, allowed: 28, extra: 0, remaining: 1 }, entries: [], extraHoursCourses: courses,
  issues: ['Select at least one course.'], history: [], preferences: null, updatedAt: '2030-09-01' }
const response = data => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })
function setup({ role = 'advisor', view = initial, app = false } = {}) {
  let current = structuredClone(view)
  let failure = null
  let pending = null
  const fetch = vi.fn(async (url, options = {}) => {
    if (url.endsWith('/context')) return response({ students: [student], terms: [{ id: 't1', label: initial.term.label }] })
    if (url.includes('/students?')) return response({ students: [student], hasMore: false })
    if (url.endsWith('/extra-hours')) {
      if (failure) return { ok: false, status: 409, json: async () => ({ success: false, error: failure }) }
      return response({ request: { id: 'r1' } })
    }
    if (url.endsWith('/eligible-courses') || url.endsWith('/mandatory-courses')) return response({ courses: [] })
    if (url.endsWith('/advising-schedule-drafts/d1') && options.method === 'GET') {
      if (pending) return pending
      if (failure) return { ok: false, status: 503, json: async () => ({ success: false, error: failure }) }
    }
    if (url.includes('/advising-schedule-drafts')) return response({ draft: structuredClone(current) })
    throw Error(`Unexpected API ${url}`)
  })
  vi.stubGlobal('fetch', fetch)
  const props = { user: { ...advisorUser, role }, token: 'test', onSessionExpired: vi.fn() }
  if (app) seedSession({ user: props.user })
  const rendered = render(app ? <App /> : <AdvisingScheduleDraftPage {...props} />)
  return { fetch, setView: next => { current = structuredClone(next) }, fail: message => { failure = message },
    defer: promise => { pending = promise }, restore: active => rendered.rerender(<AdvisingScheduleDraftPage {...props} active={active} />) }
}
async function open() {
  await userEvent.type(await screen.findByLabelText('Search advising students'), 'Mazen')
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))
  await userEvent.click(await screen.findByRole('button', { name: /Select Mazen Adel/ }))
  await userEvent.selectOptions(screen.getByLabelText('Academic term'), 't1')
  await userEvent.click(screen.getByRole('button', { name: 'Create or Open draft' }))
  await screen.findByText('Schedule loaded. Course edits are available while its status is Draft.')
}
afterEach(() => vi.unstubAllGlobals())

it('submits derived hours for request candidates including retakes without browser prices or activation', async () => {
  const api = setup(); await open()
  await userEvent.click(screen.getByRole('checkbox', { name: 'CSEN 703 · 4 hours' }))
  await userEvent.click(screen.getByRole('button', { name: 'Submit extra-hours request' }))
  await screen.findByText('Extra-hours request submitted. The Coordinator can now review it.')
  const writes = api.fetch.mock.calls.filter(([url]) => url.endsWith('/extra-hours'))
  expect(writes).toHaveLength(1)
  expect(JSON.parse(writes[0][1].body)).toEqual({ courses: ['c1'], requestedHours: 4, purpose: 'general' })
  expect(screen.getByRole('checkbox', { name: 'CSEN 703 · 4 hours' })).not.toBeChecked()
  expect(screen.getByRole('button', { name: 'Submit extra-hours request' })).toBeDisabled()
  expect(screen.getByText('No courses selected yet.')).toBeInTheDocument()
})
it('shows submission failure, retains selected courses and makes no automatic retry', async () => {
  const api = setup(); await open(); api.fail('Probation students cannot receive extra hours.')
  await userEvent.click(screen.getByRole('checkbox', { name: 'CSEN 703 · 4 hours' }))
  await userEvent.click(screen.getByRole('button', { name: 'Submit extra-hours request' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Probation students cannot receive extra hours.')
  expect(screen.getByRole('checkbox', { name: 'CSEN 703 · 4 hours' })).toBeChecked()
  expect(api.fetch.mock.calls.filter(([url]) => url.endsWith('/extra-hours'))).toHaveLength(1)
})
it('does not give the Coordinator an Advisor-only extra-hours submission control', async () => {
  setup({ role: 'coordinator' }); await open()
  expect(screen.queryByRole('button', { name: 'Submit extra-hours request' })).not.toBeInTheDocument()
})
it('disables empty requests and supports Bachelor Project request purpose', async () => {
  const api = setup({ view: { ...initial, bachelorProject: { season: 'Winter' } } }); await open()
  expect(screen.getByRole('button', { name: 'Submit extra-hours request' })).toBeDisabled()
  await userEvent.click(screen.getByRole('checkbox', { name: /Bachelor Project accompanying/ }))
  await userEvent.click(screen.getByRole('checkbox', { name: 'AS 102 · 2 hours' }))
  await userEvent.click(screen.getByRole('button', { name: 'Submit extra-hours request' }))
  await screen.findByText('Extra-hours request submitted. The Coordinator can now review it.')
  expect(JSON.parse(api.fetch.mock.calls.find(([url]) => url.endsWith('/extra-hours'))[1].body)).toEqual({ courses: ['c2'], requestedHours: 2, purpose: 'bachelor_project' })
})
it('revalidates the selected draft on cached return, preserving student/term and updating activated hours', async () => {
  const api = setup(); await open(); api.restore(false)
  api.setView({ ...initial, creditHours: { selected: 31, allowed: 28, extra: 4, remaining: 1 }, extraHoursCourses: [] })
  api.restore(true)
  await screen.findByText('Active approved extra hours: 4.')
  expect(screen.getByText('58-1003 · mazen.adel@student.guc.edu.eg')).toBeInTheDocument()
  expect(screen.getByLabelText('Academic term')).toHaveValue('t1')
  expect(screen.queryByRole('checkbox', { name: 'CSEN 703 · 4 hours' })).not.toBeInTheDocument()
})
it('blocks actions during revalidation, then refreshes processed status after an external change', async () => {
  const api = setup(); await open(); api.restore(false)
  let resolve
  api.defer(new Promise(done => { resolve = done })); api.restore(true)
  expect(screen.getByRole('button', { name: 'Submit extra-hours request' })).toBeDisabled()
  await act(async () => resolve(response({ draft: { ...initial, status: 'processed', statusLabel: 'Processed', version: 1, processedAt: '2030-09-02' } })))
  expect(await screen.findByRole('button', { name: 'Reopen as draft' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Submit extra-hours request' })).not.toBeInTheDocument()
})
it('leaves stale financial actions disabled after refresh failure and supports retry', async () => {
  const api = setup(); await open(); api.restore(false); api.fail('Database unavailable.'); api.restore(true)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh this schedule.')
  expect(screen.getByRole('button', { name: 'Submit extra-hours request' })).toBeDisabled()
  api.fail(null)
  await userEvent.click(screen.getByRole('button', { name: 'Retry schedule refresh' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry schedule refresh' })).not.toBeInTheDocument())
  await userEvent.click(screen.getByRole('checkbox', { name: 'CSEN 703 · 4 hours' }))
  expect(screen.getByRole('button', { name: 'Submit extra-hours request' })).toBeEnabled()
})
it('ignores an obsolete read that returns after a newer restored draft', async () => {
  const api = setup(); await open(); api.restore(false)
  let resolveOld
  api.defer(new Promise(done => { resolveOld = done })); api.restore(true); api.restore(false)
  api.defer(null); api.setView({ ...initial, status: 'processed', statusLabel: 'Processed', version: 1, processedAt: '2030-09-02' }); api.restore(true)
  await screen.findByRole('button', { name: 'Reopen as draft' })
  await act(async () => resolveOld(response({ draft: initial })))
  expect(screen.getByRole('button', { name: 'Reopen as draft' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Submit extra-hours request' })).not.toBeInTheDocument()
})
it('old bookmarks open the one workspace with one menu entry and no duplicate editor', async () => {
  window.history.replaceState(null, '', '/#/advising-drafts'); setup({ app: true })
  expect(await screen.findByRole('heading', { name: 'Advising schedules', level: 1 })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Extra hours & reopening' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Advising schedules' })).toHaveLength(1)
})
