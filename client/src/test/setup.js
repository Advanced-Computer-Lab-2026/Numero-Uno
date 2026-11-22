import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// Home's live figures, today's classes and the bell's unread count make their own requests on every page. Most
// tests feed the app a fixed sequence of fake responses, which these would use up, so here they never answer.
// App.home.test.jsx gives them answers to test them.
vi.mock('../api/homeStatusApi', () => ({
  getUnreadCount: vi.fn(() => new Promise(() => {})),
  getHomeStatus: vi.fn(() => new Promise(() => {})),
  getTodaysClasses: vi.fn(() => new Promise(() => {})),
}))

// globals are off, so RTL's automatic cleanup is not registered: do it here, and start every
// test with empty storage so a session never leaks from one test into the next.
afterEach(() => {
  cleanup()
  localStorage.clear()
  // App keeps the current page in the URL hash: start every test at Home again.
  window.history.replaceState(null, '', '/')
})
