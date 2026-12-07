import { describe, expect, it } from 'vitest'
import { duration, levelFor, rateSchedule, sessionsOf } from './scheduleStrength'

// A draft course with chosen groups: slot(day, start, end, group).
const slot = (day, startTime, endTime, groupNumber = 1) => ({ day, startTime, endTime, groupNumber, room: 'H1' })
const course = (code, slots, slotTypes = Object.keys(slots)) => ({ offering: { id: code, course: { code }, slotTypes }, slots })
const check = (rating, id) => rating.checks.find((item) => item.id === id)

// Classes on every day from Saturday to Thursday, nothing heavy, early or lonely: only the free day is missing.
const sixDays = [
  course('A 1', { lecture: slot('Saturday', '10:15', '11:45'), tutorial: slot('Saturday', '12:00', '13:30') }),
  course('B 1', { lecture: slot('Sunday', '10:15', '11:45'), tutorial: slot('Sunday', '12:00', '13:30') }),
  course('C 1', { lecture: slot('Monday', '10:15', '11:45'), tutorial: slot('Monday', '12:00', '13:30') }),
  course('D 1', { lecture: slot('Tuesday', '10:15', '11:45'), tutorial: slot('Tuesday', '12:00', '13:30') }),
  course('E 1', { lecture: slot('Wednesday', '10:15', '11:45'), tutorial: slot('Wednesday', '12:00', '13:30') }),
  course('F 1', { lecture: slot('Thursday', '10:15', '11:45') }),
]

describe('Schedule Strength Meter rules', () => {
  it('gives no score while no group is chosen, and lists the groups still missing', () => {
    const rating = rateSchedule({ entries: [course('CSEN 301', {}, ['lecture', 'tutorial'])] })
    expect(rating.score).toBeNull()
    expect(rating.missing).toEqual(['CSEN 301 Lecture', 'CSEN 301 Tutorial'])
  })

  it('ignores groups without a usable day or time', () => {
    expect(sessionsOf([course('X 1', { lecture: { day: 'Friday', startTime: '08:30', endTime: '10:00' }, lab: null })])).toEqual([])
  })

  it('flags a week with no free day besides Friday and names the cheapest day to clear', () => {
    const rating = rateSchedule({ entries: sixDays })
    const free = check(rating, 'free-day')
    expect(free.status).toBe('fail')
    expect(free.title).toBe('No free day besides Friday')
    expect(free.tip).toMatch(/^Thursday has only 1 class \(F 1 Lecture\)/)
  })

  it('rates a compact week with free days as Strong', () => {
    const rating = rateSchedule({ entries: sixDays.slice(0, 3) })
    expect(check(rating, 'free-day').status).toBe('pass')
    expect(rating.level.id).toBe('strong')
  })

  it('finds long gaps and suggests which group closes the worst one', () => {
    const rating = rateSchedule({ entries: [course('A 1', { lecture: slot('Sunday', '08:30', '10:00'), lab: slot('Sunday', '14:30', '16:00') })] })
    const gaps = check(rating, 'gaps')
    expect(gaps.status).toBe('warn')
    expect(gaps.title).toBe('4h 30m gap on Sunday')
    expect(gaps.tip).toMatch(/earlier group of A 1 Lab/)
  })

  it('flags heavy days, single-class trips and early starts', () => {
    const rating = rateSchedule({ entries: [
      course('A 1', { lecture: slot('Sunday', '08:30', '10:00'), tutorial: slot('Sunday', '10:15', '11:45'), lab: slot('Sunday', '12:00', '13:30') }),
      course('B 1', { lecture: slot('Sunday', '13:45', '15:15'), tutorial: slot('Monday', '08:30', '10:00') }),
    ] })
    expect(check(rating, 'heavy').title).toBe('4 classes on Sunday')
    expect(check(rating, 'single').title).toBe('Only one class on Monday')
    expect(check(rating, 'hours').title).toBe('2 early starts')
  })

  it("puts the student's ranked wishes first and lets them outweigh general checks", () => {
    const preferences = { items: [
      { type: 'day-off', priority: 1, day: 'Thursday' },
      { type: 'avoided-time', priority: 2, startTime: '08:00', endTime: '10:00' },
    ] }
    const rating = rateSchedule({ entries: sixDays, preferences, studentName: 'Malak Ashraf' })
    const [first, second] = rating.checks
    expect(first).toMatchObject({ group: 'student', status: 'fail', title: '1 class on Thursday', detail: 'Malak asked for Thursday off.' })
    expect(second).toMatchObject({ group: 'student', status: 'pass' })
    expect(first.weight).toBeGreaterThan(check(rating, 'free-day').weight)
  })

  it('scores up when a wish is met', () => {
    const preferences = { items: [{ type: 'day-off', priority: 1, day: 'Thursday' }] }
    const before = rateSchedule({ entries: sixDays, preferences })
    const after = rateSchedule({ entries: sixDays.slice(0, 5), preferences })
    expect(after.score).toBeGreaterThan(before.score)
  })

  it('reports unused allowed hours as a warning only', () => {
    const rating = rateSchedule({ entries: sixDays.slice(0, 2), creditHours: { selected: 6, allowed: 34, remaining: 28 } })
    expect(check(rating, 'hours-left')).toMatchObject({ status: 'warn', title: '28 allowed hours unused' })
  })

  it('maps scores to levels and formats durations', () => {
    expect([0, 39, 40, 64, 65, 84, 85, 100].map((score) => levelFor(score).label)).toEqual(['Weak', 'Weak', 'Fair', 'Fair', 'Good', 'Good', 'Strong', 'Strong'])
    expect([45, 180, 270].map(duration)).toEqual(['45m', '3h', '4h 30m'])
  })
})

describe('partly met wishes', () => {
  it('gives credit for every class moved out of an avoided time', () => {
    const preferences = { items: [{ type: 'avoided-time', priority: 1, startTime: '08:00', endTime: '10:00' }] }
    const early = (code, day) => course(code, { lecture: slot(day, '08:30', '10:00') })
    const three = rateSchedule({ entries: [early('A 1', 'Sunday'), early('B 1', 'Monday'), early('C 1', 'Tuesday')], preferences })
    const two = rateSchedule({ entries: [early('A 1', 'Sunday'), early('B 1', 'Monday'), course('C 1', { lecture: slot('Monday', '10:15', '11:45') })], preferences })
    expect(two.checks[0].status).toBe('fail')
    expect(two.score).toBeGreaterThan(three.score)
  })
})
