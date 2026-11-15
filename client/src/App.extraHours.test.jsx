import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession, studentUser, advisorUser } from './test/helpers'

const coordinator = { ...advisorUser, role: 'coordinator' }
const row = {
  id: 'request-1', student: { fullName: 'Test Student', studentId: '58-TEST' }, advisor: { fullName: 'Dr Advisor', id: 'advisor-1' },
  submittedAt: '2026-11-09T10:00:00Z', requestedHours: 3, totalCost: 2600, totalHours: 7, allowance: 4, maximumHours: 7,
  eligible: true, issues: [], decision: 'Pending', settlementOption: 'None', settlementStatus: 'Not Applicable',
  lines: [{ course: 'c1', code: 'CSEN 301', name: 'Algorithms', hours: 1, repeated: true, pricePerHour: 1000, subtotal: 1000 },
    { course: 'c2', code: 'CSEN 302', name: 'Logic', hours: 2, repeated: false, pricePerHour: 800, subtotal: 1600 }],
  history: [{ at: '2026-11-09T10:00:00Z', event: 'Submitted' }],
}
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => status < 400 ? { success: true, data } : { success: false, error: data } })
const listing = (r = row) => response({ requests: [r], advisors: [{ id: 'advisor-1', fullName: 'Dr Advisor' }] })
const mock = (...responses) => {
  const f = vi.fn()
  responses.forEach((r) => f.mockResolvedValueOnce(r))
  vi.stubGlobal('fetch', f)
  return f
}
async function open(role, r = row, extra = []) {
  seedSession({ user: role })
  const f = mock(listing(r), ...extra)
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests', exact: true }))
  await userEvent.click(await screen.findByRole('button', { name: 'View request request-1' }))
  return f
}
afterEach(() => vi.unstubAllGlobals())

