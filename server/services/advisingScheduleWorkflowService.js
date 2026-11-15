const mongoose = require('mongoose');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const AppError = require('../utils/AppError');
const { SLOT_TYPES } = require('../utils/offeringRules');
const { timesOverlap } = require('../utils/templateRules');
const { entryOfferingId, slotDto, describeSlot } = require('../utils/advisingScheduleRules');
const { SLOT_FIELDS } = require('./seatService');

// Req 75-81 on an advising student's schedule draft (Req 62, Ziad Khaled's draft service): choosing each course's
// lecture, tutorial and lab group, then marking the schedule ready for the student's review and processing it.

const DRAFT_NOT_FOUND = 'Schedule draft not found.';
const COURSE_NOT_IN_DRAFT = 'This course is not in the draft.';

const isId = (value) => mongoose.isObjectIdOrHexString(value);

const DRAFT_POPULATE = {
  path: 'entries.offering',
  select: 'course academicTerm published slots',
  populate: { path: 'course', select: 'code name creditHours' },
};

async function loadDraft(id, session = null) {
  if (!isId(id)) throw new AppError(404, DRAFT_NOT_FOUND);
  const draft = await AdvisingScheduleDraft.findById(id).session(session).populate(DRAFT_POPULATE);
  if (!draft) throw new AppError(404, DRAFT_NOT_FOUND);
  return draft;
}

function findEntry(draft, offeringId) {
  const entry = isId(offeringId) && draft.entries.find((item) => entryOfferingId(item) === String(offeringId));
  if (!entry || !entry.offering?.course) throw new AppError(404, COURSE_NOT_IN_DRAFT);
  return entry;
}

// Every slot the draft has chosen, as { code, slot }, leaving out one course's slot of one type (`skip`): the
// slot a new choice would replace.
function chosenSlots(draft, skip = {}) {
  return draft.entries.flatMap((entry) => {
    if (!entry.offering?.course) return [];
    const skipped = entryOfferingId(entry) === skip.offeringId;
    return SLOT_TYPES.filter((type) => entry[SLOT_FIELDS[type]] && !(skipped && type === skip.type))
      .map((type) => entry.offering.slots.id(entry[SLOT_FIELDS[type]]))
      .filter(Boolean)
      .map((slot) => ({ code: entry.offering.course.code, slot }));
  });
}

// A student can't be in two places at once: any overlap with another chosen slot is a clash.
const clashWith = (slot, chosen) => chosen.find((other) => timesOverlap(slot, other.slot));

// Req 75: a course's lecture, tutorial and lab groups, each with its remaining seats, whether it is the chosen
// one, full, or clashing with a slot already chosen for the student (and which).
async function getCourseSlots(id, offeringId) {
  const draft = await loadDraft(id);
  const entry = findEntry(draft, offeringId);
  const { offering } = entry;

  const types = SLOT_TYPES.filter((type) => offering.slots.some((slot) => slot.type === type)).map((type) => {
    const field = SLOT_FIELDS[type];
    const assignedSlotId = entry[field] ? String(entry[field]) : null;
    const others = chosenSlots(draft, { offeringId: offering.id, type });
    const slots = offering.slots
      .filter((slot) => slot.type === type)
      .sort((a, b) => a.groupNumber - b.groupNumber)
      .map((slot) => {
        const assigned = slot.id === assignedSlotId;
        const clash = clashWith(slot, others);
        return {
          ...slotDto(slot),
          assigned,
          full: !assigned && slot.assignedStudentCount >= slot.maxCapacity,
          clash: clash ? describeSlot(clash.code, clash.slot) : null,
        };
      });
    return { type, assignedSlotId, slots };
  });

  return {
    draftId: draft.id,
    status: draft.status,
    course: { code: offering.course.code, name: offering.course.name, creditHours: offering.course.creditHours },
    offering: { id: offering.id, published: offering.published },
    types,
  };
}

module.exports = { getCourseSlots };
