import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WorkloadBalancer from './WorkloadBalancer'

const advisor = (id, fullName, before, staying, after) => ({ id, fullName, email: `${id}@guc.edu.eg`, before, staying, after })
const person = (id, fullName) => ({ id, fullName })
const student = (id, fullName) => ({ id, fullName, studentId: `60-${id}` })

// Dr. A has 5 (one staying), Dr. B 1, and one student has no advisor: 7 students, even is 3, 2, 2... here 3/2/2.
const preview = {
  totalStudents: 7,
  unassigned: 1,
  advisors: [advisor('a', 'Dr. A', 5, 1, 3), advisor('b', 'Dr. B', 1, 0, 2), advisor('c', 'Dr. C', 0, 0, 2)],
  moves: [
    { student: student('u1', 'Student U1'), from: null, to: person('c', 'Dr. C') },
    { student: student('a2', 'Student A2'), from: person('a', 'Dr. A'), to: person('b', 'Dr. B') },
    { student: student('a3', 'Student A3'), from: person('a', 'Dr. A'), to: person('c', 'Dr. C') },
  ],
  staying: [{ student: student('a1', 'Student A1'), advisor: person('a', 'Dr. A'), reasons: ['Advising draft in progress'] }],
}
const even = { ...preview, unassigned: 0, advisors: [advisor('a', 'Dr. A', 3, 0, 3), advisor('b', 'Dr. B', 2, 0, 2), advisor('c', 'Dr. C', 2, 0, 2)], moves: [], staying: [] }

const ok = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })

function stubApi(previews) {
  let call = 0
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (url.endsWith('/advisors/balance') && (!options.method || options.method === 'GET')) {
      const data = previews[Math.min(call, previews.length - 1)]
      call += 1
      return ok(data)
    }
    if (url.endsWith('/advisors/balance') && options.method === 'POST') {
      const { moves } = JSON.parse(options.body)
      return ok({
        moved: moves.map((move) => ({ student: student(move.studentId, `Student ${move.studentId.toUpperCase()}`), fromAdvisorId: move.fromAdvisorId, to: person(move.toAdvisorId, 'X') })),
        skipped: [],
      })
    }
    if (url.endsWith('/advisors/balance/undo')) {
      const { moves } = JSON.parse(options.body)
      return ok({ moved: moves.map((move) => ({ student: student(move.studentId, 'S'), to: person(move.fromAdvisorId, 'X') })), skipped: [] })
    }
    return { ok: false, status: 404, json: async () => ({ success: false, error: 'Not found' }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

const chartRow = (name) => within(screen.getByRole('list', { name: 'Advising students per advisor' })).getByText(name).closest('li')
const posts = (fetchMock, path) =>
  fetchMock.mock.calls.filter(([url, options = {}]) => url.endsWith(path) && options.method === 'POST').map(([, options]) => JSON.parse(options.body).moves)

describe('WorkloadBalancer', () => {
  it('previews the moves, updates the after-counts as moves are unticked, and confirms only the chosen ones', async () => {
    const fetchMock = stubApi([preview, even])
    const onChanged = vi.fn()
    const user = userEvent.setup()
    render(<WorkloadBalancer token="t" onChanged={onChanged} />)

    expect(await screen.findByText('Dr. A')).toBeInTheDocument()
    expect(within(chartRow('Dr. A')).getByText('5')).toBeInTheDocument()
    expect(screen.getByText(/1 student has no active advisor/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Balance' }))
    expect(screen.getByRole('heading', { name: /Proposed moves/ })).toHaveTextContent('3 of 3 chosen')
    expect(within(chartRow('Dr. A')).getByText('3')).toBeInTheDocument()
    expect(screen.getByText(/1 student stay with their advisor/)).toBeInTheDocument()
    // Nothing is written until Confirm.
    expect(posts(fetchMock, '/advisors/balance')).toEqual([])

    await user.click(screen.getByRole('checkbox', { name: /Student A3/ }))
    expect(within(chartRow('Dr. A')).getByText('4')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirm 2 moves' }))

    expect(posts(fetchMock, '/advisors/balance')).toEqual([[
      { studentId: 'u1', fromAdvisorId: null, toAdvisorId: 'c' },
      { studentId: 'a2', fromAdvisorId: 'a', toAdvisorId: 'b' },
    ]])
    expect(await screen.findByText(/Moved 2 students/)).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalled()
    expect(await screen.findByText(/Already even/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo this balance' }))
    expect(posts(fetchMock, '/advisors/balance/undo')).toEqual([[
      { studentId: 'u1', fromAdvisorId: null, toAdvisorId: 'c' },
      { studentId: 'a2', fromAdvisorId: 'a', toAdvisorId: 'b' },
    ]])
    expect(await screen.findByText(/back to their previous advisor/)).toBeInTheDocument()
  })

  it('cancels without changing anything, and says when there is nothing to move', async () => {
    const fetchMock = stubApi([preview])
    const user = userEvent.setup()
    const { unmount } = render(<WorkloadBalancer token="t" />)

    await user.click(await screen.findByRole('button', { name: 'Balance' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('heading', { name: /Proposed moves/ })).not.toBeInTheDocument()
    expect(posts(fetchMock, '/advisors/balance')).toEqual([])
    unmount()

    stubApi([even])
    render(<WorkloadBalancer token="t" />)
    expect(await screen.findByText('Already even: there is nothing to move.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Balance' })).toBeDisabled()
  })
})
