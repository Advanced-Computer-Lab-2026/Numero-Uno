import { afterEach, expect, it, vi } from 'vitest'

// test/setup.js replaces this module for the app tests; here the real one runs against a fake fetch.
const { getHomeStatus, getUnreadCount } = await vi.importActual('./homeStatusApi')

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

it('reads the unread count', async () => {
  vi.stubGlobal('fetch', reply({ '/notifications': { notifications: [], unreadCount: 4 } }))
  expect(await getUnreadCount('t')).toBe(4)
})
