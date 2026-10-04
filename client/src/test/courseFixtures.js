import { vi } from 'vitest'

// Shared by the course catalogue tests (Req 19–21): an administrator, a small slice of the MET curriculum as
// the API returns it, and helpers that answer the page's requests in order.

export const adminUser = {
  id: 'u3',
  fullName: 'Mona Admin',
  email: 'mona@guc.edu.eg',
  role: 'administrator',
}

const both = (semester) => [
  { major: 'CS', semester },
  { major: 'DMET', semester },
]

const course = (overrides) => ({
  type: 'core',
  faculty: 'MET',
  creditHours: 6,
  seasons: ['Winter'],
  prerequisites: [],
  createdAt: '2026-10-04T10:00:00.000Z',
  updatedAt: '2026-10-04T10:00:00.000Z',
  ...overrides,
})

const ref = ({ id, code, name }) => ({ id, code, name })

export const intro = course({ id: 'c1', code: 'CSEN 102', name: 'Introduction to Computer Science', majors: both(1) })

export const programming = course({
  id: 'c2',
  code: 'CSEN 202',
  name: 'Introduction to Computer Programming',
  majors: both(2),
  seasons: ['Spring'],
  prerequisites: [ref(intro)],
})

export const dataStructures = course({
  id: 'c3',
  code: 'CSEN 301',
  name: 'Data Structures and Algorithms',
  majors: both(3),
  prerequisites: [ref(intro), ref(programming)],
})

export const elective = course({
  id: 'c4',
  code: 'CSEN 911',
  name: 'Advanced Topics in AI',
  type: 'elective',
  creditHours: 4,
  majors: [{ major: 'CS', semester: 9 }],
  seasons: ['Winter', 'Spring'],
})

// The curriculum's tricky case: a different recommended semester per major.
export const graphics = course({
  id: 'c5',
  code: 'DMET 502',
  name: 'Computer Graphics',
  majors: [
    { major: 'CS', semester: 7 },
    { major: 'DMET', semester: 5 },
  ],
  prerequisites: [ref(programming), ref(dataStructures)],
})

export const maths = course({ id: 'c6', code: 'MATH 103', name: 'Maths', creditHours: 8, majors: both(1) })

// Catalogue order (by code), as GET /api/courses returns it.
export const catalogue = [intro, programming, dataStructures, elective, graphics, maths]

export const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
export const listResponse = (courses) => jsonResponse({ success: true, data: { courses } })

// Stubs fetch with one response per expected request, in order; returns the mock to inspect the calls.
export function mockFetch(...responses) {
  const fetchMock = vi.fn()
  responses.forEach((r) => fetchMock.mockImplementationOnce(() => r))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
