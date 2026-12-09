import { describe, expect, it } from 'vitest'
import { applyChange, limitWith, onTimeBy, prepare, regularTermsAfter } from './policySandbox'

describe('limitWith', () => {
  it('moves the allowance, never above 34, and keeps the probation cut and approved limits', () => {
    const plain = { normalAllowance: 30, onProbation: false, approvedLimit: null }
    expect(limitWith(plain)).toBe(30)
    expect(limitWith(plain, 4)).toBe(34)
    expect(limitWith(plain, 6)).toBe(34)
    expect(limitWith(plain, -6)).toBe(24)

    const probation = { normalAllowance: 30, onProbation: true, approvedLimit: null }
    expect(limitWith(probation)).toBe(23)
    expect(limitWith(probation, 4)).toBe(26)

    // An approved limit stays, capped at 34; on probation it never passes the (moved) allowance.
    expect(limitWith({ normalAllowance: 24, onProbation: false, approvedLimit: 40 }, -6)).toBe(34)
    expect(limitWith({ normalAllowance: 24, onProbation: true, approvedLimit: 30 }, 4)).toBe(21)
    expect(limitWith({ normalAllowance: null, onProbation: false, approvedLimit: null }, 4)).toBe(null)
  })
})

describe('on-time term', () => {
  it('counts regular terms only, up to the 10th semester', () => {
    const now = { season: 'Winter', academicYear: '2026/2027' }
    expect(regularTermsAfter(now, 1)).toEqual({ season: 'Spring', academicYear: '2026/2027' })
    expect(regularTermsAfter(now, 2)).toEqual({ season: 'Winter', academicYear: '2027/2028' })
    expect(onTimeBy(5, now)).toEqual({ season: 'Spring', academicYear: '2028/2029' })
    expect(onTimeBy(12, now)).toEqual(now)
  })
})

const course = (id, semester, extra = {}) => ({
  id, code: `C ${id}`, name: id, creditHours: 10, type: 'core', semester, seasons: ['Winter', 'Spring'], prerequisites: [], ...extra,
})

// 10-hour courses, offered every Winter and Spring. Now is Winter 2026/2027; courses are placed from Spring on.
const data = {
  currentTerm: { season: 'Winter', academicYear: '2026/2027' },
  electivesRequired: 0,
  curricula: { CS: [course('a', 9), course('b', 9), course('c', 9), course('d', 10)] },
  students: [
    // Semester 8: on time by Winter 2027/2028, two terms away. Four courses on 24 hours: two a term, on time.
    { id: 's1', fullName: 'Amal', major: 'CS', currentSemester: 8, normalAllowance: 24, onProbation: false, approvedLimit: null, statuses: {} },
    // Semester 9: on time by Spring 2026/2027, the next term. Two courses left, 20 hours: on time.
    { id: 's2', fullName: 'Badr', major: 'CS', currentSemester: 9, normalAllowance: 24, onProbation: false, approvedLimit: null, statuses: { a: 'completed', b: 'completed' } },
    { id: 's3', fullName: 'No major', major: null, currentSemester: 5, normalAllowance: 30, onProbation: false, approvedLimit: null, statuses: {} },
    { id: 's4', fullName: 'Too early', major: 'CS', currentSemester: 2, normalAllowance: null, onProbation: false, approvedLimit: null, statuses: {} },
  ],
}

const ids = (rows) => rows.map((row) => row.student.id)

describe('applyChange', () => {
  it('compares today with the change, and lists who changes group and who cannot be counted', () => {
    const prepared = prepare(data)
    expect(prepared.notCounted.map((item) => [item.student.id, item.reason])).toEqual([
      ['s3', 'No major on the profile'],
      ['s4', 'No credit-hour limit before semester 3'],
    ])

    const same = applyChange(prepared, data, 0)
    expect([same.onTimeToday, same.onTimeChanged]).toEqual([2, 2])
    expect(same.becomeOnTime).toEqual([])
    expect(same.becomeLate).toEqual([])

    const raised = applyChange(prepared, data, 6)
    expect(raised.rows.find((row) => row.student.id === 's1').newLimit).toBe(30)
    expect(raised.onTimeChanged).toBe(2)

    // 18 hours: one course a term, so both finish too late.
    const lowered = applyChange(prepared, data, -6)
    expect(lowered.onTimeChanged).toBe(0)
    expect(ids(lowered.becomeLate)).toEqual(['s1', 's2'])
  })

  it('moves a student into on time when a higher limit lets them finish sooner', () => {
    const tight = {
      ...data,
      students: [{ id: 's5', fullName: 'Celine', major: 'CS', currentSemester: 9, normalAllowance: 24, onProbation: false, approvedLimit: null, statuses: { a: 'completed' } }],
    }
    const prepared = prepare(tight)
    // Three courses left by Spring: 24 hours fit two, so today is late; 30 fit all three.
    expect(applyChange(prepared, tight, 0).onTimeToday).toBe(0)
    const raised = applyChange(prepared, tight, 6)
    expect(raised.onTimeChanged).toBe(1)
    expect(ids(raised.becomeOnTime)).toEqual(['s5'])
  })
})
