import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CareerExplorerPage from './CareerExplorerPage'

const course = (id, code, semester, extra = {}) => ({
  id,
  code,
  name: `Course ${code}`,
  creditHours: 6,
  type: 'core',
  semester,
  seasons: ['Winter'],
  prerequisites: [],
  status: 'not_taken',
  grade: null,
  ...extra,
})

// Winter 2026/2027 now. CSEN 301 is being taken; CSEN 401 and CSEN 501 follow it, a year apart.
// CSEN 1005 (AI) is open now; CSEN 905 (Mobile & IoT) waits for CSEN 501.
const record = {
  student: { id: 's1', fullName: 'Omar Sameh', studentId: '60-8401', major: 'CS', currentSemester: 5 },
  currentTerm: { season: 'Winter', academicYear: '2026/2027' },
  creditLimit: 30,
  creditLimitKnown: true,
  electivesRequired: 1,
  courses: [
    course('c1', 'CSEN 102', 1, { status: 'completed', grade: 'A' }),
    course('c3', 'CSEN 301', 3, { status: 'current', prerequisites: ['c1'] }),
    course('c4', 'CSEN 401', 4, { prerequisites: ['c3'] }),
    course('c5', 'CSEN 501', 5, { prerequisites: ['c4'] }),
    course('e1', 'CSEN 1005', 7, { type: 'elective' }),
    course('e2', 'CSEN 905', 7, { type: 'elective', prerequisites: ['c5'] }),
  ],
}

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })

function stubApi() {
  const fetchMock = vi.fn(async (url) => {
    if (url.includes('/transcript/students')) {
      return ok({ students: [{ id: 's1', fullName: 'Omar Sameh', studentId: '60-8401', email: 'omar@student.guc.edu.eg' }] })
    }
    if (url.endsWith('/advising-students/s1/time-machine')) return ok(record)
    return { ok: false, status: 404, json: async () => ({ success: false, error: 'Not found' }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

const skipTour = (userId) => window.localStorage.setItem(`guided-tour:career-explorer:${userId}`, 'seen')
const finish = () => screen.getByText('Graduation with this track').closest('section')
const summary = () => screen.getByRole('region', { name: /open now, being taken or done/ })

describe('Career Explorer page', { timeout: 15000 }, () => {
  it('opens on the best track, then shows what another track needs and what it costs', async () => {
    const fetchMock = stubApi()
    skipTour('s1')
    const user = userEvent.setup()
    render(<CareerExplorerPage user={{ id: 's1', role: 'advising_student' }} token="t" />)

    expect(await screen.findByRole('heading', { name: 'Omar Sameh' })).toBeInTheDocument()
    // AI has an elective open now, so it is picked first; it costs nothing.
    const ai = screen.getByRole('button', { name: /AI & Machine Learning/ })
    expect(ai).toHaveAttribute('aria-pressed', 'true')
    expect(within(summary()).getByRole('heading', { name: '1 of 1 elective open now, being taken or done' })).toBeInTheDocument()
    expect(within(finish()).getByText('Winter 2028/2029')).toBeInTheDocument()
    expect(within(finish()).getByText('No delay')).toBeInTheDocument()
    expect(within(finish()).getByText(/The estimate takes CSEN 1005/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Mobile & IoT/ }))
    expect(ai).toHaveAttribute('aria-pressed', 'false')
    expect(within(summary()).getByText(/needs CSEN 501 first/)).toBeInTheDocument()
    // CSEN 905 can only follow CSEN 501, so this track costs a year.
    expect(within(finish()).getByText('Winter 2029/2030')).toBeInTheDocument()
    expect(within(finish()).getByText('+2 terms later')).toBeInTheDocument()
    expect(within(finish()).getByText('Normal estimate: Winter 2028/2029.')).toBeInTheDocument()

    // The path shows only the track's elective and the courses leading to it.
    const map = screen.getByRole('region', { name: 'The path to Mobile & IoT' })
    expect(within(map).getByRole('region', { name: 'Track electives' })).toHaveTextContent('CSEN 905')
    expect(within(map).getByText('CSEN 501')).toBeInTheDocument()
    expect(within(map).getByText('CSEN 102')).toBeInTheDocument()
    expect(within(map).queryByText('CSEN 1005')).not.toBeInTheDocument()

    expect(fetchMock.mock.calls.every(([, options = {}]) => !options.method || options.method === 'GET')).toBe(true)
  })

  it('lets an Advisor search for the student first', async () => {
    stubApi()
    skipTour('a1')
    const user = userEvent.setup()
    render(<CareerExplorerPage user={{ id: 'a1', role: 'advisor' }} token="t" />)

    expect(screen.queryByText('Career tracks')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Search advising students'), '60-8401')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(await screen.findByRole('heading', { name: 'Omar Sameh' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Career tracks' })).toBeInTheDocument()
  })

  it('starts its own tour on the first visit and walks through the parts', async () => {
    stubApi()
    const user = userEvent.setup()
    render(<CareerExplorerPage user={{ id: 's1', role: 'advising_student' }} token="t" />)

    const tour = await screen.findByRole('dialog', { name: 'Pick a career track' })
    expect(within(tour).getByText('Step 1 of 4')).toBeInTheDocument()
    for (const title of ['What is open, what is locked', 'What the track costs', 'The path to the track']) {
      await user.click(screen.getByRole('button', { name: 'Next' }))
      expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
    }
    await user.click(screen.getByRole('button', { name: 'Finish' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('guided-tour:career-explorer:s1')).toBe('seen')
  })
})
