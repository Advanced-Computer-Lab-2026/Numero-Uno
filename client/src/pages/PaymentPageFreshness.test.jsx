import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../App'
import ExtraHoursPage from './ExtraHoursPage'
import WalletPage from './WalletPage'
import { seedSession, studentUser } from '../test/helpers'

const reply = (data, status = 200) => ({ ok: status < 400, status,
  json: async () => status < 400 ? { success: true, data } : { success: false, error: data } })
const pending = { id: 'fresh-1', student: { fullName: 'Mazen Adel', studentId: '58-1001' },
  advisor: { fullName: 'Dr. Heba Samir' }, submittedAt: '2026-11-27T10:00:00Z',
  requestedHours: 4, totalCost: 3200, totalHours: 31, allowance: 28, maximumHours: 31,
  eligible: true, issues: [], decision: 'Approved', settlementOption: 'None',
  settlementStatus: 'Awaiting Payment Choice',
  lines: [{ course: 'c1', code: 'CSEN 703', name: 'Algorithms', hours: 4, repeated: false, pricePerHour: 800, subtotal: 3200 }],
  history: [{ at: '2026-11-27T10:00:00Z', event: 'Approved' }] }
const paid = { ...pending, settlementOption: 'Pay Now', settlementStatus: 'Paid',
  history: [...pending.history, { at: '2026-11-27T11:00:00Z', event: 'Paid' }] }
const list = (rows = [pending]) => ({ requests: rows, advisors: [], paymentHistory: [], nextInstallment: null })
const props = () => ({ token: 'token', user: studentUser, onSessionExpired: vi.fn() })
const wallet = balance => ({ balance, currency: 'EGP', transactions: [] })
afterEach(() => vi.unstubAllGlobals())

it.each(['breadcrumb', 'browser back', 'menu'])('refreshes the wallet when returning by %s', async destination => {
  let balance = 10000
  vi.stubGlobal('fetch', vi.fn(async url => reply(url.includes('/extra-hours?') ? list([]) : wallet(balance))))
  seedSession()
  window.history.replaceState(null, '', '/#/wallet')
  render(<App />)
  const user = userEvent.setup()
  await screen.findByText('EGP 10,000.00')
  await user.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  await screen.findByText('No extra-hours requests match.')
  balance = 6800
  if (destination === 'breadcrumb') await user.click(within(document.querySelector('.app-breadcrumb')).getByRole('button', { name: 'My wallet' }))
  else if (destination === 'menu') await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'My wallet' }))
  else await act(async () => { window.location.hash = '/wallet'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
  expect(await screen.findByText('EGP 6,800.00')).toBeInTheDocument()
})

