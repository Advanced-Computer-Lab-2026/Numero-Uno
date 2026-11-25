import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { advisorUser, seedSession } from './test/helpers'

// The bell opens a drop-down with the latest notifications instead of leaving the page.

const unread = { id: 'n1', type: 'general', message: 'Registration opens Sunday.', link: null, read: false, createdAt: new Date().toISOString() }
const read = { id: 'n2', type: 'general', message: 'Welcome aboard.', link: null, read: true, createdAt: '2026-10-01T10:00:00.000Z' }

const json = (data) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })

function mockApi(notifications) {
  const fetchMock = vi.fn(async (url, options = {}) => {
    if (/\/notifications\/read-all$/.test(url)) return json({ updated: 1 })
    if (/\/notifications\/[^/]+\/read$/.test(url)) return json({ notification: { ...unread, read: true } })
    if (/\/notifications$/.test(url) && (options.method ?? 'GET') === 'GET') {
      return json({ notifications, unreadCount: notifications.filter((n) => !n.read).length })
    }
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

it('opens a drop-down with the latest notifications and stays on the same page', async () => {
  mockApi([unread, read])
  seedSession({ user: advisorUser })
  render(<App />)

  await userEvent.click(await screen.findByRole('button', { name: /^Notifications/ }))
  const panel = await screen.findByRole('dialog', { name: 'Notifications' })
  expect(await within(panel).findByText('Registration opens Sunday.')).toBeInTheDocument()
  expect(within(panel).getByText('Welcome aboard.')).toBeInTheDocument()
  expect(within(panel).getByText('1 new')).toBeInTheDocument()
  expect(window.location.hash).not.toBe('#/notifications')
})

it('marks everything read from the drop-down', async () => {
  const fetchMock = mockApi([unread, read])
  seedSession({ user: advisorUser })
  render(<App />)

  await userEvent.click(await screen.findByRole('button', { name: /^Notifications/ }))
  const panel = await screen.findByRole('dialog', { name: 'Notifications' })
  await userEvent.click(await within(panel).findByRole('button', { name: 'Mark all as read' }))

  expect(fetchMock.mock.calls.some(([url, options]) => /\/notifications\/read-all$/.test(url) && options?.method === 'PATCH')).toBe(true)
  expect(within(panel).queryByText('1 new')).not.toBeInTheDocument()
})

it('closes with Escape and opens the full page from "View all notifications"', async () => {
  mockApi([read])
  seedSession({ user: advisorUser })
  render(<App />)

  const bell = await screen.findByRole('button', { name: /^Notifications/ })
  await userEvent.click(bell)
  expect(await screen.findByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument()

  await userEvent.click(bell)
  await userEvent.click(await screen.findByRole('button', { name: 'View all notifications' }))
  expect(window.location.hash).toBe('#/notifications')
  expect(screen.queryByRole('dialog', { name: 'Notifications' })).not.toBeInTheDocument()
})
