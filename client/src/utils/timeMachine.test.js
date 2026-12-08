import { describe, expect, it } from 'vitest'
import {
  canFail,
  dependantsOf,
  estimateGraduation,
  foldColumn,
  mapStatuses,
  passTermOf,
  prerequisitesOf,
  termText,
  termsLater,
} from './timeMachine'

const course = (id, { semester = 5, hours = 6, seasons = ['Winter', 'Spring'], prerequisites = [], status = 'not_taken', type = 'core' } = {}) => ({
  id,
  code: id.toUpperCase(),
  semester,
  creditHours: hours,
  seasons,
  prerequisites,
  status,
  type,
})

const NOW = { season: 'Winter', academicYear: '2026/2027' }

// a (done) -> b (taking now) -> c -> d ; e is independent and Winter only.
const curriculum = () => [
  course('a', { semester: 3, status: 'completed' }),
  course('b', { semester: 4, prerequisites: ['a'], status: 'current' }),
  course('c', { semester: 5, prerequisites: ['b'] }),
  course('d', { semester: 6, prerequisites: ['c'] }),
  course('e', { semester: 5, seasons: ['Winter'] }),
]

describe('Graduation Time Machine', () => {
  it('marks each course completed, current, available or locked', () => {
    const statuses = mapStatuses([...curriculum(), course('f', { prerequisites: ['x'] })])
    expect(Object.fromEntries(statuses)).toEqual({
      a: 'completed', b: 'current', c: 'available', d: 'locked', e: 'available', f: 'locked',
    })
  })

  it('shows a course being taken now as failed in the scenario, and locks what needs it', () => {
    const statuses = mapStatuses(curriculum(), new Set(['b']))
    expect(statuses.get('b')).toBe('failed')
    expect(statuses.get('c')).toBe('locked')
  })

  it('finds every course that depends on a failure, directly or through a chain, and every prerequisite below one', () => {
    expect([...dependantsOf(curriculum(), new Set(['b']))].sort()).toEqual(['c', 'd'])
    expect([...prerequisitesOf(curriculum(), 'd')].sort()).toEqual(['a', 'b', 'c'])
    expect(canFail(curriculum()[0])).toBe(false)
    expect(canFail(curriculum()[1])).toBe(true)
  })

  it('places the remaining courses term by term, after their prerequisites and within the credit limit', () => {
    const estimate = estimateGraduation({ courses: curriculum(), creditLimit: 12, currentTerm: NOW })
    expect(estimate.terms.map((term) => [termText(term), term.courses.map((c) => c.id)])).toEqual([
      ['Spring 2026/2027', ['c']],
      ['Winter 2027/2028', ['e', 'd']],
    ])
    expect(estimate.finish).toEqual({ season: 'Winter', academicYear: '2027/2028' })
    expect(estimate.stuck).toEqual([])
  })

  it('pushes the finishing term back when a course being taken now is failed', () => {
    const before = estimateGraduation({ courses: curriculum(), creditLimit: 12, currentTerm: NOW })
    const after = estimateGraduation({ courses: curriculum(), whatIf: new Set(['b']), creditLimit: 12, currentTerm: NOW })
    expect(termText(after.finish)).toBe('Spring 2027/2028')
    expect(termsLater(before.finish, after.finish)).toBe(1)
    expect(passTermOf(after).get('d')).toBe(2)
  })

  it('makes a future course take two attempts when it is failed in the scenario', () => {
    const after = estimateGraduation({ courses: curriculum(), whatIf: new Set(['c']), creditLimit: 12, currentTerm: NOW })
    expect(after.terms[0].courses).toEqual([{ id: 'c', code: 'C', creditHours: 6, failsHere: true }])
    expect(passTermOf(after).get('c')).toBe(1)
    expect(termText(after.finish)).toBe('Spring 2027/2028')
  })

  it('adds the electives the curriculum still needs, and nothing more', () => {
    const courses = [
      course('core', { semester: 9, status: 'completed' }),
      course('el1', { semester: 9, type: 'elective', hours: 4 }),
      course('el2', { semester: 9, type: 'elective', hours: 4 }),
      course('el3', { semester: 10, type: 'elective', hours: 4 }),
      course('el0', { semester: 9, type: 'elective', hours: 4, status: 'completed' }),
    ]
    const estimate = estimateGraduation({ courses, creditLimit: 24, currentTerm: NOW, electivesRequired: 2 })
    expect(estimate.terms.map((term) => term.courses.map((c) => c.id))).toEqual([['el1']])
  })

  it('finishes this term when nothing remains, and reports courses that can never be placed', () => {
    const done = estimateGraduation({ courses: [course('a', { status: 'completed' })], creditLimit: 30, currentTerm: NOW })
    expect(done).toEqual({ terms: [], finish: NOW, stuck: [] })
    const never = estimateGraduation({ courses: [course('z', { seasons: [] })], creditLimit: 30, currentTerm: NOW })
    expect(never.finish).toBeNull()
    expect(never.stuck).toEqual(['Z'])
  })
})

