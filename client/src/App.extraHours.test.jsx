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
  expect(screen.getByText('Total cost').closest('.request-cost-total')).toHaveTextContent('EGP 2,600.00')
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
  await userEvent.click(within(screen.getByRole('group', { name: 'Coordinator decision' })).getByRole('radio', { name: 'Approved', exact: true }))
  await userEvent.click(screen.getByRole('button', { name: 'More filters' }))
  await userEvent.click(within(screen.getByRole('group', { name: 'Requesting Advisor' })).getByRole('radio', { name: 'Dr Advisor', exact: true }))
  await userEvent.click(within(screen.getByRole('group', { name: 'Settlement option' })).getByRole('radio', { name: 'Pay Now', exact: true }))
  await userEvent.click(within(screen.getByRole('group', { name: 'Settlement status' })).getByRole('radio', { name: 'Paid', exact: true }))
  await userEvent.click(screen.getByRole('button', { name: 'Show results' }))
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
  await userEvent.click(screen.getByRole('button', { name: 'Search', exact: true }))
  expect(screen.getByRole('button', { name: 'Searching...' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'View request request-1' })).not.toBeInTheDocument()
  resolveSearch(response('Search temporarily unavailable.', 503))
  expect(await within(screen.getByRole('main')).findByRole('alert')).toHaveTextContent('Search temporarily unavailable.')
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
  await userEvent.click(within(screen.getByRole('region', { name: 'Add EGP 2,600.00 to your next installment?' }))
    .getByRole('button', { name: 'Add to next installment' }))
  expect(await screen.findByRole('heading', { name: 'Deferred-payment confirmation' })).toBeInTheDocument()
  expect(screen.getByText(/This is not a paid receipt/)).toHaveTextContent('NEXT-TEST')
})
it('displays insufficient funds and retains unpaid state', async () => {
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment' }, [response('Insufficient wallet balance.', 409)])
  await userEvent.click(screen.getByRole('button', { name: 'Pay EGP 2,600.00 from wallet' }))
  const confirm = screen.getByRole('region', { name: 'Pay EGP 2,600.00 from your wallet?' })
  await userEvent.click(within(confirm).getByRole('button', { name: 'Pay EGP 2,600.00' }))
  // The refusal shows inside the confirmation, which stays open so the student can cancel or retry.
  expect(await within(confirm).findByRole('alert')).toHaveTextContent('Insufficient wallet balance.')
  expect(within(screen.getByRole('main')).queryByRole('heading', { name: 'Payment confirmation' })).not.toBeInTheDocument()
})
it('hides wallet payment once hosted checkout has started and never collects card details', async () => {
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment' }, [response({ url: 'https://checkout.stripe.com/c/pay/test' })])
  await userEvent.click(screen.getByRole('button', { name: 'Pay by card' }))
  expect(await screen.findByRole('link', { name: 'Open secure card checkout' })).toHaveAttribute('href', 'https://checkout.stripe.com/c/pay/test')
  expect(screen.queryByRole('button', { name: 'Pay EGP 2,600.00 from wallet' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/card number|cvv|cvc|gateway password/i)).not.toBeInTheDocument()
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
  expect(screen.queryByText(/Total cost/)).not.toBeInTheDocument()
  expect(screen.queryByText('CSEN 301 — Algorithms')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Status and decision history' })).toBeInTheDocument()
  expect(screen.getByRole('listitem')).toHaveTextContent('Submitted')
})

// Req 93: retry a failed or cancelled gateway payment.
it.each(['Failed', 'Cancelled'])('offers a %s gateway payment retry and shows the new checkout link', async (settlementStatus) => {
  const terminal = { ...row, decision: 'Approved', settlementOption: 'Pay Now', settlementStatus }
  const retried = { ...terminal, settlementStatus: 'Awaiting Payment', gatewayStarted: true }
  const f = await open(studentUser, terminal, [response({ request: retried, url: 'https://checkout.stripe.com/c/pay/retry' }), listing(retried)])
  expect(screen.getByRole('region', { name: 'Retry gateway payment' })).toHaveTextContent(`was ${settlementStatus.toLowerCase()}. Nothing was charged`)
  await userEvent.click(screen.getByRole('button', { name: 'Retry gateway payment' }))
  expect(await screen.findByText('A new card checkout is ready. Open it to enter your card details.')).toBeInTheDocument()
  expect(f.mock.calls[1][0]).toMatch(/\/extra-hours\/request-1\/retry-gateway$/)
  expect(f.mock.calls[1][1].method).toBe('POST')
  expect(screen.getByRole('link', { name: 'Open secure card checkout' })).toHaveAttribute('href', 'https://checkout.stripe.com/c/pay/retry')
  expect(screen.queryByRole('button', { name: 'Retry gateway payment' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Pay EGP 2,600.00 from wallet' })).not.toBeInTheDocument()
})
it('warns when the retry closed the old checkout but could not open a new one', async () => {
  const failed = { ...row, decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Failed' }
  const awaiting = { ...failed, settlementStatus: 'Awaiting Payment', gatewayStarted: false }
  await open(studentUser, failed, [response({ request: awaiting, url: null, checkoutError: 'The sandbox gateway could not be reached.' }), listing(awaiting)])
  await userEvent.click(screen.getByRole('button', { name: 'Retry gateway payment' }))
  const notice = await screen.findByText(/a new checkout could not be opened: The sandbox gateway could not be reached\./)
  expect(notice).toHaveClass('message-warning')
  expect(screen.getByRole('button', { name: 'Pay by card' })).toBeInTheDocument()
})
it('reports a recovered earlier payment instead of a new checkout', async () => {
  const failed = { ...row, decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Failed' }
  const paid = { ...failed, settlementStatus: 'Paid', charge: { method: 'Gateway', status: 'Paid', amount: 2600, reference: 'pi_late', confirmedAt: '2026-11-09T12:00:00Z' } }
  await open(studentUser, failed, [response({ request: paid, url: null, recovered: true }), listing(paid)])
  await userEvent.click(screen.getByRole('button', { name: 'Retry gateway payment' }))
  expect(await screen.findByText(/Your earlier gateway payment went through/)).toHaveClass('message-success')
  expect(screen.queryByRole('link', { name: 'Open secure card checkout' })).not.toBeInTheDocument()
})
it.each([
  ['a Coordinator', coordinator, { settlementOption: 'Pay Now', settlementStatus: 'Failed' }],
  ['a student whose deferral was cancelled', studentUser, { settlementOption: 'Next Installment', settlementStatus: 'Cancelled',
    charge: { method: 'Next Installment', status: 'Cancelled', amount: 2600, reference: 'DEF-X', confirmedAt: '2026-11-09T12:00:00Z' } }],
  ['a student whose payment is awaiting', studentUser, { settlementOption: 'Pay Now', settlementStatus: 'Awaiting Payment' }],
])('does not offer a gateway retry to %s', async (_label, who, changes) => {
  await open(who, { ...row, decision: 'Approved', ...changes })
  expect(screen.queryByRole('button', { name: 'Retry gateway payment' })).not.toBeInTheDocument()
})

// Req 94: view and download a payment receipt or deferred-payment confirmation.
const paidRow = { ...row, decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Paid',
  charge: { method: 'Gateway', status: 'Paid', amount: 2600, reference: 'pi_test_receipt', confirmedAt: '2026-11-09T12:00:00Z' } }
const deferredRow = { ...row, decision: 'Approved', settlementOption: 'Next Installment', settlementStatus: 'Deferred to Next Installment',
  charge: { method: 'Next Installment', status: 'Outstanding', amount: 2600, reference: 'DEF-TEST', confirmedAt: '2026-11-09T12:00:00Z',
    installment: { reference: 'NEXT-TEST', dueDate: '2027-01-01' } } }
const receiptBase = { request: 'request-1', student: { fullName: 'Test Student', studentId: '58-TEST' }, currency: 'EGP',
  courses: [{ code: 'CSEN 301', name: 'Algorithms', hours: 1 }], requestedHours: 1, reversedAt: null }
it('shows a paid receipt with the payment method and transaction reference', async () => {
  const f = await open(studentUser, paidRow, [response({ receipt: { ...receiptBase, kind: 'payment_receipt', title: 'Payment receipt', status: 'Paid',
    notice: null, paymentMethod: 'Third-party payment gateway (sandbox)', transactionReference: 'pi_test_receipt', paidAt: '2026-11-09T12:00:00Z', amountPaid: 2600 } })])
  await userEvent.click(screen.getByRole('button', { name: 'View receipt' }))
  const doc = await screen.findByRole('article', { name: 'Payment receipt' })
  expect(f.mock.calls[1][0]).toMatch(/\/extra-hours\/request-1\/receipt$/)
  expect(doc).toHaveTextContent('Third-party payment gateway (sandbox)')
  expect(doc).toHaveTextContent('pi_test_receipt')
  expect(doc).toHaveTextContent('EGP 2,600.00')
  expect(within(doc).getByText('Paid')).toBeInTheDocument()
})
it('shows a deferred-payment confirmation that is clearly not a paid receipt', async () => {
  await open(studentUser, deferredRow, [response({ receipt: { ...receiptBase, kind: 'deferred_payment_confirmation', title: 'Deferred-payment confirmation',
    status: 'Outstanding', notice: 'This is not a payment receipt. The amount below has not been paid. It is due with the installment shown.',
    confirmationReference: 'DEF-TEST', confirmationDate: '2026-11-09T12:00:00Z', deferredAmount: 2600, amountDue: 2600,
    installment: { reference: 'NEXT-TEST', dueDate: '2027-01-01' } } })])
  expect(screen.queryByRole('button', { name: 'View receipt' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'View deferred-payment confirmation' }))
  const doc = await screen.findByRole('article', { name: 'Deferred-payment confirmation' })
  expect(doc).toHaveTextContent('Related installment')
  expect(doc).toHaveTextContent('NEXT-TEST')
  expect(doc).toHaveTextContent('Amount due')
  expect(doc).toHaveTextContent('Confirmation date')
  expect(doc).toHaveTextContent('Outstanding · not paid')
  expect(within(doc).getByText(/This is not a payment receipt/)).toHaveClass('message-warning')
  expect(doc).not.toHaveTextContent(/Payment receipt|Transaction reference|Payment method|Amount paid/)
})
it('downloads the document as a PDF file', async () => {
  const blob = new Blob(['%PDF-'], { type: 'application/pdf' })
  const f = await open(studentUser, deferredRow, [{ ok: true, status: 200, blob: async () => blob }])
  URL.createObjectURL = vi.fn(() => 'blob:receipt'); URL.revokeObjectURL = vi.fn()
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await userEvent.click(screen.getByRole('button', { name: 'Download confirmation (PDF)' }))
  await vi.waitFor(() => expect(click).toHaveBeenCalled())
  expect(f.mock.calls[1][0]).toMatch(/\/extra-hours\/request-1\/receipt\/pdf$/)
  expect(click.mock.instances[0].download).toBe('deferred-payment-confirmation-request-1.pdf')
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:receipt')
  click.mockRestore()
})
it('shows the server error when a receipt cannot be loaded', async () => {
  await open(studentUser, paidRow, [response('Request not found.', 404)])
  await userEvent.click(screen.getByRole('button', { name: 'View receipt' }))
  expect(await within(screen.getByRole('main')).findByRole('alert')).toHaveTextContent('Request not found.')
})
it('does not offer receipts to staff', async () => {
  await open(coordinator, paidRow)
  expect(screen.queryByRole('button', { name: 'View receipt' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Download receipt/ })).not.toBeInTheDocument()
})
it('Req 120: lets an Advisor request a financial reversal on a settled extra-hours charge', async () => {
  const updated = {
    ...paidRow,
    history: [...paidRow.history, { at: '2026-11-10T10:00:00Z', event: 'Reversal requested', note: 'Dropped course.' }],
  }
  const f = await open(advisorUser, paidRow, [response({ request: updated }), listing(updated)])
  expect(screen.getByRole('button', { name: 'Request financial reversal' })).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Reversal request reason'), 'Dropped course.')
  await userEvent.click(screen.getByRole('button', { name: 'Request financial reversal' }))
  expect(await screen.findByText('Financial reversal request sent to Coordinators.')).toBeInTheDocument()
  expect(f.mock.calls[1][0]).toMatch(/\/extra-hours\/request-1\/request-reversal$/)
  expect(JSON.parse(f.mock.calls[1][1].body)).toEqual({ reason: 'Dropped course.' })
})

it('discards staged drawer filters when closed without applying', async () => {
  seedSession({ user: coordinator }); const f = mock(listing()); render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  await screen.findByRole('button', { name: 'View request request-1' })
  await userEvent.click(screen.getByRole('button', { name: 'More filters', exact: true }))
  await userEvent.click(within(screen.getByRole('group', { name: 'Settlement status' })).getByRole('radio', { name: 'Paid', exact: true }))
  await userEvent.click(screen.getByRole('button', { name: 'Close filters' }))
  expect(f).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'More filters', exact: true })).toHaveFocus())
  await userEvent.click(screen.getByRole('button', { name: 'More filters', exact: true }))
  expect(within(screen.getByRole('group', { name: 'Settlement status' })).getByRole('radio', { name: 'All', exact: true })).toBeChecked()
})
it('removes one applied chip while retaining other filters and resets the collection', async () => {
  seedSession({ user: coordinator }); const f = mock(listing(), listing(), listing(), listing()); render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'Extra-hours requests' }))
  await screen.findByRole('button', { name: 'View request request-1' })
  await userEvent.click(within(screen.getByRole('group', { name: 'Coordinator decision' })).getByRole('radio', { name: 'Approved', exact: true }))
  await userEvent.click(screen.getByRole('button', { name: 'More filters', exact: true }))
  await userEvent.click(within(screen.getByRole('group', { name: 'Requesting Advisor' })).getByRole('radio', { name: 'Dr Advisor', exact: true }))
  await userEvent.click(within(screen.getByRole('group', { name: 'Settlement status' })).getByRole('radio', { name: 'Paid', exact: true }))
  await userEvent.click(screen.getByRole('button', { name: 'Show results' }))
  await screen.findByRole('button', { name: 'Remove Settlement status filter' })
  await userEvent.click(screen.getByRole('button', { name: 'Remove Settlement status filter' }))
  await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(3))
  expect(Object.fromEntries(new URL(f.mock.calls[2][0]).searchParams)).toEqual({ advisor: 'advisor-1', decision: 'Approved' })
  expect(screen.getByRole('button', { name: 'Remove Advisor filter' })).toBeInTheDocument()
  await screen.findByRole('button', { name: 'View request request-1' })
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters', exact: true }))
  await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(4))
  expect(new URL(f.mock.calls[3][0]).searchParams.size).toBe(0)
  expect(screen.getByLabelText('Student ID')).toHaveValue('')
  expect(within(screen.getByRole('group', { name: 'Coordinator decision' })).getByRole('radio', { name: 'All', exact: true })).toBeChecked()
})

