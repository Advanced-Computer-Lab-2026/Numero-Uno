import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// globals are off, so RTL's automatic cleanup is not registered: do it here, and start every
// test with empty storage so a session never leaks from one test into the next.
afterEach(() => {
  cleanup()
  localStorage.clear()
  // App keeps the current page in the URL hash: start every test at Home again.
  window.history.replaceState(null, '', '/')
})
