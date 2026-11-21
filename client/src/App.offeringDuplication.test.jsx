import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

// Req 24: duplicating course offerings from a previous term, through the course offerings page.

const term = (id, season, academicYear, termStart) => ({ id, _id: id, season, academicYear, label: `${season} ${academicYear}`, termStart })
const winter25 = term('t-w25', 'Winter', '2025/2026', '2025-09-20')
const spring26 = term('t-s26', 'Spring', '2025/2026', '2026-02-07')
const winter26 = term('t-w26', 'Winter', '2026/2027', '2026-09-20')
const TERMS = [winter26, spring26, winter25] // newest first, as GET /terms sends them

const course = (code, name) => ({ id: code, _id: code, code, name })
const offering = (id, crs, academicTerm, overrides = {}) => ({
  id, _id: id, course: crs, academicTerm, instructors: [], eligibleGroups: [{ major: 'CS', semester: 3 }], published: true, slots: [], ...overrides,
})
const dsa = course('CSEN 301', 'Data Structures')
const networks = course('CSEN 503', 'Networks')
const OFFERINGS = [offering('o1', dsa, winter25), offering('o2', networks, winter25), offering('o3', networks, winter26, { published: false })]

const SUMMARY = {
  source: { id: winter25.id, label: winter25.label },
  target: { id: winter26.id, label: winter26.label },
  copied: [{ id: 'new1', course: dsa, slotCount: 3 }],
  skipped: [{ course: networks, reason: 'CSEN 503 already has an offering in Winter 2026/2027.' }],
  conflicts: [{
    type: 'room',
    room: 'H13',
    offerings: [{ id: 'new1', code: 'CSEN 301' }, { id: 'o9', code: 'CSEN 701' }],
    message: 'Room H13 is double-booked: CSEN 301 lecture group 1 (Sunday 08:30–10:00) overlaps CSEN 701 lecture group 1 (Sunday 09:00–10:30).',
  }],
  droppedInstructors: [{
    offering: { id: 'new1', code: 'CSEN 301' },
    instructor: { id: 'u9', fullName: 'Nour Former' },
    message: 'Nour Former is no longer an instructor, so they were not assigned to the copy of CSEN 301.',
  }],
}

const response = (data, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => (status < 400 ? { success: true, data } : { success: false, error: data }),
})