it('Req88 shows every approved itemized field without Coordinator decision controls', async () => {
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment Choice', detailsAvailable: true })
  const main = within(screen.getByRole('main'))
  for (const name of ['Course', 'Type', 'Credit hours', 'Price per hour', 'Subtotal']) {
    expect(main.getByRole('columnheader', { name, exact: true })).toBeInTheDocument()
  }
  expect(main.getByText('CSEN 301 — Algorithms')).toBeInTheDocument()
  expect(main.getByText('CSEN 302 — Logic')).toBeInTheDocument()
  expect(main.getByText('Repeated course')).toBeInTheDocument()
  expect(main.getByText('New course')).toBeInTheDocument()
  expect(screen.getByRole('main')).toHaveTextContent('EGP 1,000.00')
  expect(screen.getByRole('main')).toHaveTextContent('EGP 800.00')
  expect(screen.getByRole('main')).toHaveTextContent('EGP 1,600.00')
  expect(screen.getByRole('main')).toHaveTextContent('EGP 2,600.00')
  expect(main.queryByRole('button', { name: 'Approve request' })).not.toBeInTheDocument()
  expect(main.queryByRole('button', { name: 'Reject request' })).not.toBeInTheDocument()
})

it('Req90 cancelling the installment confirmation does not confirm a choice', async () => {
  const f = await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment Choice', settlementOption: 'None' })
  await userEvent.click(screen.getByRole('button', { name: 'Confirm next installment', exact: true }))
  const confirmation = screen.getByRole('region', { name: 'Add EGP 2,600.00 to your next installment?' })
  await userEvent.click(within(confirmation).getByRole('button', { name: 'Cancel', exact: true }))
  expect(f).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Confirm Pay Now', exact: true })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Confirm next installment', exact: true })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Pay approved amount' })).not.toBeInTheDocument()
})