it.each(['administrator', 'normal_student'])('does not expose the extra-hours navigation to %s', (role) => {
  seedSession({ user: { ...studentUser, role } }); render(<App />)
  expect(screen.queryByRole('button', { name: 'Extra-hours requests' })).not.toBeInTheDocument()
})
it('renders all itemized costs and requires a Coordinator response note before approval', async () => {
  const approved = { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment Choice', responseNote: 'Checked.' }
  const f = await open(coordinator, row, [response({ request: approved }), listing(approved)])
  expect(screen.getByText('EGP 800.00')).toBeInTheDocument()
  expect(screen.getByText('Total cost: EGP 2,600.00')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Approve request' })).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Response note', { selector: 'textarea' }), 'Checked.')
  await userEvent.click(screen.getByRole('button', { name: 'Approve request' }))
  expect(await screen.findByText('Request approved. Awaiting the student’s payment choice.')).toBeInTheDocument()
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ decision: 'Approved', note: 'Checked.' })
})
it('combines the Coordinator search and all four filters in the API query', async () => {
  seedSession({ user: coordinator }); const f = mock(listing(), response({ requests: [], advisors: [] })); render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  await screen.findByRole('button', { name: 'View request request-1' })
  await userEvent.type(screen.getByLabelText('Student ID'), '58-TEST')
  await userEvent.selectOptions(screen.getByLabelText('Requesting Advisor'), 'advisor-1')
  await userEvent.selectOptions(screen.getByLabelText('Coordinator decision'), 'Approved')
  await userEvent.selectOptions(screen.getByLabelText('Settlement option'), 'Pay Now')
  await userEvent.selectOptions(screen.getByLabelText('Settlement status'), 'Paid')
  await userEvent.click(screen.getByRole('button', { name: 'Search and filter' }))
  expect(await screen.findByText('No extra-hours requests match.')).toBeInTheDocument()
  const url = new URL(f.mock.calls[1][0])
  expect(Object.fromEntries(url.searchParams)).toEqual({ studentId: '58-TEST', advisor: 'advisor-1', decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Paid' })
})
it('allows only the Advisor pending-request withdrawal action', async () => {
  await open(advisorUser)
  expect(screen.getByRole('button', { name: 'Withdraw request' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument()
})
it('hides stale results while searching and after a failed search', async () => {
  seedSession({ user: coordinator })
  let resolveSearch
  const f = vi.fn().mockResolvedValueOnce(listing()).mockImplementationOnce(() => new Promise((resolve) => { resolveSearch = resolve }))
  vi.stubGlobal('fetch', f)
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  await screen.findByRole('button', { name: 'View request request-1' })
  await userEvent.type(screen.getByLabelText('Student ID'), 'TEST-NOT-FOUND')
  await userEvent.click(screen.getByRole('button', { name: 'Search and filter' }))
  expect(screen.getByRole('button', { name: 'Searching...' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'View request request-1' })).not.toBeInTheDocument()
  resolveSearch(response('Search temporarily unavailable.', 503))
  expect(await screen.findByRole('alert')).toHaveTextContent('Search temporarily unavailable.')
  expect(screen.queryByRole('button', { name: 'View request request-1' })).not.toBeInTheDocument()
})
it('does not show withdrawal after a decision', async () => {
  await open(advisorUser, { ...row, decision: 'Approved' })
  expect(screen.queryByRole('button', { name: 'Withdraw request' })).not.toBeInTheDocument()
})
it('makes the student explicitly confirm deferral and labels it as outstanding, not paid', async () => {
  const approved = { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment Choice' }
  const deferred = { ...approved, settlementStatus: 'Deferred to Next Installment', charge: { method: 'Next Installment', status: 'Outstanding', amount: 2600,
    reference: 'DEF-TEST', confirmedAt: '2026-11-09T12:00:00Z', installment: { reference: 'NEXT-TEST', dueDate: '2027-01-01' } } }
  await open(studentUser, approved, [response({ request: deferred }), listing(deferred)])
  expect(screen.queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Confirm next installment' }))
  expect(await screen.findByRole('heading', { name: 'Deferred-payment confirmation' })).toBeInTheDocument()
  expect(screen.getByText(/This is not a paid receipt/)).toHaveTextContent('NEXT-TEST')
})
it('displays insufficient funds and retains unpaid state', async () => {
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment' }, [response('Insufficient wallet balance.', 409)])
  await userEvent.click(screen.getByRole('button', { name: 'Pay EGP 2,600.00 from wallet' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Insufficient wallet balance.')
  expect(within(screen.getByRole('main')).queryByRole('heading', { name: 'Payment confirmation' })).not.toBeInTheDocument()
})
it('hides wallet payment once hosted checkout has started and never collects card details', async () => {
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment' }, [response({ url: 'https://checkout.stripe.com/c/pay/test' })])
  await userEvent.click(screen.getByRole('button', { name: 'Use sandbox gateway' }))
  expect(await screen.findByRole('link', { name: 'Open secure sandbox checkout' })).toHaveAttribute('href', 'https://checkout.stripe.com/c/pay/test')
  expect(screen.queryByRole('button', { name: 'Pay EGP 2,600.00 from wallet' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/card number|cvv/i)).not.toBeInTheDocument()
})
it('shows the next installment with deferred charges included in its amount due', async () => {
  seedSession({ user: studentUser })
  mock(response({ requests: [], advisors: [], nextInstallment: { reference: 'NEXT-1', dueDate: '2027-01-01',
    baseAmount: 10000, extraHoursAmount: 2600, totalAmountDue: 12600,
    charges: [{ reference: 'DEF-1', amount: 2600, status: 'Outstanding' }] } }))
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  const installment = await screen.findByRole('region', { name: 'Next university installment' })
  expect(installment).toHaveTextContent('EGP 12,600.00')
  expect(installment).toHaveTextContent('DEF-1')
  expect(installment).toHaveTextContent('Outstanding')
})
it.each(['Failed', 'Cancelled'])('displays a %s gateway result as a warning without a false success message', async (settlementStatus) => {
  const terminal = { ...row, decision: 'Approved', settlementStatus }
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment' }, [response({ request: terminal }), listing(terminal)])
  await userEvent.click(screen.getByRole('button', { name: 'Check gateway payment' }))
  const notice = await screen.findByText(`Gateway payment ${settlementStatus.toLowerCase()}. No charge or hours were activated.`)
  expect(notice).toHaveClass('message-warning')
  expect(screen.queryByText('Gateway payment verified. Approved hours are active.')).not.toBeInTheDocument()
})
it('shows only status and history to a student before approval, without unapproved prices', async () => {
  await open(studentUser, { ...row, decision: 'Pending', detailsAvailable: false, totalCost: null, requestedHours: null, lines: [] })
  expect(screen.getByText(/Course and pricing details are available after Coordinator approval/)).toBeInTheDocument()
  expect(screen.queryByText(/Total cost:/)).not.toBeInTheDocument()
  expect(screen.queryByText('CSEN 301 — Algorithms')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Status and decision history' })).toBeInTheDocument()
  expect(screen.getByRole('listitem')).toHaveTextContent('Submitted')
})
