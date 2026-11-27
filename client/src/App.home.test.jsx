import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { getHomeStatus, getTodaysClasses, getUnreadCount } from './api/homeStatusApi'
import { seedSession, studentUser } from './test/helpers'

// The first screen after login: a banner (greeting, role, the term), figures at a glance, today's classes for
// students, "Coming up" and "Continue where you left off". It does not repeat the sidebar's links, list what is
// waiting (unread notifications are on the bell) or show the wallet balance.
// test/setup.js replaces homeStatusApi; these tests give it answers.

const coordinator = { id: 'c1', fullName: 'Cara Coordinator', email: 'cara@guc.edu.eg', role: 'coordinator' }
const administrator = { id: 'a1', fullName: 'Mona Admin', email: 'mona@guc.edu.eg', role: 'administrator' }

const panel = (name) => within(screen.getByRole('region', { name }))
const panelLoaded = async (name) => within(await screen.findByRole('region', { name }))
const never = () => new Promise(() => {})
const empty = { upcoming: [], facts: [], term: null }
const loaded = () => waitFor(() => expect(document.querySelector('.home-stats.is-loading')).toBeNull())

afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(getHomeStatus).mockImplementation(never)
  vi.mocked(getUnreadCount).mockImplementation(never)
  vi.mocked(getTodaysClasses).mockImplementation(never)
  vi.mocked(getTodaysClasses).mockClear()
})

it('greets the user with their role and does not repeat the sidebar as page cards', () => {
  seedSession({ user: coordinator })
  render(<App />)

  expect(screen.getByRole('heading', { level: 1, name: 'Welcome, Cara Coordinator' })).toBeInTheDocument()
  expect(screen.getByText(/^Good (morning|afternoon|evening) · /)).toBeInTheDocument()
  expect(screen.getByText('Coordinator', { selector: '.home-role' })).toBeInTheDocument()
  // The header band has one stripe per sidebar section the user has, in sidebar order.
  expect([...document.querySelectorAll('.home-band > span')].map((stripe) => stripe.dataset.section))
    .toEqual(['schedule', 'academics', 'advising', 'payments', 'admin'])
  expect(screen.queryByRole('region', { name: 'Start here' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Waiting for you' })).not.toBeInTheDocument()
})

it('shows the term, what is coming up and the figures at a glance, with unread notifications only on the bell', async () => {
  vi.mocked(getUnreadCount).mockResolvedValue(3)
  vi.mocked(getHomeStatus).mockResolvedValue({
    upcoming: [{ page: 'scheduling-preferences', text: 'Advising deadline for Winter 2026/2027: preferences and slot changes close', at: new Date(Date.now() + 3 * 86400000) }],
    facts: [{ page: 'slot-change-requests', label: 'Slot-change requests waiting for your advisor', value: '1' }],
    term: { label: 'Winter 2026/2027', phase: 'Teaching week 8 of 15', progress: 0.45 },
  })
  seedSession({ user: studentUser })
  render(<App />)

  expect((await panelLoaded('Coming up')).getByRole('button', { name: /In 3 days.*Advising deadline for Winter 2026\/2027/ })).toBeInTheDocument()
  expect(panel('At a glance').getByRole('button', { name: /Slot-change requests waiting for your advisor.*1/ })).toBeInTheDocument()
  expect(screen.getByText('Teaching week 8 of 15')).toBeInTheDocument()
  expect(screen.getByRole('progressbar', { name: 'How far through Winter 2026/2027' })).toHaveAttribute('aria-valuenow', '45')
  expect(await screen.findByRole('button', { name: 'Notifications, 3 unread' })).toHaveTextContent('3')
  expect(screen.queryByRole('region', { name: 'Waiting for you' })).not.toBeInTheDocument()
  expect(screen.queryByText(/unread notifications/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Wallet balance/)).not.toBeInTheDocument()
  expect(vi.mocked(getHomeStatus)).toHaveBeenCalledWith(expect.any(String), 'advising_student', expect.objectContaining({ userId: 'u1' }))
})

it('leaves out sections with nothing in them', async () => {
  vi.mocked(getUnreadCount).mockResolvedValue(0)
  vi.mocked(getHomeStatus).mockResolvedValue(empty)
  seedSession({ user: coordinator })
  render(<App />)

  await loaded()
  expect(screen.queryByRole('region', { name: 'Coming up' })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'At a glance' })).not.toBeInTheDocument()
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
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
  const steps = within(todayPanel.getByRole('list', { name: "Your schedule's progress" })).getAllByRole('listitem')
  expect(steps.map((step) => step.textContent)).toEqual(['1Your advisor builds it', '2You review it', '3It is published'])
  expect(steps[0]).toHaveAttribute('aria-current', 'step')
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

it('opens the page when a figure is chosen', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, status: 200, json: async () => ({ success: true, data: { requests: [], advisors: [] } }),
  })))
  vi.mocked(getHomeStatus).mockResolvedValue({ ...empty, facts: [{ page: 'extra-hours', label: 'Extra-hours requests with the coordinator', value: '2' }] })
  seedSession({ user: coordinator })
  render(<App />)

  await userEvent.click((await panelLoaded('At a glance')).getByRole('button', { name: /Extra-hours requests with the coordinator/ }))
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
