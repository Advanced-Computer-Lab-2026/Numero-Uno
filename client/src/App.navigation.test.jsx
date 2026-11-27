import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { seedSession } from './test/helpers'

// The current page lives in the URL hash, so a reload keeps it, Back works and pages can be bookmarked.

const walletResponse = () => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true, data: { balance: 0, currency: 'EGP', transactions: [] } }),
})

const welcome = () => screen.queryByRole('heading', { name: /^Welcome,/ })

afterEach(() => vi.unstubAllGlobals())

it('puts the page in the URL and the tab title, and reopens it after a reload', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => walletResponse()))
  seedSession()
  const { unmount } = render(<App />)
  expect(document.title).toBe('University Scheduling System')

  await userEvent.click(screen.getByRole('button', { name: 'My wallet' }))
  expect(await screen.findByRole('heading', { name: 'My wallet' })).toBeInTheDocument()
  expect(window.location.hash).toBe('#/wallet')
  expect(document.title).toBe('My wallet · University Scheduling System')

  unmount()
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'My wallet' })).toBeInTheDocument()
  expect(welcome()).not.toBeInTheDocument()
})

it('follows Back and Forward through the hash', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => walletResponse()))
  seedSession()
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'My wallet' }))
  await screen.findByRole('heading', { name: 'My wallet' })

  act(() => {
    window.location.hash = '/home'
  })
  expect(await screen.findByRole('heading', { name: /^Welcome,/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
})

it("shows Home for a page the signed-in role can't open or that doesn't exist", () => {
  seedSession() // an advising student
  window.history.replaceState(null, '', '/#/account-management')
  const { unmount } = render(<App />)
  expect(welcome()).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Account management' })).not.toBeInTheDocument()

  unmount()
  window.history.replaceState(null, '', '/#/no-such-page')
  render(<App />)
  expect(welcome()).toBeInTheDocument()
})

it('starts at Home again after logging out', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => walletResponse()))
  seedSession()
  render(<App />)
  await userEvent.click(screen.getByRole('button', { name: 'My wallet' }))
  await screen.findByRole('heading', { name: 'My wallet' })

  await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
  await screen.findByText('You have been logged out.')
  expect(window.location.hash).toBe('#/home')
})

it('opens only the current section for staff away from Home, and remembers a section they open', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: [] }) })))
  const coordinator = { id: 'u3', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
  seedSession({ user: coordinator })

  // Home is in no section, so every section is open there.
  const { unmount } = render(<App />)
  expect(screen.getByRole('button', { name: 'Academic records' })).toBeInTheDocument()

  // On a Schedule page only Schedule is open; the other sections fold away.
  unmount()
  window.history.replaceState(null, '', '/#/schedule-templates')
  render(<App />)
  expect(screen.getByRole('button', { name: 'Schedule templates' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('button', { name: 'Schedule', expanded: true })).toBeInTheDocument()
  const academics = screen.getByRole('button', { name: 'Academics', expanded: false })
  expect(screen.queryByRole('button', { name: 'Academic records' })).not.toBeInTheDocument()

  // Opening a section is the user's choice, and it is remembered for the next page.
  await userEvent.click(academics)
  expect(academics).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Academic records' })).toBeInTheDocument()
  expect(JSON.parse(localStorage.getItem('guc.nav.sections'))).toEqual({ academics: true })
})

it('collapses the links behind a Menu button that closes after a link is chosen', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => walletResponse()))
  seedSession()
  render(<App />)
  const menu = screen.getByRole('button', { name: 'Menu' })
  expect(menu).toHaveAttribute('aria-expanded', 'false')
  expect(menu).toHaveAttribute('aria-controls', 'app-nav')

  await userEvent.click(menu)
  expect(menu).toHaveAttribute('aria-expanded', 'true')
  expect(document.querySelector('.app-header')).toHaveClass('is-menu-open')

  await userEvent.click(screen.getByRole('button', { name: 'My wallet' }))
  expect(menu).toHaveAttribute('aria-expanded', 'false')
  expect(document.querySelector('.app-header')).not.toHaveClass('is-menu-open')
})
