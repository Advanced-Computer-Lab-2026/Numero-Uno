const CourseOffering = require('../models/CourseOffering');
const AppError = require('../utils/AppError');
const { slotLabel } = require('../utils/offeringRules');

// Seat counting for every schedule that puts students in offering slots: standard schedule templates (Req 30)
// and advising schedule drafts (Req 76-78). A seat is a slot's assignedStudentCount.

// Where each slot type's chosen group is kept on a schedule entry.
const SLOT_FIELDS = Object.freeze({ lecture: 'lectureSlot', tutorial: 'tutorialSlot', lab: 'labSlot' });

// Every slot a student of the schedule sits in, as "offeringId:slotId".
const slotKeys = (entries) =>
  entries.flatMap((entry) =>
    Object.values(SLOT_FIELDS)
      .filter((field) => entry[field])
      .map((field) => `${String(entry.offering?._id ?? entry.offering)}:${String(entry[field])}`),
  );

// Adds `times` x (+1 for every slot of `added`, -1 for every slot of `removed`) to `deltas`.
function addDeltas(deltas, { added = [], removed = [], times = 1 }) {
  for (const key of added) deltas.set(key, (deltas.get(key) ?? 0) + times);
  for (const key of removed) deltas.set(key, (deltas.get(key) ?? 0) - times);
  return deltas;
}

// One slot's assignedStudentCount += delta. A seat is only taken when the slot still has room, checked in
// the update's filter so two staff members cannot both take the last seat.
async function changeSlotCount(key, delta) {
  const [offeringId, slotId] = key.split(':');
  const offering = await CourseOffering.findById(offeringId).populate('course', 'code');
  const slot = offering?.slots.id(slotId);
  if (!slot) throw new AppError(409, 'A group in this schedule no longer exists. Reload and try again.');

  const match =
    delta > 0
      ? { _id: slot._id, maxCapacity: slot.maxCapacity, assignedStudentCount: { $lte: slot.maxCapacity - delta } }
      : { _id: slot._id, assignedStudentCount: { $gte: -delta } };
  const { modifiedCount } = await CourseOffering.updateOne(
    { _id: offering._id, slots: { $elemMatch: match } },
    { $inc: { 'slots.$.assignedStudentCount': delta } },
  );
  if (modifiedCount === 1) return;

  if (delta > 0) {
    const refreshed = await CourseOffering.findById(offeringId);
    const latestSlot = refreshed?.slots.id(slotId) ?? slot;
    const remaining = Math.max(0, latestSlot.maxCapacity - latestSlot.assignedStudentCount);
    throw new AppError(
      409,
      `${offering.course?.code ?? 'A course'} ${slotLabel(slot)} has ${remaining} seat${remaining === 1 ? '' : 's'} ` +
        `left, but ${delta} ${delta === 1 ? 'is' : 'are'} needed.`,
    );
  }
  throw new AppError(409, 'Seat counts changed while saving. Reload and try again.');
}

// Applies every delta, or none: if one slot is full, the ones already changed are put back. Seats are freed
// before any are taken.
async function applySlotDeltas(deltas) {
  const ordered = [...deltas].filter(([, delta]) => delta !== 0).sort(([, a], [, b]) => a - b);
  const applied = [];
  try {
    for (const [key, delta] of ordered) {
      await changeSlotCount(key, delta);
      applied.push([key, delta]);
    }
  } catch (error) {
    await revertSlotDeltas(applied);
    throw error;
  }
  return applied;
}

async function revertSlotDeltas(applied) {
  for (const [key, delta] of [...applied].reverse()) {
    const [offeringId, slotId] = key.split(':');
    await CourseOffering.updateOne(
      { _id: offeringId, 'slots._id': slotId },
      { $inc: { 'slots.$.assignedStudentCount': -delta } },
    ).catch(() => {});
  }
}

module.exports = { SLOT_FIELDS, slotKeys, addDeltas, changeSlotCount, applySlotDeltas, revertSlotDeltas };
