import { afterEach, expect, it, vi } from 'vitest'

// test/setup.js replaces this module for the app tests; here the real one runs against a fake fetch.
const { getHomeStatus, getTodaysClasses, getUnreadCount } = await vi.importActual('./homeStatusApi')

const reply = (routes) => vi.fn(async (url) => {
  const path = new URL(url).pathname.replace(/^\/api/, '') + new URL(url).search
  const data = routes[path]
  if (data === undefined) return { ok: false, status: 500, json: async () => ({ success: false, error: 'Down' }) }
  return { ok: true, status: 200, json: async () => ({ success: true, data }) }
})

afterEach(() => vi.unstubAllGlobals())

it('counts what an advising student has to pay and shows the wallet balance', async () => {
  vi.stubGlobal('fetch', reply({
    '/wallet': { balance: 1200, currency: 'EGP' },
    '/extra-hours': { requests: [{ settlementStatus: 'Awaiting Payment' }, { settlementStatus: 'Paid' }, { settlementStatus: 'Awaiting Payment Choice' }] },
  }))
  const status = await getHomeStatus('t', 'advising_student')
  expect(status['extra-hours']).toEqual({ text: '2 approved requests to pay', needsAction: true })
  expect(status.wallet.text).toMatch(/1,200\.00 balance/)
})

it("counts the coordinator's pending requests and leaves out a figure whose request fails", async () => {
  vi.stubGlobal('fetch', reply({ '/extra-hours?decision=Pending': { requests: [{}] } }))
  const status = await getHomeStatus('t', 'coordinator')
  expect(status).toEqual({ 'extra-hours': { text: '1 request waiting for your decision', needsAction: true } })
})

const weekly = (slots, term = 'Winter 2026') => reply({ '/schedule-templates/weekly': { term, schedule: { slots } } })
const slot = (day, startTime, courseCode) => ({ day, startTime, endTime: '23:59', courseCode })

it("lists today's classes in time order", async () => {
  vi.stubGlobal('fetch', weekly([slot('Sunday', '11:45', 'B'), slot('Monday', '08:30', 'C'), slot('Sunday', '08:30', 'A')]))
  const sunday = new Date(2026, 10, 22)
  const result = await getTodaysClasses('t', sunday)
  expect(result.today.map((s) => s.courseCode)).toEqual(['A', 'B'])
  expect(result.next).toEqual({ day: 'Monday', slot: expect.objectContaining({ courseCode: 'C' }) })
})

it('finds the next class later in the week, wrapping past Thursday and from Friday', async () => {
  vi.stubGlobal('fetch', weekly([slot('Sunday', '10:00', 'S'), slot('Saturday', '12:00', 'SAT2'), slot('Saturday', '09:00', 'SAT1')]))
  const wednesday = new Date(2026, 10, 25)
  expect((await getTodaysClasses('t', wednesday)).next).toEqual({ day: 'Saturday', slot: expect.objectContaining({ courseCode: 'SAT1' }) })
  const friday = new Date(2026, 10, 27)
  const fromFriday = await getTodaysClasses('t', friday)
  expect(fromFriday.today).toEqual([])
  expect(fromFriday.next.day).toBe('Saturday')
})

it('says when there is no published schedule', async () => {
  vi.stubGlobal('fetch', weekly([], null))
  expect(await getTodaysClasses('t')).toEqual({ hasSchedule: false })
})

it('reads the unread count', async () => {
  vi.stubGlobal('fetch', reply({ '/notifications': { notifications: [], unreadCount: 4 } }))
  expect(await getUnreadCount('t')).toBe(4)
})
