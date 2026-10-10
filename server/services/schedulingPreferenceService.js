const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const User = require('../models/User');
const SchedulingPreference = require('../models/SchedulingPreference');
const { PREFERENCE_TYPES } = require('../models/SchedulingPreference');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { DAYS, isValidTime, toMinutes, MAX_GROUP_NUMBER } = require('../utils/offeringRules');
const { termLabel } = require('../utils/termRules');
const { assertBeforeDeadline, isDeadlinePassed } = require('./termService');

const MAX_ITEMS = 20;
const MAX_NOTE_LENGTH = 500;

const DAY_TYPES = ['preferred-day', 'avoided-day', 'day-off'];
const TIME_TYPES = ['preferred-time', 'avoided-time'];

const termDto = (term) => ({
  id: term.id,
  label: termLabel(term),
  advisingDeadline: term.advisingDeadline,
  deadlinePassed: isDeadlinePassed(term, 'advising'),
});

const preferenceDto = (preference) =>
  preference && {
    items: preference.items.map(({ type, priority, day, startTime, endTime, groupNumber }) => ({
      type,
      priority,
      ...(day && { day }),
      ...(startTime && { startTime, endTime }),
      ...(groupNumber && { groupNumber }),
    })),
    note: preference.note,
    updatedAt: preference.updatedAt,
  };

// The term preferences are collected for: the one whose advising deadline comes next. When every
// deadline has passed, the latest term, so the student still sees what they submitted (read-only).
async function findPreferenceTerm(now = new Date()) {
  const upcoming = await AcademicTerm.findOne({ advisingDeadline: { $gte: now } }).sort({ advisingDeadline: 1 });
  return upcoming ?? AcademicTerm.findOne().sort({ termStart: -1 });
}

// Turns the request body into clean, ranked items, or throws a 400 that names the first problem.
// Priority follows the order of `items`: the first item is priority 1.
function parsePreferenceInput(body = {}) {
  const { items = [], note = '' } = body;

  if (!Array.isArray(items)) throw new AppError(400, 'Preferences must be a list.');
  if (items.length > MAX_ITEMS) throw new AppError(400, `You can submit at most ${MAX_ITEMS} preferences.`);
  if (typeof note !== 'string') throw new AppError(400, 'The note must be text.');
  const cleanNote = note.trim();
  if (cleanNote.length > MAX_NOTE_LENGTH) {
    throw new AppError(400, `The note must be at most ${MAX_NOTE_LENGTH} characters.`);
  }

  const seen = new Set();
  const clean = items.map((item, index) => {
    const position = `Preference ${index + 1}`;
    if (!item || !PREFERENCE_TYPES.includes(item.type)) throw new AppError(400, `${position}: choose a preference type.`);

    const parsed = { type: item.type, priority: index + 1 };

    if (DAY_TYPES.includes(item.type)) {
      if (!DAYS.includes(item.day)) throw new AppError(400, `${position}: choose a day.`);
      parsed.day = item.day;
    } else if (TIME_TYPES.includes(item.type)) {
      if (!isValidTime(item.startTime) || !isValidTime(item.endTime)) {
        throw new AppError(400, `${position}: enter a start and end time.`);
      }
      if (toMinutes(item.endTime) <= toMinutes(item.startTime)) {
        throw new AppError(400, `${position}: the end time must be after the start time.`);
      }
      parsed.startTime = item.startTime;
      parsed.endTime = item.endTime;
    } else {
      const group = Number(item.groupNumber);
      if (!Number.isInteger(group) || group < 1 || group > MAX_GROUP_NUMBER) {
        throw new AppError(400, `${position}: enter a group number between 1 and ${MAX_GROUP_NUMBER}.`);
      }
      parsed.groupNumber = group;
    }

    const key = JSON.stringify(parsed, ['type', 'day', 'startTime', 'endTime', 'groupNumber']);
    if (seen.has(key)) throw new AppError(400, `${position} repeats an earlier preference.`);
    seen.add(key);
    return parsed;
  });

  // A day cannot be both wanted and avoided.
  const daysOf = (...types) => new Set(clean.filter((item) => types.includes(item.type)).map((item) => item.day));
  const wanted = daysOf('preferred-day');
  const unwanted = daysOf('avoided-day', 'day-off');
  const clash = [...wanted].find((day) => unwanted.has(day));
  if (clash) throw new AppError(400, `${clash} cannot be both a preferred day and an avoided day or day off.`);
  if (daysOf('day-off').size === DAYS.length) throw new AppError(400, 'At least one teaching day must remain.');

  if (clean.length === 0 && !cleanNote) throw new AppError(400, 'Add at least one preference or a note.');

  return { items: clean, note: cleanNote };
}

// Req 57: the student's preferences for the current advising term, or null when none were submitted.
async function getMyPreferences(studentId) {
  const term = await findPreferenceTerm();
  if (!term) return { term: null, preferences: null };

  const preference = await SchedulingPreference.findOne({ student: studentId, academicTerm: term._id });
  return { term: termDto(term), preferences: preferenceDto(preference) };
}

// Req 57: submit or update preferences, only before the term's advising deadline.
async function saveMyPreferences(studentId, body) {
  const term = await findPreferenceTerm();
  if (!term) throw new AppError(404, 'There is no academic term to submit preferences for yet.');
  assertBeforeDeadline(term, 'advising');

  const input = parsePreferenceInput(body);
  const preference = await SchedulingPreference.findOneAndUpdate(
    { student: studentId, academicTerm: term._id },
    { $set: input },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );

  return { term: termDto(term), preferences: preferenceDto(preference) };
}

// Req 58: an Advising Student's latest preferences, for the Advisor or Coordinator building their schedule.
// null preferences means none were submitted, which does not block creating a schedule.
async function getStudentPreferences(studentId) {
  if (!mongoose.isObjectIdOrHexString(studentId)) throw new AppError(400, 'Invalid student id.');
  const student = await User.exists({ _id: studentId, role: ROLES.ADVISING_STUDENT });
  if (!student) throw new AppError(404, 'Advising student not found.');

  return getMyPreferences(studentId);
}

module.exports = {
  findPreferenceTerm,
  parsePreferenceInput,
  getMyPreferences,
  saveMyPreferences,
  getStudentPreferences,
  preferenceDto,
  termDto,
};
