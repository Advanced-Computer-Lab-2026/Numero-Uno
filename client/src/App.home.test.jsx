import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { getHomeStatus, getTodaysClasses, getUnreadCount } from './api/homeStatusApi'
import { seedSession, studentUser } from './test/helpers'

// The first screen after login: a greeting, today's classes for students, "Waiting for you", "Coming up", "At a
// glance" and "Continue where you left off", plus the bell's unread count. It does not repeat the sidebar's links.
// test/setup.js replaces homeStatusApi; these tests give it answers.

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const administrator = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }

const panel = (name) => within(screen.getByRole('region', { name }))
const never = () => new Promise(() => {})
const empty = { waiting: [], upcoming: [], facts: [] }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(getHomeStatus).mockImplementation(never)
  vi.mocked(getUnreadCount).mockImplementation(never)
  vi.mocked(getTodaysClasses).mockImplementation(never)
  vi.mocked(getTodaysClasses).mockClear()
})

it('greets the user and does not repeat the sidebar as page cards', () => {
  seedSession({ user: coordinator })
  render(<App />)

  expect(screen.getByRole('heading', { level: 1, name: 'Welcome, Cara Coordinator' })).toBeInTheDocument()
  expect(screen.getByText(/^Good (morning|afternoon|evening) · /)).toBeInTheDocument()
  expect(panel('Waiting for you').getByRole('status')).toHaveTextContent('Checking for anything waiting for you')
  expect(screen.queryByRole('region', { name: 'Start here' })).not.toBeInTheDocument()
})

it('lists what is waiting, what is coming up and the figures at a glance, and the unread count on the bell', async () => {
  vi.mocked(getUnreadCount).mockResolvedValue(3)
  vi.mocked(getHomeStatus).mockResolvedValue({
    waiting: [{ page: 'extra-hours', text: '1 approved extra-hours request to pay' }],
    upcoming: [{ page: 'scheduling-preferences', text: 'Advising deadline for Winter 2026/2027: preferences and slot changes close', at: new Date(Date.now() + 3 * 86400000) }],
    facts: [{ page: 'wallet', label: 'Wallet balance', value: 'EGP 1,200.00' }],
  })
  seedSession({ user: studentUser })
  render(<App />)

  expect(await panel('Waiting for you').findByRole('button', { name: /3 unread notifications/ })).toBeInTheDocument()
  expect(panel('Waiting for you').getByRole('button', { name: /1 approved extra-hours request to pay.*Extra-hours requests/ })).toBeInTheDocument()
  expect(panel('Coming up').getByRole('button', { name: /In 3 days.*Advising deadline for Winter 2026\/2027/ })).toBeInTheDocument()
  expect(panel('At a glance').getByRole('button', { name: /Wallet balance.*EGP 1,200\.00/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Notifications, 3 unread' })).toHaveTextContent('3')
  expect(vi.mocked(getHomeStatus)).toHaveBeenCalledWith(expect.any(String), 'advising_student', expect.objectContaining({ userId: 'u1' }))
})

it('says so in one line when nothing is waiting, and leaves out empty sections', async () => {
  vi.mocked(getUnreadCount).mockResolvedValue(0)
  vi.mocked(getHomeStatus).mockResolvedValue(empty)
  seedSession({ user: coordinator })
  render(<App />)

  expect(await panel('Waiting for you').findByText("You're all caught up.")).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Coming up' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'At a glance' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
})

it('offers the last pages this user opened, only those their role can open', () => {
  localStorage.setItem('guc.recentPages', JSON.stringify(['extra-hours-finance', 'wallet', 'transcript', 'my-schedule', 'extra-hours']))
  seedSession({ user: studentUser })
  render(<App />)

  const recent = panel('Continue where you left off').getAllByRole('button').map((button) => button.textContent)
  expect(recent).toEqual(['My wallet→', 'Academic transcript→', 'My schedule→'])
})

it("shows a student today's classes, or when the next one is", async () => {
  vi.mocked(getTodaysClasses).mockResolvedValue({ hasSchedule: true, term: 'Winter 2026', next: null, today: [
    { day: 'Sunday', startTime: '08:30', endTime: '10:00', courseCode: 'CSEN 401', courseName: 'Computer Programming Lab', type: 'lecture', groupNumber: 1, room: 'H12' },
  ] })
  seedSession({ user: studentUser })
  const { unmount } = render(<App />)
  const todayPanel = within(screen.getByRole('region', { name: "Today's classes" }))
  expect(await todayPanel.findByText('08:30–10:00')).toBeInTheDocument()
  expect(todayPanel.getByText('Lecture 1 · H12')).toBeInTheDocument()
  expect(todayPanel.getByRole('button', { name: 'Full week →' })).toBeInTheDocument()
  unmount()

  vi.mocked(getTodaysClasses).mockResolvedValue({ hasSchedule: true, today: [],
    next: { day: 'Monday', slot: { courseCode: 'CSEN 403', startTime: '10:00', room: 'C7.203' } } })
  render(<App />)
  await waitFor(() => expect(screen.getByRole('region', { name: "Today's classes" }))
    .toHaveTextContent(/No classes today\. Next: CSEN 403 on Monday at 10:00, C7\.203\./))
})

it('says who an unpublished schedule is waiting on and offers something useful instead of an empty week', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, status: 200, json: async () => ({ success: true, data: { preferences: null, terms: [] } }),
  })))
  vi.mocked(getTodaysClasses).mockResolvedValue({ hasSchedule: false })
  seedSession({ user: studentUser })
  render(<App />)

  const todayPanel = within(screen.getByRole('region', { name: "Today's classes" }))
  expect(await todayPanel.findByText(/Your advisor is still building your schedule/)).toBeInTheDocument()
  expect(todayPanel.queryByRole('button', { name: 'Full week →' })).not.toBeInTheDocument()
  await userEvent.click(todayPanel.getByRole('button', { name: /Tell your advisor which days and times suit you/ }))
  expect(window.location.hash).toBe('#/scheduling-preferences')
})

it("doesn't show today's classes to staff", () => {
  seedSession({ user: coordinator })
  render(<App />)
  expect(screen.queryByRole('region', { name: "Today's classes" })).not.toBeInTheDocument()
  expect(vi.mocked(getTodaysClasses)).not.toHaveBeenCalled()
})

it('opens the page when a waiting item is chosen', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, status: 200, json: async () => ({ success: true, data: { requests: [], advisors: [] } }),
  })))
  vi.mocked(getHomeStatus).mockResolvedValue({ ...empty, waiting: [{ page: 'extra-hours', text: '2 extra-hours requests to decide' }] })
  seedSession({ user: coordinator })
  render(<App />)

  await userEvent.click(await panel('Waiting for you').findByRole('button', { name: /2 extra-hours requests to decide/ }))
  expect(await screen.findByRole('heading', { name: 'Extra-hours requests', level: 1 })).toBeInTheDocument()
  expect(window.location.hash).toBe('#/extra-hours')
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
