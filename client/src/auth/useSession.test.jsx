import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logout } from '../api/authApi'
import { useSession } from './useSession'
import { STORAGE_KEY, advisorUser, fakeToken, seedSession, studentUser } from '../test/helpers'

vi.mock('../api/authApi', () => ({ logout: vi.fn() }))

beforeEach(() => {
  logout.mockResolvedValue({ message: 'You have been logged out.' })
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('useSession', () => {
  it('starts signed out with empty storage', () => {
    const { result } = renderHook(() => useSession())
    expect(result.current.session).toBeNull()
  })

  it('starts signed in from a valid stored session', () => {
    const token = seedSession()
    const { result } = renderHook(() => useSession())
    expect(result.current.session).toEqual({ token, user: studentUser })
  })

  it('signIn stores the session and signOut clears both storage and state', async () => {
    const { result } = renderHook(() => useSession())
    const newSession = { token: fakeToken(), user: advisorUser }

    act(() => result.current.signIn(newSession))
    expect(result.current.session).toEqual(newSession)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY))).toEqual(newSession)

    await act(() => result.current.signOut())
    expect(result.current.session).toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('signOut asks the server to invalidate the token before clearing the local session', async () => {
    const token = seedSession()
    const { result } = renderHook(() => useSession())
    let storedWhenServerCalled
    logout.mockImplementation(async () => {
      storedWhenServerCalled = localStorage.getItem(STORAGE_KEY)
      return { message: 'You have been logged out.' }
    })

    await act(() => result.current.signOut())

    expect(logout).toHaveBeenCalledExactlyOnceWith(token)
    expect(storedWhenServerCalled).not.toBeNull() // still signed in locally while the call was made
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(result.current.session).toBeNull()
  })

  it('still clears the local session when the logout API call fails', async () => {
    seedSession()
    const { result } = renderHook(() => useSession())
    logout.mockRejectedValue(new Error('Cannot reach the server.'))

    await act(() => result.current.signOut())

    expect(logout).toHaveBeenCalledTimes(1)
    expect(result.current.session).toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('signs out locally after a timeout when the server never answers', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    seedSession()
    const { result } = renderHook(() => useSession())
    logout.mockReturnValue(new Promise(() => {})) // never settles

    let done = false
    const pending = act(async () => {
      await result.current.signOut()
      done = true
    })
    await act(() => vi.advanceTimersByTimeAsync(5000))
    await pending

    expect(done).toBe(true)
    expect(result.current.session).toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('signOut({ revoke: false }) skips the server call (the token was already rejected)', async () => {
    seedSession()
    const { result } = renderHook(() => useSession())

    await act(() => result.current.signOut({ revoke: false }))

    expect(logout).not.toHaveBeenCalled()
    expect(result.current.session).toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('re-checks storage when the tab becomes visible and signs out an expired token', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    seedSession({ token: fakeToken(60) })
    const { result } = renderHook(() => useSession())
    expect(result.current.session).not.toBeNull()

    vi.setSystemTime(Date.now() + 120 * 1000)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(document.visibilityState).toBe('visible')
    expect(result.current.session).toBeNull()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('stops listening to window events after unmount', () => {
    seedSession()
    const { result, unmount } = renderHook(() => useSession())
    unmount()

    localStorage.removeItem(STORAGE_KEY)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    })

    expect(result.current.session).not.toBeNull()
  })
})
