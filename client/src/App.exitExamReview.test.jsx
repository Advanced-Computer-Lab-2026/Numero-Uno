import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })

const pending = {
  id: 'r1', status: 'pending', reason: 'Not offered before graduation.', createdAt: '2026-11-27T19:27:00Z',
  student: { id: 's1', fullName: 'Salma Wael', studentId: '60-8301' },
  course: { id: 'c1', code: 'CSEN 1001', name: 'Computer and Network Security', creditHours: 4 },
  requestedBy: { fullName: 'Dr. Nadia Farouk', email: 'nadia.farouk@guc.edu.eg' }, response: null,
}

function mockApi() {
  let decided = false
  return vi.fn(async (url, options = {}) => {
    if (url.includes('/exit-exam-requests/r1/decision')) {
      decided = true
      return response({ success: true, data: { request: { ...pending, status: 'approved', response: { note: 'OK' } } } })
    }
    if (url.includes('/exit-exam-requests')) {
      return response({ success: true, data: { requests: decided ? [] : [pending] } })
    }
    return response({ success: false, message: `Unexpected ${options.method ?? 'GET'} ${url}` }, 404)
  })
}

describe('Req 109: Coordinator reviews an exit-exam request in a popup', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('opens the review, needs a note, approves and closes with a confirmation', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi()
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: coordinator })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Exit-exam requests' }))
    await user.click(await screen.findByRole('button', { name: 'Review the exit-exam request for Salma Wael' }))

    const dialog = await screen.findByRole('dialog', { name: 'Salma Wael' })
    expect(within(dialog).getByText('CSEN 1001')).toBeInTheDocument()
    expect(within(dialog).getByText('4 credit hours')).toBeInTheDocument()
    expect(within(dialog).getByText('Not offered before graduation.')).toBeInTheDocument()
    expect(within(dialog).getByText('Pending', { selector: '.badge' })).toBeInTheDocument()

    const calls = fetchMock.mock.calls.length
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }))
    expect(within(dialog).getByText('Write a response note for the Advisor and the student.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.length).toBe(calls)

    await user.type(within(dialog).getByLabelText('Response note'), 'Eligibility confirmed.')
    expect(within(dialog).getByText('22 / 1000')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }))

    const [url, options] = fetchMock.mock.calls.find(([u]) => u.includes('/decision'))
    expect(url).toMatch(/\/exit-exam-requests\/r1\/decision$/)
    expect(JSON.parse(options.body)).toEqual({ decision: 'approve', note: 'Eligibility confirmed.' })
    expect(await screen.findByText('CSEN 1001 exit-exam request for Salma Wael was approved.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the review without deciding', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockApi())
    seedSession({ user: coordinator })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Exit-exam requests' }))
    await user.click(await screen.findByRole('button', { name: 'Review the exit-exam request for Salma Wael' }))
    const dialog = await screen.findByRole('dialog', { name: 'Salma Wael' })

    await user.click(within(dialog).getByRole('button', { name: 'Close review' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
