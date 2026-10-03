import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSession } from './useSession'
import { STORAGE_KEY, advisorUser, fakeToken, seedSession, studentUser } from '../test/helpers'

afterEach(() => {
  vi.useRealTimers()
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

  it('signIn stores the session and signOut clears both storage and state', () => {
    const { result } = renderHook(() => useSession())
    const newSession = { token: fakeToken(), user: advisorUser }

    act(() => result.current.signIn(newSession))
    expect(result.current.session).toEqual(newSession)
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY))).toEqual(newSession)

    act(() => result.current.signOut())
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
