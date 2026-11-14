import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const acceptedPlan = {
  id: 'p1',
  status: 'accepted',
  student: { id: studentUser.id, fullName: studentUser.fullName, studentId: '61-1001' },
  advisor: { id: 'u2', fullName: 'Adam Advisor', email: 'adam@guc.edu.eg' },
  terms: [
    { season: 'Spring', academicYear: '2026/2027', label: 'Spring 2026/2027', creditHours: 6, creditLimit: 36,
      courses: [{ id: 'c1', code: 'CSEN 901', name: 'Compilers', creditHours: 6 }] },
    { season: 'Summer', academicYear: '2026/2027', label: 'Summer 2026/2027', creditHours: 0, creditLimit: 12, courses: [] },
    { season: 'Winter', academicYear: '2027/2028', label: 'Winter 2027/2028', creditHours: 8, creditLimit: 36,
      courses: [{ id: 'c2', code: 'CSEN 902', name: 'Distributed Systems', creditHours: 8 }] },
  ],
  totalCreditHours: 14,
  unassignedCourses: [],
  reviewHistory: [{ decision: 'accepted', note: 'Feasible.', decidedBy: { fullName: 'Cora Coordinator' }, decidedAt: '2026-11-03T10:00:00Z' }],
}

const respond = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })

function mockFetch(...responses) {
  const fetchMock = vi.fn()
  responses.forEach((r) => fetchMock.mockImplementationOnce(async () => r))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const inMain = () => within(screen.getByRole('main'))
const openPage = () => userEvent.click(screen.getByRole('button', { name: 'My graduation plan' }))

afterEach(() => vi.unstubAllGlobals())

describe('my graduation plan (Req 114)', () => {
  it('is linked only for advising students', () => {
    seedSession({ user: advisorUser })
    render(<App />)
    expect(screen.queryByRole('button', { name: 'My graduation plan' })).not.toBeInTheDocument()
  })

  it('shows the accepted plan with each term, its courses and the Advisor', async () => {
    const fetchMock = mockFetch(respond({ success: true, data: { plan: acceptedPlan } }))
    seedSession({ user: studentUser })
    render(<App />)
    await openPage()

    const winter = within(await inMain().findByRole('region', { name: 'Winter 2027/2028' }))
    expect(winter.getByText('CSEN 902')).toBeInTheDocument()
    // The plan's status and the Coordinator's acceptance response.
    expect(inMain().getAllByText('Accepted', { selector: '.badge' })).toHaveLength(2)
    expect(inMain().getByText('Feasible.')).toBeInTheDocument()
    expect(inMain().getByText(/Adam Advisor/)).toBeInTheDocument()
    expect(inMain().getByText('14 credit hours')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/graduation-plans\/mine$/)
  })

  it('explains when there is no accepted plan yet', async () => {
    mockFetch(respond({ success: true, data: { plan: null } }))
    seedSession({ user: studentUser })
    render(<App />)
    await openPage()
    expect(await inMain().findByText(/You have no accepted graduation plan yet/)).toBeInTheDocument()
  })

  it('shows an error with Try again, and recovers on retry', async () => {
    mockFetch(
      respond({ success: false, error: 'Something went wrong on our side. Please try again.' }, 500),
      respond({ success: true, data: { plan: acceptedPlan } }),
    )
    seedSession({ user: studentUser })
    render(<App />)
    await openPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await inMain().findByText('CSEN 901')).toBeInTheDocument()
  })
})
