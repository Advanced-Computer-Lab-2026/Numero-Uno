import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

const adminUser = {
  id: 'admin-1',
  fullName: 'Mona Admin',
  email: 'mona@guc.edu.eg',
  role: 'administrator',
}

const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data })

const accounts = [
  { id: 'admin-1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator', isActive: true },
  { id: 'student-1', fullName: 'Amina Student', email: 'amina@student.guc.edu.eg', role: 'advising_student', isActive: true },
]

describe('administrator account management', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows account status and updates the changed row after a deactivation', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn()
    fetchMock.mockResolvedValueOnce(response({ success: true, data: { users: accounts } }))
    fetchMock.mockResolvedValueOnce(response({ success: true, data: { user: { ...accounts[1], isActive: false } } }))
    vi.stubGlobal('fetch', fetchMock)
    seedSession({ user: adminUser })

    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Account management' }))

    expect(await screen.findByRole('heading', { name: 'Account management' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Amina Student.*Active.*Deactivate/i })).toBeInTheDocument()
    // The signed-in administrator can't deactivate their own account.
    const ownRow = screen.getByRole('row', { name: /Mona Admin/ })
    expect(within(ownRow).queryByRole('button')).not.toBeInTheDocument()
    expect(within(ownRow).getByText('Your account')).toBeInTheDocument()

    const aminaRow = screen.getByRole('row', { name: /Amina Student.*Active.*Deactivate/i })
    await user.click(within(aminaRow).getByRole('button', { name: 'Deactivate' }))
    // Deactivation is confirmed first: nothing is sent until the confirming button is pressed.
    const confirm = screen.getByRole('region', { name: "Deactivate Amina Student's account?" })
    expect(confirm).toHaveFocus()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await user.click(within(confirm).getByRole('button', { name: 'Deactivate account' }))

    expect(await screen.findByText("Amina Student's account was deactivated.")).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Amina Student.*Inactive.*Activate/i })).toBeInTheDocument()
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/users\/student-1\/active$/)
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ isActive: false }) })
  })

  it('does not show the account-management navigation item to a non-administrator', () => {
    seedSession()
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Account management' })).not.toBeInTheDocument()
  })
})
