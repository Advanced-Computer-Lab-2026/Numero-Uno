import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { request } from './apiClient'
import { networkActivity } from '../utils/networkActivity'
import { toast } from '../utils/toast'
vi.mock('../utils/toast', () => ({ toast: { show: vi.fn() } }))

describe('API read recovery', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn()); vi.clearAllMocks() })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const stall = (_url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })
  it('stops stalled reads after 15 seconds and releases the loading indicator', async () => {
    fetch.mockImplementation(stall)
    const result = request('/extra-hours').catch(error => error)
    expect(networkActivity.count).toBe(1)
    await vi.advanceTimersByTimeAsync(15000)
    expect(await result).toMatchObject({ status: 408, message: expect.stringContaining('taking too long') })
    expect(networkActivity.count).toBe(0)
    // The page shows this message next to what failed, so no toast repeats it.
    expect(toast.show).not.toHaveBeenCalled()
  })
  it('silently cancels a superseded read without an error popup', async () => {
    fetch.mockImplementation(stall)
    const controller = new AbortController()
    const result = request('/extra-hours', { signal: controller.signal }).catch(error => error)
    controller.abort()
    expect(await result).toMatchObject({ name: 'AbortError' })
    expect(toast.show).not.toHaveBeenCalled()
    expect(networkActivity.count).toBe(0)
  })
  it('also bounds a response whose body never finishes downloading', async () => {
    fetch.mockImplementation((_url, { signal }) => Promise.resolve({
      ok: true, status: 200, json: () => stall('', { signal }),
    }))
    const result = request('/extra-hours').catch(error => error)
    await vi.advanceTimersByTimeAsync(15000)
    expect(await result).toMatchObject({ status: 408 })
    expect(networkActivity.count).toBe(0)
  })
  it('can retry successfully after a connection failure', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { requests: [] } }) })
    await expect(request('/extra-hours')).rejects.toMatchObject({ status: 0 })
    await expect(request('/extra-hours')).resolves.toEqual({ requests: [] })
    expect(networkActivity.count).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})
