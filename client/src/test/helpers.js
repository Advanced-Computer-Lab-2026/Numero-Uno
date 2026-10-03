import { act } from '@testing-library/react'

export const STORAGE_KEY = 'guc.session'

const base64url = (value) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// A real-looking JWT (header.payload.signature) whose `exp` is offset seconds from now.
export function fakeToken(expiresInSeconds = 3600) {
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds
  return `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: 'user-1', exp })}.signature`
}

export const studentUser = {
  id: 'u1',
  fullName: 'Sara Student',
  email: 'sara@student.guc.edu.eg',
  role: 'advising_student',
}

export const advisorUser = {
  id: 'u2',
  fullName: 'Adam Advisor',
  email: 'adam@guc.edu.eg',
  role: 'advisor',
}

export function seedSession({ user = studentUser, token = fakeToken() } = {}) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }))
  return token
}

// jsdom has no PageTransitionEvent, so build a plain Event and define `persisted` on it.
export function dispatchPageShow(persisted) {
  const event = new Event('pageshow')
  Object.defineProperty(event, 'persisted', { value: persisted })
  act(() => {
    window.dispatchEvent(event)
  })
}

export function dispatchStorage() {
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
  })
}