it('refreshes open request details even when the request disappeared from the current list', async () => {
  let refreshed = false
  vi.stubGlobal('fetch', vi.fn(async url => reply(url.includes('/extra-hours?')
    ? list(refreshed ? [] : [pending]) : { request: paid })))
  const p = props()
  const { rerender } = render(<ExtraHoursPage {...p} />)
  await userEvent.click(await screen.findByRole('button', { name: 'View request fresh-1' }))
  rerender(<ExtraHoursPage {...p} active={false} />)
  refreshed = true
  rerender(<ExtraHoursPage {...p} active />)
  expect(await screen.findByText('Paid', { selector: '.badge' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Confirm Pay Now' })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: /submitted/ })).toBeInTheDocument()
})

it('blocks stale financial controls during revalidation and after failure, and allows retry', async () => {
  let calls = 0
  let finish
  vi.stubGlobal('fetch', vi.fn(() => {
    calls += 1
    if (calls === 2) return new Promise(resolve => { finish = resolve })
    return Promise.resolve(reply(list(calls > 2 ? [paid] : [pending])))
  }))
  const p = props()
  const { rerender } = render(<ExtraHoursPage {...p} />)
  await userEvent.click(await screen.findByRole('button', { name: 'View request fresh-1' }))
  rerender(<ExtraHoursPage {...p} active={false} />)
  rerender(<ExtraHoursPage {...p} active />)
  await waitFor(() => expect(calls).toBe(2))
  expect(screen.getByRole('button', { name: 'Confirm Pay Now' })).toBeDisabled()
  await act(async () => finish(reply('Temporarily offline', 503)))
  expect(await screen.findByText('Temporarily offline')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Confirm Pay Now' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Paid', { selector: '.badge' })).toBeInTheDocument()
})

it('ignores a late request-list response from a page that was hidden again', async () => {
  let calls = 0
  let finishOld
  vi.stubGlobal('fetch', vi.fn(() => {
    calls += 1
    if (calls === 2) return new Promise(resolve => { finishOld = resolve })
    return Promise.resolve(reply(list(calls > 2 ? [paid] : [pending])))
  }))
  const p = props()
  const { rerender } = render(<ExtraHoursPage {...p} />)
  await userEvent.click(await screen.findByRole('button', { name: 'View request fresh-1' }))
  rerender(<ExtraHoursPage {...p} active={false} />)
  rerender(<ExtraHoursPage {...p} active />)
  await waitFor(() => expect(calls).toBe(2))
  rerender(<ExtraHoursPage {...p} active={false} />)
  rerender(<ExtraHoursPage {...p} active />)
  await screen.findByText('Paid', { selector: '.badge' })
  await act(async () => finishOld(reply(list())))
  expect(screen.getByText('Paid', { selector: '.badge' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Confirm Pay Now' })).not.toBeInTheDocument()
})

it('refreshes wallet transactions too, and ignores an older late balance', async () => {
  let calls = 0
  let finishOld
  vi.stubGlobal('fetch', vi.fn(() => {
    calls += 1
    if (calls === 2) return new Promise(resolve => { finishOld = resolve })
    return Promise.resolve(reply(calls > 2 ? { ...wallet(6800), transactions: [{ id: 't1', type: 'payment_debit', amount: 3200,
      balanceAfter: 6800, reference: { kind: 'payment', id: 'PAY-NEW' }, createdAt: '2026-11-27T11:00:00Z' }] } : wallet(10000)))
  }))
  const p = props()
  const { rerender } = render(<WalletPage {...p} />)
  await screen.findByText('EGP 10,000.00')
  rerender(<WalletPage {...p} active={false} />)
  rerender(<WalletPage {...p} active />)
  await waitFor(() => expect(calls).toBe(2))
  rerender(<WalletPage {...p} active={false} />)
  rerender(<WalletPage {...p} active />)
  await screen.findByText('Payment PAY-NEW')
  await act(async () => finishOld(reply(wallet(10000))))
  expect(screen.getByText('EGP 6,800.00', { selector: '.wallet-balance-value' })).toBeInTheDocument()
  expect(screen.getByText('Payment PAY-NEW')).toBeInTheDocument()
})

it('shows a failed wallet refresh explicitly and recovers on retry', async () => {
  let calls = 0
  vi.stubGlobal('fetch', vi.fn(async () => {
    calls += 1
    return calls === 2 ? reply('Wallet unavailable', 503) : reply(wallet(calls > 2 ? 6800 : 10000))
  }))
  const p = props()
  const { rerender } = render(<WalletPage {...p} />)
  await screen.findByText('EGP 10,000.00')
  rerender(<WalletPage {...p} active={false} />)
  rerender(<WalletPage {...p} active />)
  await screen.findByText('Wallet unavailable')
  expect(screen.queryByText('EGP 10,000.00')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('EGP 6,800.00')).toBeInTheDocument()
})

it('preserves a Coordinator filter and unfinished response note when restoring the detail view', async () => {
  const row = { ...pending, decision: 'Pending', settlementStatus: 'Not Applicable' }
  const fetchMock = vi.fn(async () => reply(list([row])))
  vi.stubGlobal('fetch', fetchMock)
  const p = { ...props(), user: { ...studentUser, role: 'coordinator' } }
  const { rerender } = render(<ExtraHoursPage {...p} />)
  const user = userEvent.setup()
  await screen.findByRole('button', { name: 'View request fresh-1' })
  await user.click(within(screen.getByRole('group', { name: 'Coordinator decision' })).getByRole('radio', { name: 'Pending', exact: true }))
  await user.click(screen.getByRole('button', { name: 'Search', exact: true }))
  await user.click(await screen.findByRole('button', { name: 'View request fresh-1' }))
  await user.type(screen.getByLabelText('Response note', { selector: 'textarea' }), 'Still reviewing prerequisites')
  const callsBefore = fetchMock.mock.calls.length
  rerender(<ExtraHoursPage {...p} active={false} />)
  rerender(<ExtraHoursPage {...p} active />)
  await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore))
  expect(screen.getByLabelText('Response note', { selector: 'textarea' })).toHaveValue('Still reviewing prerequisites')
  expect(fetchMock.mock.calls.at(-1)[0]).toContain('decision=Pending')
  expect(screen.getByRole('heading', { name: /submitted/ })).toBeInTheDocument()
})

it('removes an open detail view if the server no longer permits access', async () => {
  let refreshed = false
  vi.stubGlobal('fetch', vi.fn(async url => url.includes('/extra-hours?')
    ? reply(list(refreshed ? [] : [pending])) : reply('Request not found.', 404)))
  const p = props()
  const { rerender } = render(<ExtraHoursPage {...p} />)
  await userEvent.click(await screen.findByRole('button', { name: 'View request fresh-1' }))
  rerender(<ExtraHoursPage {...p} active={false} />)
  refreshed = true
  rerender(<ExtraHoursPage {...p} active />)
  await screen.findByText('Request not found.')
  expect(screen.queryByRole('heading', { name: /submitted/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Confirm Pay Now' })).not.toBeInTheDocument()
})

it.each(['success', 'failure'])('a late action %s does not replace another open request', async outcome => {
  let finishAction
  const second = { ...pending, id: 'fresh-2', student: { fullName: 'Hana Fawzy', studentId: '58-1002' } }
  vi.stubGlobal('fetch', vi.fn((url, options = {}) => options.method === 'POST'
    ? new Promise(resolve => { finishAction = resolve }) : Promise.resolve(reply(list([pending, second])))))
  render(<ExtraHoursPage {...props()} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'View request fresh-1' }))
  await user.click(screen.getByRole('button', { name: 'Confirm Pay Now' }))
  await user.click(screen.getByRole('button', { name: 'Back to requests' }))
  await user.click(screen.getByRole('button', { name: 'View request fresh-2' }))
  await act(async () => finishAction(outcome === 'success' ? reply({ request: paid }) : reply('Old request changed', 409)))
  expect(screen.getByText('Hana Fawzy · 58-1002')).toBeInTheDocument()
  expect(screen.queryByText('Old request changed')).not.toBeInTheDocument()
  expect(screen.queryByText('Pay Now confirmed. Choose a payment method.')).not.toBeInTheDocument()
})
