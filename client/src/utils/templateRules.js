// Mirrors server/utils/templateRules.js so the form can explain problems before a request is sent; the server
// still enforces them.
import { SLOT_TYPES, slotsOverlap } from './offeringRules'

export const MAX_STUDY_GROUP_LENGTH = 20
const STUDY_GROUP = /^[A-Za-z0-9][A-Za-z0-9 -]*$/

// "  g1 " -> "G1", or null when it isn't a study group name.
export function normalizeStudyGroup(value) {
  const trimmed = String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
  if (!trimmed || trimmed.length > MAX_STUDY_GROUP_LENGTH || !STUDY_GROUP.test(trimmed)) return null
  return trimmed
}

const TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' }

// "Lecture 1 · Sat 08:30-10:00 · H13"
export const slotText = (slot) =>
  `${TYPE_LABELS[slot.type]} ${slot.groupNumber} · ${slot.day.slice(0, 3)} ${slot.startTime}-${slot.endTime} · ${slot.room}`

export const slotId = (slot) => slot.id ?? slot._id

// The first pair of chosen slots that overlap, as a sentence, or null. `chosen` is [{ code, slot }].
export function findClash(chosen) {
  for (let i = 0; i < chosen.length; i += 1) {
    for (let j = i + 1; j < chosen.length; j += 1) {
      if (slotsOverlap(chosen[i].slot, chosen[j].slot)) {
        return `${chosen[i].code} ${slotText(chosen[i].slot)} clashes with ${chosen[j].code} ${slotText(chosen[j].slot)}.`
      }
    }
  }
  return null
}

export { SLOT_TYPES }
