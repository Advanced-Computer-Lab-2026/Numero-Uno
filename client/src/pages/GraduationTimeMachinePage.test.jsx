import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GraduationTimeMachinePage from './GraduationTimeMachinePage'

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

// Winter 2026/2027 now. CSEN 301 is being taken; CSEN 401 and CSEN 501 need it, and are Winter only.
const timeMachine = {
  student: { id: 's1', fullName: 'Omar Sameh', studentId: '60-8401', major: 'CS', currentSemester: 5 },
  currentTerm: { season: 'Winter', academicYear: '2026/2027' },
  creditLimit: 30,
  creditLimitKnown: true,
  electivesRequired: 0,
  courses: [
    course('c1', 'CSEN 102', 1, { status: 'completed', grade: 'A' }),
    course('c3', 'CSEN 301', 3, { status: 'current', prerequisites: ['c1'] }),
    course('c4', 'CSEN 401', 4, { prerequisites: ['c3'] }),
    course('c5', 'CSEN 501', 5, { prerequisites: ['c4'] }),
    // Electives: CSEN 1005 (AI) is open now; CSEN 905 (Mobile & IoT) waits for CSEN 501.
    course('e1', 'CSEN 1005', 7, { type: 'elective' }),
    course('e2', 'CSEN 905', 7, { type: 'elective', prerequisites: ['c5'] }),
  ],
}

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })

function stubApi(record = timeMachine) {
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

// The tour starts by itself on a first visit; these tests are about the page, so mark it as seen.
const skipTour = (userId) => window.localStorage.setItem(`guided-tour:graduation-time-machine:${userId}`, 'seen')

const finish = () => screen.getByText(/Estimated graduation/).closest('section')

describe('Graduation Time Machine page', { timeout: 15000 }, () => {
  it("shows an advising student's own map and estimate, and what failing a course would cost", async () => {
    const fetchMock = stubApi()
    skipTour('s1')
    const user = userEvent.setup()
    render(<GraduationTimeMachinePage user={{ id: 's1', role: 'advising_student' }} token="t" />)

    expect(await screen.findByRole('heading', { name: 'Omar Sameh' })).toBeInTheDocument()
    // CSEN 401 in Winter 2027/2028, CSEN 501 a year later.
    expect(within(finish()).getByText('Winter 2028/2029')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CSEN 401 .*Available/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CSEN 501 .*Locked/ })).toBeInTheDocument()

    await user.click(within(screen.getByRole('button', { name: /CSEN 301 .*Taking now/ }).closest('li')).getByRole('button', { name: 'I fail this' }))

    expect(within(finish()).getByText('Winter 2029/2030')).toBeInTheDocument()
    expect(within(finish()).getByText('+2 terms later')).toBeInTheDocument()
    expect(screen.getByText(/3 courses that need it are highlighted/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CSEN 501 .*hit by a what-if/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reset to the real record' }))
    expect(within(finish()).getByText('Winter 2028/2029')).toBeInTheDocument()
    expect(screen.queryByText(/hit by a what-if/)).not.toBeInTheDocument()
    // Only reads: one request, never a write.
    expect(fetchMock.mock.calls.every(([, options = {}]) => !options.method || options.method === 'GET')).toBe(true)
  })

  it('lights up a career track and shows what it needs and what it costs', async () => {
    stubApi({ ...timeMachine, electivesRequired: 1 })
    skipTour('s1')
    const user = userEvent.setup()
    render(<GraduationTimeMachinePage user={{ id: 's1', role: 'advising_student' }} token="t" />)
    await screen.findByRole('heading', { name: 'Omar Sameh' })
    expect(within(finish()).getByText('Winter 2028/2029')).toBeInTheDocument()

    const mobile = screen.getByRole('button', { name: /Mobile & IoT/ })
    await user.click(mobile)
    expect(mobile).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/needs CSEN 501 first/)).toBeInTheDocument()
    expect(screen.getByText(/The estimate takes CSEN 905/)).toBeInTheDocument()
    // CSEN 905 can only follow CSEN 501, so the track costs a year.
    expect(within(finish()).getByText(/with Mobile & IoT/)).toBeInTheDocument()
    expect(within(finish()).getByText('Winter 2029/2030')).toBeInTheDocument()
    expect(within(finish()).getByText('+2 terms later')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /CSEN 905/ }).closest('.tm-course')).toHaveClass('is-track')
    expect(screen.getByRole('button', { name: /CSEN 1005/ }).closest('.tm-course')).toHaveClass('is-dimmed')

    // Switching to AI: its elective is open now, so no delay.
    await user.click(screen.getByRole('button', { name: /AI & Machine Learning/ }))
    expect(mobile).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText(/The estimate takes CSEN 1005/)).toBeInTheDocument()
    expect(within(finish()).getByText('Winter 2028/2029')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear track' }))
    expect(screen.queryByText(/The estimate takes/)).not.toBeInTheDocument()
    expect(within(finish()).getByText('Estimated graduation')).toBeInTheDocument()
  })

  it('lets an Advisor search for the student first', async () => {
    stubApi()
    skipTour('a1')
    const user = userEvent.setup()
    render(<GraduationTimeMachinePage user={{ id: 'a1', role: 'advisor' }} token="t" />)

    expect(screen.queryByText(/Estimated graduation/)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Search advising students'), '60-8401')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(await screen.findByRole('heading', { name: 'Omar Sameh' })).toBeInTheDocument()
    expect(within(finish()).getByText('Winter 2028/2029')).toBeInTheDocument()
  })
})

