import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession, studentUser } from './test/helpers'

const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })
const course = { id: 'c1', code: 'CSEN 1001', name: 'Computer and Network Security', creditHours: 4 }
const advisor = { fullName: 'Dr. Nadia Farouk' }
const coordinator = { fullName: 'Dr. Tarek Zaki' }

const approved = {
  id: 'r3', status: 'approved', course, requestedBy: advisor, reason: 'Not offered before graduation.',
  createdAt: '2026-11-27T19:27:00Z',
  response: { note: 'Eligibility confirmed.', decidedBy: coordinator, decidedAt: '2026-11-27T19:50:00Z' },
}
const rejected = {
  ...approved, id: 'r2', status: 'rejected', reason: 'First request.', createdAt: '2026-11-20T10:00:00Z',
  response: { note: 'Place it in Spring.', decidedBy: coordinator, decidedAt: '2026-11-21T10:00:00Z' },
}
const pending = { ...approved, id: 'r1', status: 'pending', response: null }

function stub(requests) {
  vi.stubGlobal('fetch', vi.fn(async (url) => (url.includes('/exit-exam-requests/mine')
    ? response({ success: true, data: { requests } })
    : response({ success: false, message: 'Not found' }, 404))))
}

async function openPage() {
  const user = userEvent.setup()
  seedSession({ user: studentUser })
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'My exit exam' }))
}

describe('Req 115: an Advising Student sees their exit-exam requests', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('tracks the request: course, progress, outcome, and who wrote what, each once', async () => {
    stub([approved, rejected])
    await openPage()

    const [latest, older] = await screen.findAllByRole('region', { name: 'Exit-exam request for CSEN 1001' })
    expect(within(latest).getByRole('heading', { level: 2 })).toHaveTextContent('CSEN 1001 · Computer and Network Security')
    expect(within(latest).getByText('4 credit hours')).toBeInTheDocument()

    const progress = within(latest).getByRole('list', { name: 'Request progress' })
    expect(within(progress).getAllByRole('listitem').map((step) => step.textContent)).toEqual([
      expect.stringMatching(/^Requested/), 'Under review', expect.stringMatching(/^Approved/),
    ])
    expect(within(latest).getAllByText('Approved')).toHaveLength(1)
    expect(within(latest).getByText('The course can be covered by an exit exam in your graduation plan.')).toBeInTheDocument()

    expect(within(latest).getByText('Dr. Nadia Farouk')).toBeInTheDocument()
    expect(within(latest).getByText('Not offered before graduation.')).toBeInTheDocument()
    expect(within(latest).getByText('Dr. Tarek Zaki')).toBeInTheDocument()
    expect(within(latest).getByText('Eligibility confirmed.')).toBeInTheDocument()

    expect(screen.getByRole('heading', { name: 'Earlier requests' })).toBeInTheDocument()
    expect(within(older).getByText('Rejected', { selector: '.badge' })).toHaveClass('badge-error')
    expect(within(older).getByText('Place it in Spring.')).toBeInTheDocument()
  })

  it('shows a pending request as under review, with no decision yet', async () => {
    stub([pending])
    await openPage()

    const card = await screen.findByRole('region', { name: 'Exit-exam request for CSEN 1001' })
    const progress = within(card).getByRole('list', { name: 'Request progress' })
    const current = within(progress).getAllByRole('listitem').find((step) => step.getAttribute('aria-current') === 'step')
    expect(current).toHaveTextContent('Under review')
    expect(within(progress).getByText('Decision')).toBeInTheDocument()
    expect(within(card).getByText('Not decided yet')).toBeInTheDocument()
    expect(within(card).getByText('You will be notified as soon as the Coordinator decides.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Earlier requests' })).not.toBeInTheDocument()
  })

  it('says so when no exit exam has been requested', async () => {
    stub([])
    await openPage()
    expect(await screen.findByText('No exit exam has been requested for you.')).toBeInTheDocument()
  })
})