it('Req92 missing installment shows an inline error and preserves the confirmation without a success document', async () => {
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus: 'Awaiting Payment Choice' }, [response('No upcoming university installment is available.', 409)])
  await userEvent.click(screen.getByRole('button', { name: 'Confirm next installment' }))
  const confirm = screen.getByRole('region', { name: 'Add EGP 2,600.00 to your next installment?' })
  await userEvent.click(within(confirm).getByRole('button', { name: 'Add to next installment' }))
  expect(await within(confirm).findByRole('alert')).toHaveTextContent('No upcoming university installment is available.')
  expect(screen.queryByRole('heading', { name: 'Deferred-payment confirmation' })).not.toBeInTheDocument()
  expect(within(confirm).getByRole('button', { name: 'Cancel' })).toBeEnabled()
})

it('Req93 keeps retry available after a provider failure and shows the error without a false checkout', async () => {
  const failed = { ...row, decision: 'Approved', settlementOption: 'Pay Now', settlementStatus: 'Failed' }
  await open(studentUser, failed, [response('The previous checkout could not be closed.', 502)])
  await userEvent.click(screen.getByRole('button', { name: 'Retry gateway payment' }))
  expect(await screen.findByText('The previous checkout could not be closed.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Retry gateway payment' })).toBeEnabled()
  expect(screen.queryByRole('link', { name: 'Open secure card checkout' })).not.toBeInTheDocument()
  expect(screen.queryByText('A new card checkout is ready. Open it to enter your card details.')).not.toBeInTheDocument()
})

