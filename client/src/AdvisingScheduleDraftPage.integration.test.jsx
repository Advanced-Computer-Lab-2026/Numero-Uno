import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import AdvisingScheduleDraftPage from './pages/AdvisingScheduleDraftPage'

const entry = (id, code, extraRequest = null) => ({ offering: { id, course: { code, name: code, creditHours: 2, prerequisites: [] } }, mandatory: false, extraRequest })
const draft = { id: 'd1', status: 'draft', student: { fullName: 'Student One' }, term: { label: 'Winter 2030/2031' },
  creditHours: { selected: 30, allowed: 28, extra: 2, remaining: 0 }, updatedAt: '2030-09-01',
  entries: [entry('o1','CSEN 701'),entry('o2','CSEN 702','settled-request')],
  preferences: { updatedAt: '2030-09-01', items: [], note: 'Preferences for the selected draft term.' } }
function setup(view = draft) {
  const fetch = vi.fn(async (url) => {
    let data
    if (url.endsWith('/context')) data = { students: [{ id: 's1', fullName: 'Student One', studentId: '58-ONE' }], terms: [{ id: 't1', label: 'Winter 2030/2031' }] }
    else if (url.includes('/advising-drafts/students?')) data = { students: [{ id: 's1', fullName: 'Student One', studentId: '58-ONE', email: 'student.one@student.guc.edu.eg' }] }
    else if (url.endsWith('/eligible-courses')) data = { courses: [] }
    else if (url.endsWith('/mandatory-courses')) data = { courses: [] }
    else if (url.includes('/advising-schedule-drafts')) data = { draft: view }
    else throw new Error(`Unexpected API ${url}`)
    return { ok: true, status: 200, json: async () => ({ success: true, data }) }
  })
  vi.stubGlobal('fetch',fetch)
  render(<AdvisingScheduleDraftPage token="test" onSessionExpired={vi.fn()} />)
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
