import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const studentProfile = {
  fullName: 'Sara Student',
  email: 'sara@student.guc.edu.eg',
  role: 'advising_student',
  student: {
    studentId: '58-1001',
    studentType: 'Advising',
    major: 'CS',
    currentSemester: 5,
    academicStanding: 'Good Standing',
    advisor: { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg' },
    scheduleStatus: 'Not submitted',
  },
}
const advisorProfile = { fullName: 'Adam Advisor', email: 'adam@guc.edu.eg', role: 'advisor' }

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })

function mockFetch(...responses) {
  const fetchMock = vi.fn()
  responses.forEach((r) => fetchMock.mockImplementationOnce(() => r))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

// The header also shows the user's name, so look inside the page content only.
const inMain = () => within(screen.getByRole('main'))

const openProfile = () => userEvent.click(screen.getByRole('button', { name: 'My profile' }))

afterEach(() => vi.unstubAllGlobals())

describe('profile page', () => {
  it('shows a skeleton while loading, then the student fields', async () => {
    let resolve
    const pending = new Promise((r) => (resolve = r))
    const fetchMock = mockFetch(pending)
    const token = seedSession({ user: studentUser })
    render(<App />)
    await openProfile()

    expect(screen.getByRole('status')).toHaveTextContent('Loading your profile...')

    resolve(jsonResponse({ success: true, data: { profile: studentProfile } }))
    expect(await screen.findByText('58-1001')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    for (const label of ['Student ID', 'Student type', 'Major', 'Current semester', 'Academic standing', 'Advisor', 'Schedule status']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
    expect(screen.getByText('Dr. Nadia Farouk')).toBeInTheDocument()

    // The token identifies the user; no user id is sent.
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/users\/me$/)
    expect(options.headers.Authorization).toBe(`Bearer ${token}`)
  })

  it('shows only name, email and role for a non-student', async () => {
    mockFetch(jsonResponse({ success: true, data: { profile: advisorProfile } }))
    seedSession({ user: advisorUser })
    render(<App />)
    await openProfile()

    const main = inMain()
    expect(await main.findByText('Adam Advisor')).toBeInTheDocument()
    expect(main.getByText('GUC email')).toBeInTheDocument()
    expect(main.getByText('Advisor')).toBeInTheDocument() // the role badge
    expect(main.queryByText('Student ID')).not.toBeInTheDocument()
    expect(main.queryByText('Schedule status')).not.toBeInTheDocument()
  })

  it('shows an error with Try again, and recovers on retry', async () => {
    mockFetch(
      jsonResponse({ success: false, error: 'Something went wrong on our side. Please try again.' }, 500),
      jsonResponse({ success: true, data: { profile: advisorProfile } }),
    )
    seedSession({ user: advisorUser })
    render(<App />)
    await openProfile()

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await inMain().findByText('Adam Advisor')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('logs out with a notice when the server says the session is invalid', async () => {
    mockFetch(jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401))
    seedSession({ user: studentUser })
    render(<App />)
    await openProfile()

    const notice = await screen.findByText('Your session has expired. Please log in again.')
    expect(notice).toHaveClass('message-warning') // not the green "logged out" style
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument()
  })

  it('can go back to Home from the header', async () => {
    mockFetch(jsonResponse({ success: true, data: { profile: advisorProfile } }))
    seedSession({ user: advisorUser })
    render(<App />)
    await openProfile()
    await inMain().findByText('Adam Advisor')

    await userEvent.click(screen.getByRole('button', { name: 'Home' }))
    expect(screen.getByRole('heading', { name: /^Welcome,/ })).toBeInTheDocument()
  })
})
