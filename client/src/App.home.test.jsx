import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession, studentUser } from './test/helpers'

// The first screens after login: Home's role-based "Start here" cards and the sidebar's labelled sections.

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const administrator = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }

const shortcuts = () => within(screen.getByRole('region', { name: 'Start here' }))

afterEach(() => vi.unstubAllGlobals())

it("explains the role on Home and offers that role's most-used pages with what each is for", () => {
  seedSession({ user: coordinator })
  render(<App />)

  expect(screen.getByText(/Review advising schedules, extra-hours requests/)).toBeInTheDocument()
  const cards = shortcuts().getAllByRole('button')
  expect(cards.map((card) => card.querySelector('.home-shortcut-title').textContent)).toEqual([
    'Advising schedule draft', 'Extra-hours requests', 'Extra-hours payments',
    'Mandatory-course removals', 'Exit-exam requests', 'Schedule activity',
  ])
  expect(shortcuts().getByRole('button', { name: /Extra-hours payments.*refund or cancel/ })).toBeInTheDocument()
})

it('only offers pages the role can open', () => {
  seedSession({ user: studentUser }) // an advising student
  render(<App />)
  expect(shortcuts().getByRole('button', { name: /^My wallet/ })).toBeInTheDocument()
  expect(shortcuts().queryByRole('button', { name: /Account management|Extra-hours payments/ })).not.toBeInTheDocument()
})

it('opens the page when a card is chosen', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, status: 200, json: async () => ({ success: true, data: { requests: [], advisors: [] } }),
  })))
  seedSession({ user: coordinator })
  render(<App />)

  await userEvent.click(shortcuts().getByRole('button', { name: /^Extra-hours requests/ }))
  expect(await screen.findByRole('heading', { name: 'Extra-hours requests', level: 1 })).toBeInTheDocument()
  expect(window.location.hash).toBe('#/extra-hours')
  expect(screen.queryByRole('region', { name: 'Start here' })).not.toBeInTheDocument()
})

it('groups the sidebar links into labelled sections and leaves out empty ones', () => {
  seedSession({ user: studentUser })
  const { unmount } = render(<App />)
  const nav = within(screen.getByRole('navigation', { name: 'Main' }))
  const payments = within(nav.getByRole('group', { name: 'Extra hours & payments' }))
  expect(payments.getByRole('button', { name: 'My wallet' })).toBeInTheDocument()
  expect(payments.getByRole('button', { name: 'Extra-hours requests' })).toBeInTheDocument()
  expect(within(nav.getByRole('group', { name: 'Schedule' })).getByRole('button', { name: 'My schedule' })).toBeInTheDocument()
  expect(nav.queryByRole('group', { name: 'Administration' })).not.toBeInTheDocument()

  unmount()
  seedSession({ user: administrator })
  render(<App />)
  const adminNav = within(screen.getByRole('navigation', { name: 'Main' }))
  expect(adminNav.queryByRole('group', { name: 'Academics' })).not.toBeInTheDocument()
  expect(within(adminNav.getByRole('group', { name: 'Administration' })).getByRole('button', { name: 'Account management' })).toBeInTheDocument()
})