// `duplicate` answers POST /offering-duplications: a function of the body, returning [data, status].
function mockApi({ duplicate = () => [{ duplication: SUMMARY }, 201], offerings = OFFERINGS } = {}) {
  let current = offerings
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = new URL(url).pathname.replace(/^\/api/, '')
    const method = options.method ?? 'GET'
    if (path === '/terms') return response({ terms: TERMS })
    if (path === '/courses') return response({ courses: [dsa, networks] })
    if (path === '/course-offerings/instructors') return response({ instructors: [] })
    if (path === '/course-offerings' && method === 'GET') return response({ offerings: current })
    if (path === '/offering-duplications' && method === 'POST') {
      const [data, status] = duplicate(JSON.parse(options.body))
      if (status < 400 && data.duplication.copied.length) {
        current = [...current, offering('new1', dsa, winter26, { published: false, slots: [{}, {}, {}] })]
      }
      return response(data, status)
    }
    throw new Error(`Unexpected ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const duplicationCalls = (fetchMock) => fetchMock.mock.calls.filter(([url]) => url.endsWith('/offering-duplications'))

async function openDuplication(user) {
  seedSession({ user: { id: 'admin', role: 'administrator', fullName: 'Mona Admin', email: 'mona@guc.edu.eg' } })
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Course offerings' }))
  await screen.findByLabelText('Search offerings')
  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))
  await screen.findByLabelText('Source academic year')
}

async function choose(user, { year, season, target }) {
  if (year) await user.selectOptions(screen.getByLabelText('Source academic year'), year)
  if (season) await user.selectOptions(screen.getByLabelText('Source season'), season)
  if (target) await user.selectOptions(screen.getByLabelText('Target term'), target)
}

afterEach(() => vi.unstubAllGlobals())

it('copies a previous term into the target term and shows what was copied, skipped and in conflict', async () => {
  const user = userEvent.setup()
  const fetchMock = mockApi()
  await openDuplication(user)

  expect(screen.getByRole('heading', { name: 'Duplicate course offerings' })).toBeInTheDocument()
  // Season choices only exist once a year is chosen, and say how many offerings each term has.
  expect(screen.getByLabelText('Source season')).toBeDisabled()
  await choose(user, { year: '2025/2026' })
  expect(within(screen.getByLabelText('Source season')).getAllByRole('option').map((o) => o.textContent)).toEqual([
    'Choose a season',
    'Winter (2 offerings)',
    'Spring (no offerings)',
  ])
  expect(within(screen.getByLabelText('Target term')).getByRole('option', { name: 'Winter 2026/2027 (1 offering)' })).toBeInTheDocument()

  await choose(user, { season: 'Winter', target: winter26.id })
  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))

  expect(await screen.findByText(/Copied 1 offering from Winter 2025\/2026 into Winter 2026\/2027 as unpublished drafts\./)).toBeInTheDocument()
  // Only real clashes count towards the warning; the instructor left off is listed on its own.
  expect(screen.getByText('1 conflict involves 1 copied offering. Resolve it before publishing.')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Conflicts (1)' })).toBeInTheDocument()
  expect(screen.getByText('Room H13 · CSEN 301 and CSEN 701')).toBeInTheDocument()
  expect(screen.getByText(SUMMARY.conflicts[0].message)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Instructors left off (1)' })).toBeInTheDocument()
  expect(screen.getByText(SUMMARY.droppedInstructors[0].message)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Skipped (1)' })).toBeInTheDocument()
  expect(screen.getByText('CSEN 503 already has an offering in Winter 2026/2027.')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Copied (1)' })).toBeInTheDocument()
  expect(screen.getByText('3 slots · Draft')).toBeInTheDocument()
  expect(JSON.parse(duplicationCalls(fetchMock)[0][1].body)).toEqual({ sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTerm: winter26.id })

  // Review the drafts: back on the list, filtered to the target term, with the new copy in it.
  await user.click(screen.getByRole('button', { name: 'View offerings in Winter 2026/2027' }))
  await screen.findByLabelText('Search offerings')
  expect(screen.getByLabelText('Academic term')).toHaveValue(winter26.id)
  expect(await screen.findByRole('row', { name: /CSEN 301.*Winter 2026\/2027.*Draft/ })).toBeInTheDocument()
  expect(screen.queryByRole('row', { name: /Winter 2025\/2026/ })).not.toBeInTheDocument()
})

it('explains problems next to the fields and sends nothing until they are fixed', async () => {
  const user = userEvent.setup()
  const fetchMock = mockApi()
  await openDuplication(user)

  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))
  expect(screen.getByText('Choose the source academic year.')).toBeInTheDocument()
  expect(screen.getByText('Choose the target term.')).toBeInTheDocument()
  expect(screen.getByLabelText('Source academic year')).toHaveFocus()

  // The target term equal to the source term.
  await choose(user, { year: '2026/2027', season: 'Winter', target: winter26.id })
  expect(screen.queryByText('Choose the source academic year.')).not.toBeInTheDocument()
  expect(screen.getByText('Choose a target term different from the source term.')).toBeInTheDocument()

  // A source term that comes after the target term.
  await choose(user, { year: '2025/2026', season: 'Winter', target: winter25.id })
  await choose(user, { year: '2026/2027', season: 'Winter' })
  expect(screen.getByText('Choose a term that comes after Winter 2026/2027.')).toBeInTheDocument()

  // An empty source term.
  await choose(user, { year: '2025/2026', season: 'Spring', target: winter26.id })
  expect(screen.getByText('Spring 2025/2026 has no course offerings to copy.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))
  expect(screen.getByLabelText('Source season')).toHaveFocus()

  expect(duplicationCalls(fetchMock)).toHaveLength(0)
})

it('says so when every offering was skipped, as on a second run', async () => {
  const user = userEvent.setup()
  mockApi({
    duplicate: () => [{ duplication: { ...SUMMARY, copied: [], conflicts: [], droppedInstructors: [], skipped: [
      { course: dsa, reason: 'CSEN 301 already has an offering in Winter 2026/2027.' },
      { course: networks, reason: 'CSEN 503 already has an offering in Winter 2026/2027.' },
    ] } }, 200],
  })
  await openDuplication(user)
  await choose(user, { year: '2025/2026', season: 'Winter', target: winter26.id })
  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))

  expect(await screen.findByText('No offerings were copied from Winter 2025/2026: every one was skipped.')).toHaveFocus()
  expect(screen.getByRole('heading', { name: 'Skipped (2)' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: /Conflicts|Copied|Instructors left off/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/before publishing\./)).not.toBeInTheDocument()

  // Start over from the form.
  await user.click(screen.getByRole('button', { name: 'Duplicate another term' }))
  expect(await screen.findByLabelText('Source academic year')).toHaveValue('')
})

it('keeps the choices and shows the reason when the server refuses', async () => {
  const user = userEvent.setup()
  mockApi({ duplicate: () => ['Winter 2025/2026 has no course offerings to copy.', 404] })
  await openDuplication(user)
  await choose(user, { year: '2025/2026', season: 'Winter', target: winter26.id })
  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Winter 2025/2026 has no course offerings to copy.')
  expect(screen.getByRole('alert')).toHaveFocus()
  expect(screen.getByLabelText('Source season')).toHaveValue('Winter')
  expect(screen.getByLabelText('Target term')).toHaveValue(winter26.id)
  expect(screen.getByRole('button', { name: 'Duplicate offerings' })).toBeEnabled()
})

it('returns to the login page when the session has expired', async () => {
  const user = userEvent.setup()
  mockApi({ duplicate: () => ['Your session has expired. Please log in again.', 401] })
  await openDuplication(user)
  await choose(user, { year: '2025/2026', season: 'Winter', target: winter26.id })
  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))

  expect(await screen.findByText('Your session has expired. Please log in again.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /log in/i })).toBeInTheDocument()
})

it('goes back to the offerings list from the back link and from Cancel', async () => {
  const user = userEvent.setup()
  const fetchMock = mockApi()
  await openDuplication(user)

  await user.click(screen.getByRole('button', { name: /Back to course offerings/ }))
  expect(await screen.findByLabelText('Search offerings')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))
  await screen.findByLabelText('Source academic year')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(await screen.findByLabelText('Search offerings')).toBeInTheDocument()
  expect(duplicationCalls(fetchMock)).toHaveLength(0)
})

it('explains why there is nothing to duplicate when no term has offerings', async () => {
  const user = userEvent.setup()
  mockApi({ offerings: [] })
  seedSession({ user: { id: 'admin', role: 'administrator', fullName: 'Mona Admin', email: 'mona@guc.edu.eg' } })
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Course offerings' }))
  await screen.findByLabelText('Search offerings')
  await user.click(screen.getByRole('button', { name: 'Duplicate offerings' }))

  expect(await screen.findByText('No academic term has course offerings to copy yet.')).toBeInTheDocument()
  expect(screen.queryByLabelText('Source academic year')).not.toBeInTheDocument()
})
