// Schedule Strength Meter, stage 2: concrete group changes that make the week better, each ready to apply.
//
// For every lecture, tutorial or lab group already chosen, it tries the course's other groups of the same type and
// keeps a change only when that group has a free seat, clashes with nothing else in the week, and raises the overall
// score. So fixing one thing never quietly makes another worse. The server checks seats, clashes and the advising
// deadline again when a change is applied; this only proposes.
import { slotsOverlap } from './offeringRules'
import { rateSchedule } from './scheduleStrength'

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }
const RANK = { fail: 0, warn: 1, pass: 2 }

// "group 2 (Thu 08:30)"
export const groupText = (slot) => `group ${slot.groupNumber} (${slot.day.slice(0, 3)} ${slot.startTime})`

// The chosen groups of every course except `skip` (one course's one type), as plain slots.
function otherChosen(entries, skipOfferingId, skipType) {
  return entries.flatMap((entry) => Object.entries(entry.slots ?? {})
    .filter(([type, slot]) => slot && !(entry.offering.id === skipOfferingId && type === skipType))
    .map(([, slot]) => slot))
}

// The checks a change improves: { id: true } for every check whose status got better.
function improved(before, after) {
  const was = new Map(before.checks.map((check) => [check.id, RANK[check.status]]))
  return Object.fromEntries(after.checks.filter((check) => was.has(check.id) && RANK[check.status] > was.get(check.id)).map((check) => [check.id, true]))
}

// Every change worth making, best first.
// `options` maps an offering id to the server's group list for that course: { types: [{ type, slots: [...] }] }.
export function findMoves({ entries = [], preferences = null, creditHours = null, studentName = '', options = {} }) {
  const input = { preferences, creditHours, studentName }
  const base = rateSchedule({ ...input, entries })
  if (base.score === null) return { base, moves: [] }

  const moves = []
  for (const entry of entries) {
    const groups = options[entry.offering.id]
    if (!groups) continue
    for (const { type, slots } of groups.types ?? []) {
      const current = entry.slots?.[type]
      if (!current) continue // choosing a missing group is the validation list's job
      const others = otherChosen(entries, entry.offering.id, type)
      for (const slot of slots) {
        if (slot.id === current.id || slot.assigned || slot.full || !(slot.remainingCapacity > 0)) continue
        if (others.some((other) => slotsOverlap(other, slot))) continue
        const next = entries.map((item) => item === entry ? { ...item, slots: { ...item.slots, [type]: slot } } : item)
        const rating = rateSchedule({ ...input, entries: next })
        if (rating.score <= base.score) continue
        moves.push({
          id: `${entry.offering.id}-${type}-${slot.id}`,
          offeringId: entry.offering.id,
          type,
          slotId: slot.id,
          previousSlotId: current.id,
          code: entry.offering.course.code,
          label: `${entry.offering.course.code} ${TYPE_LABELS[type] ?? type}`,
          from: current,
          to: slot,
          seatsLeft: slot.remainingCapacity,
          score: rating.score,
          delta: rating.score - base.score,
          fixes: improved(base, rating),
        })
      }
    }
  }
  moves.sort((a, b) => b.delta - a.delta || b.seatsLeft - a.seatsLeft)
  return { base, moves }
}

// The best change for one check: the highest-scoring change that makes that check better. Null when none does.
export const moveFor = (moves, checkId) => moves.find((move) => move.fixes[checkId]) ?? null
