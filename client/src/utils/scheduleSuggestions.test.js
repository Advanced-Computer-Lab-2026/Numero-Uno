import { describe, expect, it } from 'vitest'
import { findMoves, groupText, moveFor } from './scheduleSuggestions'

const slot = (id, groupNumber, day, startTime, endTime, extra = {}) =>
  ({ id, type: extra.type ?? 'tutorial', groupNumber, day, startTime, endTime, room: 'R', remainingCapacity: 10, ...extra })
const entry = (id, code, slots) => ({ offering: { id, course: { code }, slotTypes: Object.keys(slots) }, slots })

// ELCT tutorial sits alone on Thursday; the student wants Thursday off.
const elctLecture = slot('l1', 1, 'Monday', '08:30', '10:30', { type: 'lecture' })
const thursdayTut = slot('t2', 2, 'Thursday', '08:30', '10:00')
const tuesdayTut = slot('t1', 1, 'Tuesday', '10:15', '11:45')
const entries = [
  entry('elct', 'ELCT 301', { lecture: elctLecture, tutorial: thursdayTut }),
  entry('csen', 'CSEN 301', { lecture: slot('c81', 81, 'Tuesday', '08:30', '10:00', { type: 'lecture' }) }),
]
const preferences = { items: [{ type: 'day-off', priority: 1, day: 'Thursday' }] }
const groups = (tutorials) => ({ elct: { types: [{ type: 'lecture', slots: [{ ...elctLecture, assigned: true }] }, { type: 'tutorial', slots: tutorials }] } })

describe('Schedule Strength Meter suggestions', () => {
  it('proposes the group that frees the wished-for day and says what it fixes', () => {
    const { base, moves } = findMoves({ entries, preferences, options: groups([{ ...thursdayTut, assigned: true }, tuesdayTut]) })
    expect(moves).toHaveLength(1)
    const [move] = moves
    expect(move).toMatchObject({ label: 'ELCT 301 Tutorial', offeringId: 'elct', type: 'tutorial', slotId: 't1', previousSlotId: 't2' })
    expect(move.score).toBeGreaterThan(base.score)
    expect(move.delta).toBe(move.score - base.score)
    expect(moveFor(moves, 'pref-1-day-off')).toBe(move)
    expect(groupText(move.to)).toBe('group 1 (Tue 10:15)')
  })

  it('never suggests a full group or one that clashes', () => {
    const full = { ...tuesdayTut, full: true, remainingCapacity: 0 }
    expect(findMoves({ entries, preferences, options: groups([full]) }).moves).toEqual([])
    const clashing = slot('t3', 3, 'Tuesday', '09:00', '10:30')
    expect(findMoves({ entries, preferences, options: groups([clashing]) }).moves).toEqual([])
  })

  it('drops changes that would make the week worse overall', () => {
    // Moving the tutorial to Sunday keeps a lonely day and adds nothing.
    const sunday = slot('t4', 4, 'Sunday', '12:00', '13:30')
    const { moves } = findMoves({ entries, preferences: null, options: groups([{ ...thursdayTut, assigned: true }, sunday]) })
    expect(moves).toEqual([])
  })

  it('has nothing to suggest before any group is chosen', () => {
    expect(findMoves({ entries: [entry('x', 'X 1', {})], options: {} }).moves).toEqual([])
  })
})