it.each(['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'])('Req95 renders %s history in order and keeps the Coordinator note as plain text', async settlementStatus => {
  const history = [
    { event: 'Submitted', at: '2026-11-01T09:00:00Z' },
    { event: 'Approved', settlementStatus: 'Awaiting Payment Choice', note: '<b>Reviewed eligibility</b>', at: '2026-11-01T10:00:00Z' },
    { event: settlementStatus, settlementStatus, note: 'Status recorded.', at: '2026-11-01T11:00:00Z' },
  ]
  await open(studentUser, { ...row, decision: 'Approved', settlementStatus, history })
  const events = screen.getAllByRole('listitem').filter(el => el.closest('.extra-hours-history'))
  expect(events).toHaveLength(3)
  expect(events[0]).toHaveTextContent('Submitted')
  expect(events[1]).toHaveTextContent('Approved · Awaiting Payment Choice · <b>Reviewed eligibility</b>')
  expect(events[1].querySelector('b')).toBeNull()
  expect(events[2]).toHaveTextContent(settlementStatus)
  expect(events.every(el => el.querySelector('time')?.getAttribute('datetime'))).toBe(true)
})

it('Req96 only offers withdrawal to the requesting Advisor while pending and updates history on success', async () => {
  const withdrawn = { ...row, decision: 'Withdrawn', history: [...row.history, { at: '2026-11-10T10:00:00Z', event: 'Withdrawn' }] }
  const f = await open(advisorUser, row, [response({ request: withdrawn }), listing(withdrawn)])
  await userEvent.click(screen.getByRole('button', { name: 'Withdraw request' }))
  expect(await screen.findByText('Request withdrawn before Coordinator approval.')).toBeInTheDocument()
  expect(f.mock.calls[1][0]).toMatch(/withdraw$/)
  expect(screen.queryByRole('button', { name: 'Withdraw request' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('listitem').filter(el => el.closest('.extra-hours-history')).at(-1)).toHaveTextContent('Withdrawn')
})
it.each([studentUser, coordinator])('Req96 hides withdrawal for non-Advisor role $role', async actor => {
  await open(actor, row)
  expect(screen.queryByRole('button', { name: 'Withdraw request' })).not.toBeInTheDocument()
})