describe('Graduation Time Machine guided tour', { timeout: 15000 }, () => {
  it('starts by itself on the first visit, moves step by step, and is remembered once skipped', async () => {
    stubApi()
    const user = userEvent.setup()
    const { unmount } = render(<GraduationTimeMachinePage user={{ id: 's1', role: 'advising_student' }} token="t" />)

    const tour = await screen.findByRole('dialog', { name: 'Your graduation date' })
    expect(within(tour).getByText('Step 1 of 7')).toBeInTheDocument()
    expect(within(tour).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()

    await user.click(within(tour).getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('dialog', { name: 'Read the colours' })).toBeInTheDocument()
    expect(screen.getByText('Step 2 of 7')).toBeInTheDocument()

    await user.keyboard('{ArrowRight}')
    expect(await screen.findByRole('dialog', { name: 'The prerequisite map' })).toBeInTheDocument()
    await user.keyboard('{ArrowLeft}')
    expect(await screen.findByRole('dialog', { name: 'Read the colours' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('guided-tour:graduation-time-machine:s1')).toBe('seen')

    // Next visit: no tour until the button is pressed.
    unmount()
    render(<GraduationTimeMachinePage user={{ id: 's1', role: 'advising_student' }} token="t" />)
    expect(await screen.findByRole('heading', { name: 'Omar Sameh' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('replays from the top-right button at any time and ends with Finish', async () => {
    stubApi()
    skipTour('s1')
    const user = userEvent.setup()
    render(<GraduationTimeMachinePage user={{ id: 's1', role: 'advising_student' }} token="t" />)
    await screen.findByRole('heading', { name: 'Omar Sameh' })

    await user.click(screen.getByRole('button', { name: 'Take the tour' }))
    await screen.findByRole('dialog', { name: 'Your graduation date' })
    for (const title of ['Read the colours', 'The prerequisite map', 'Try “I fail this”', 'See what it costs', 'Pick a career track', 'Term by term']) {
      await user.click(screen.getByRole('button', { name: 'Next' }))
      expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument()
    }
    await user.click(screen.getByRole('button', { name: 'Finish' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Focus returns to the button, ready to replay.
    expect(screen.getByRole('button', { name: 'Take the tour' })).toHaveFocus()
  })

  it('shows an Advisor where to search before a student is open', async () => {
    stubApi()
    const user = userEvent.setup()
    render(<GraduationTimeMachinePage user={{ id: 'a1', role: 'advisor' }} token="t" />)

    await user.click(screen.getByRole('button', { name: 'Take the tour' }))
    const tour = await screen.findByRole('dialog', { name: 'Pick a student first' })
    expect(within(tour).getByText('Step 1 of 1')).toBeInTheDocument()
    await user.click(within(tour).getByRole('button', { name: 'Finish' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('Graduation Time Machine long columns', { timeout: 15000 }, () => {
  it('folds a column with many electives behind "Show more", and opens it again', async () => {
    const electives = [1, 2, 3, 4, 5, 6].map((n) =>
      course(`x${n}`, `CSEN 90${n}`, 9, { type: 'elective', seasons: ['Winter', 'Spring'] }),
    )
    vi.stubGlobal('fetch', vi.fn(async () => ok({ ...timeMachine, electivesRequired: 2, courses: [...timeMachine.courses.filter((item) => item.type !== 'elective'), ...electives] })))
    skipTour('s1')
    const user = userEvent.setup()
    render(<GraduationTimeMachinePage user={{ id: 's1', role: 'advising_student' }} token="t" />)

    const column = await screen.findByRole('region', { name: 'Electives' })
    expect(within(column).getAllByRole('button', { name: /CSEN 90\d/ })).toHaveLength(4)
    const more = within(column).getByRole('button', { name: 'Show 2 more electives' })
    expect(more).toHaveAttribute('aria-expanded', 'false')

    await user.click(more)
    expect(within(column).getAllByRole('button', { name: /CSEN 90\d/ })).toHaveLength(6)
    await user.click(within(column).getByRole('button', { name: 'Show fewer electives' }))
    expect(within(column).getAllByRole('button', { name: /CSEN 90\d/ })).toHaveLength(4)
  })
})
