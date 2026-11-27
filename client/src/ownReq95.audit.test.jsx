import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'
afterEach(() => vi.unstubAllGlobals())
it('Req95 shows a payment completed in another session after returning by breadcrumb', async () => {
  let paid = false
  const row = () => ({ id: 'probe-1', student: { fullName: 'Mazen Adel', studentId: '58-1001' }, advisor: { fullName: 'Dr Heba Samir' },
    submittedAt: '2026-11-27T10:00:00Z', requestedHours: 2, totalCost: 1600, totalHours: 30, allowance: 28, maximumHours: 31,
    eligible: true, issues: [], decision: 'Approved', settlementOption: paid ? 'Pay Now' : 'None', settlementStatus: paid ? 'Paid' : 'Awaiting Payment Choice',
    lines: [{ course: 'c1', code: 'CSEN 703', name: 'Algorithms', hours: 2, repeated: false, pricePerHour: 800, subtotal: 1600 }],
    history: [{ at: '2026-11-27T10:00:00Z', event: paid ? 'Paid' : 'Approved' }] })
  const fetchMock = vi.fn(async url => ({ ok: true, json: async () => ({ success: true, data: url.includes('/extra-hours?')
    ? { requests: [row()], advisors: [], paymentHistory: [], nextInstallment: null }
    : { balance: 0, currency: 'EGP', transactions: [] } }) }))
  vi.stubGlobal('fetch', fetchMock)
  seedSession()
  window.history.replaceState(null, '', '/#/extra-hours')
  render(<App />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'View request probe-1' }))
  expect(screen.getByRole('button', { name: 'Confirm Pay Now' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'My wallet' }))
  await screen.findByRole('heading', { name: 'My wallet' })
  paid = true
  await user.click(within(document.querySelector('.app-breadcrumb')).getByRole('button', { name: 'Extra-hours requests' }))
  expect(await screen.findByText('Paid', { selector: '.badge' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Confirm Pay Now' })).not.toBeInTheDocument()
})
