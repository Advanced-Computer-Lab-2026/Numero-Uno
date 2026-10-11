import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { logout } from './api/authApi'
import {
  STORAGE_KEY,
  advisorUser,
  dispatchPageShow,
  dispatchStorage,
  fakeToken,
  seedSession,
  studentUser,
} from './test/helpers'

// The real call would hit the network; only logout is replaced, login etc. stay real.
vi.mock('./api/authApi', async (importOriginal) => ({
  ...(await importOriginal()),
  logout: vi.fn().mockResolvedValue({ message: 'You have been logged out.' }),
}))

const loginHeading = () => screen.getByRole('heading', { name: 'University Scheduling System', level: 1 })
const queryWelcome = () => screen.queryByRole('heading', { name: /^Welcome,/ })
const queryLogoutButton = () => screen.queryByRole('button', { name: 'Log out' })

function expectLoginScreen() {
  expect(loginHeading()).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument()
  expect(queryWelcome()).not.toBeInTheDocument()
  expect(queryLogoutButton()).not.toBeInTheDocument()
}

describe('logout', () => {
  it('clears the session, shows the login screen with a notice, and removes the signed-in content', async () => {
    const token = seedSession()
    render(<App />)
    expect(queryWelcome()).toHaveTextContent('Welcome, Sara Student')

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))

    expect(logout).toHaveBeenCalledWith(token)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expectLoginScreen()
    expect(screen.getByText('You have been logged out.')).toHaveClass('message-success')
    expect(screen.queryByText('You are logged in.')).not.toBeInTheDocument()
  })
})

describe('signed-out users are kept away from protected content', () => {
  it('shows the login page when there is no session', () => {
    render(<App />)
    expectLoginScreen()
    expect(screen.queryByText('You have been logged out.')).not.toBeInTheDocument()
  })

  it('shows the login page and drops the stored session when the token is expired', () => {
    seedSession({ token: fakeToken(-60) })
    render(<App />)
    expectLoginScreen()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('falls back to the login page when storage holds junk', () => {
    localStorage.setItem(STORAGE_KEY, '{not valid json')
    render(<App />)
    expectLoginScreen()
  })

  it('falls back to the login page when the stored token is not a JWT', () => {
    seedSession({ token: 'not-a-jwt' })
    render(<App />)
    expectLoginScreen()
  })
})

describe('Log out button on the signed-in screen', () => {
  it.each([
    ['a student', studentUser],
    ['an advisor', advisorUser],
  ])('is present for %s', (_label, user) => {
    seedSession({ user })
    render(<App />)
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
    expect(queryWelcome()).toHaveTextContent(`Welcome, ${user.fullName}`)
  })
})

describe('stale content after logout (back button / other tabs)', () => {
  it('stays on the login page when the browser restores the old page from bfcache after logout', async () => {
    seedSession()
    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))

    dispatchPageShow(true)

    expectLoginScreen()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('swaps a restored signed-in page to the login page when another tab logged out (pageshow, persisted)', () => {
    seedSession()
    render(<App />)
    expect(queryWelcome()).toBeInTheDocument()

    localStorage.removeItem(STORAGE_KEY)
    dispatchPageShow(true)

    expectLoginScreen()
  })

  it('does not re-check storage on a pageshow that is not a bfcache restore', () => {
    seedSession()
    render(<App />)

    localStorage.removeItem(STORAGE_KEY)
    dispatchPageShow(false)

    expect(queryWelcome()).toBeInTheDocument()
    expect(queryLogoutButton()).toBeInTheDocument()
  })

  it('swaps to the login page when another tab logs out (storage event)', () => {
    seedSession()
    render(<App />)

    localStorage.removeItem(STORAGE_KEY)
    dispatchStorage()

    expectLoginScreen()
  })

  it('keeps the signed-in screen on a storage event while the session is still valid', () => {
    seedSession()
    render(<App />)

    dispatchStorage()

    expect(queryWelcome()).toHaveTextContent('Welcome, Sara Student')
  })

  it('picks up a login made in another tab (storage event)', () => {
    render(<App />)
    expectLoginScreen()

    seedSession({ user: advisorUser })
    dispatchStorage()

    expect(queryWelcome()).toHaveTextContent('Welcome, Adam Advisor')
    expect(queryLogoutButton()).toBeInTheDocument()
  })
})
