// Rules for a standard schedule template (Req 28-30). Mirrored in client/src/utils/templateRules.js so the
// forms can explain problems before a request is sent; the server still enforces them.
const { toMinutes } = require('./offeringRules');

const MAX_STUDY_GROUP_LENGTH = 20;
const MAX_TEMPLATE_ENTRIES = 15;
const MAX_STUDENTS_PER_ASSIGNMENT = 500;

// Letters, digits, spaces and dashes: "G1", "T-12", "Group 3".
const STUDY_GROUP = /^[A-Za-z0-9][A-Za-z0-9 -]*$/;

// "  g1 " -> "G1". Returns null when the value isn't a study group name at all.
function normalizeStudyGroup(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!trimmed || trimmed.length > MAX_STUDY_GROUP_LENGTH || !STUDY_GROUP.test(trimmed)) return null;
  return trimmed;
}

// Within one student's schedule any overlap is a clash, whatever the room or slot type: a student cannot be
// in two places at once. Back-to-back slots do not clash.
const timesOverlap = (a, b) =>
  a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);

module.exports = {
  MAX_STUDY_GROUP_LENGTH,
  MAX_TEMPLATE_ENTRIES,
  MAX_STUDENTS_PER_ASSIGNMENT,
  normalizeStudyGroup,
  timesOverlap,
};
