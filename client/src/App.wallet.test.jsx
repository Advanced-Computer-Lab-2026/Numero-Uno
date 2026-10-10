import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession, studentUser } from './test/helpers'

const refund = {
  id: 't1',
  type: 'refund_credit',
  amount: 1500,
  balanceAfter: 1500,
  reference: { kind: 'extra_hours_request', id: 'EHR-1001' },
  description: 'Refund for cancelled extra-hours request',
  createdAt: '2026-10-01T10:00:00.000Z',
}
const payment = {
  id: 't2',
  type: 'payment_debit',
  amount: 600,
  balanceAfter: 900,
  reference: { kind: 'payment', id: 'PAY-2001' },
  description: '',
  createdAt: '2026-10-05T10:00:00.000Z',
}

const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
const walletResponse = (balance, transactions) =>
  jsonResponse({ success: true, data: { balance, currency: 'EGP', transactions } })

function mockFetch(...responses) {
  const fetchMock = vi.fn()
  responses.forEach((r) => fetchMock.mockImplementationOnce(() => r))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const inMain = () => within(screen.getByRole('main'))
const openWallet = () => userEvent.click(screen.getByRole('button', { name: 'My wallet' }))

afterEach(() => vi.unstubAllGlobals())

describe('wallet page (Req 89)', () => {
  it('is only linked in the header for advising students', () => {
    seedSession({ user: advisorUser })
    render(<App />)
    expect(screen.queryByRole('button', { name: 'My wallet' })).not.toBeInTheDocument()
  })

  it('shows a loading state, then the balance and each transaction with amount, date, reference and resulting balance', async () => {
    let resolve
    const fetchMock = mockFetch(new Promise((r) => (resolve = r)))
    const token = seedSession({ user: studentUser })
    render(<App />)
    await openWallet()

    expect(screen.getByText('Loading your wallet...')).toBeInTheDocument()
    resolve(walletResponse(900, [payment, refund]))

    expect(await inMain().findByText('EGP 900.00', { selector: '.wallet-balance-value' })).toBeInTheDocument()
    const rows = inMain().getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)

    const debit = within(rows[0])
    expect(debit.getByText('Payment debit')).toBeInTheDocument()
    expect(debit.getByText('Payment PAY-2001')).toBeInTheDocument()
    expect(rows[0]).toHaveTextContent('−EGP 600.00')
    expect(rows[0]).toHaveTextContent('EGP 900.00')

    const credit = within(rows[1])
    expect(credit.getByText('Refund credit')).toBeInTheDocument()
    expect(credit.getByText('Extra-hours request EHR-1001')).toBeInTheDocument()
    expect(credit.getByText('Refund for cancelled extra-hours request')).toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('+EGP 1,500.00')
    expect(credit.getByText((_, el) => el?.tagName === 'TIME' && el.getAttribute('datetime') === refund.createdAt)).toBeInTheDocument()

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/wallet$/)
    expect(options.headers.Authorization).toBe(`Bearer ${token}`)
  })

  it('shows a zero balance and an info message when there is no history', async () => {
    mockFetch(walletResponse(0, []))
    seedSession({ user: studentUser })
    render(<App />)
    await openWallet()

    expect(await inMain().findByText('EGP 0.00')).toBeInTheDocument()
    expect(inMain().getByText(/You have no wallet transactions yet/)).toBeInTheDocument()
    expect(inMain().queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows an error with Try again, and recovers on retry', async () => {
    mockFetch(
      jsonResponse({ success: false, error: 'Something went wrong on our side. Please try again.' }, 500),
      walletResponse(1500, [refund]),
    )
    seedSession({ user: studentUser })
    render(<App />)
    await openWallet()

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await inMain().findByText('Extra-hours request EHR-1001')).toBeInTheDocument()
  })

  it('logs out when the session is no longer valid', async () => {
    mockFetch(jsonResponse({ success: false, error: 'Your session has expired. Please log in again.' }, 401))
    seedSession({ user: studentUser })
    render(<App />)
    await openWallet()

    expect(await screen.findByText('Your session has expired. Please log in again.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'My wallet' })).not.toBeInTheDocument()
  })
})