describe('Graduation Time Machine priorities', () => {
  it('fills a full term with the course that starts the longer chain first', () => {
    const courses = [
      course('short', { semester: 3, hours: 6 }),
      course('long', { semester: 7, hours: 6 }),
      course('next', { semester: 8, hours: 6, prerequisites: ['long'] }),
    ]
    const estimate = estimateGraduation({ courses, creditLimit: 6, currentTerm: NOW })
    expect(estimate.terms[0].courses.map((c) => c.id)).toEqual(['long'])
  })
})

describe('Graduation Time Machine folded columns', () => {
  const electives = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].map((id) => course(id, { type: 'elective', semester: 9 }))
  const statuses = new Map(electives.map((c) => [c.id, 'available']))

  it('shows everything in a short column', () => {
    expect(foldColumn(electives.slice(0, 4), { statuses })).toEqual({ shown: electives.slice(0, 4), hidden: 0 })
  })

  it('keeps what matters most in a long column, in curriculum order', () => {
    statuses.set('e2', 'completed')
    const { shown, hidden } = foldColumn(electives, {
      statuses,
      whatIf: new Set(['e6']),
      picked: new Set(['e5']),
      limit: 3,
    })
    // The what-if, the elective already taken, and the one the estimate picks.
    expect(shown.map((c) => c.id)).toEqual(['e2', 'e5', 'e6'])
    expect(hidden).toBe(3)
  })
})

describe('Graduation Time Machine with a career track', () => {
  // ready1 can be taken now; trackA is the track's, but needs `gate` (Winter) first; trackB is ready.
  const courses = [
    course('gate', { semester: 7, seasons: ['Winter'], hours: 4 }),
    course('ready1', { semester: 9, type: 'elective', hours: 4 }),
    course('trackA', { semester: 9, type: 'elective', hours: 4, prerequisites: ['gate'] }),
    course('trackB', { semester: 10, type: 'elective', hours: 4 }),
  ]
  const placedElectives = (estimate) =>
    estimate.terms.flatMap((term) => term.courses.map((c) => c.id)).filter((id) => id !== 'gate').sort()

  it('takes the track’s electives, waiting for a locked one rather than taking another', () => {
    const plain = estimateGraduation({ courses, creditLimit: 30, currentTerm: NOW, electivesRequired: 2 })
    const track = estimateGraduation({
      courses,
      creditLimit: 30,
      currentTerm: NOW,
      electivesRequired: 2,
      preferredElectives: new Set(['trackA', 'trackB']),
    })
    expect(placedElectives(plain)).toEqual(['ready1', 'trackB'])
    expect(placedElectives(track)).toEqual(['trackA', 'trackB'])
    expect(termsLater(plain.finish, track.finish)).toBe(1)
  })

  it('tops up from other electives when the track has too few', () => {
    const track = estimateGraduation({
      courses,
      creditLimit: 30,
      currentTerm: NOW,
      electivesRequired: 2,
      preferredElectives: new Set(['trackB']),
    })
    expect(placedElectives(track)).toEqual(['ready1', 'trackB'])
  })
})
