const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const AppError = require('../utils/AppError');
const {
  SEASONS,
  DAY_FIELDS,
  DEADLINE_FIELDS,
  isValidAcademicYear,
  parseCalendarDay,
  parseDateTime,
  getDateOrderProblems,
  termLabel,
} = require('../utils/termRules');

const toDay = (date) => date.toISOString().slice(0, 10);

// "20 Sep 2026", for messages. Spelled out by hand because the locale formatter's wording differs between
// ICU versions ("Sep" / "Sept"). Calendar days are stored at midnight UTC, so they are read back in UTC.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const formatDay = (date) => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;

// The shape sent to the client. Calendar days go out as "YYYY-MM-DD" (no time zone to get wrong), deadlines
// as full ISO date-times. `createdBy` stays on the server.
const toDto = (term) => ({
  id: term.id,
  season: term.season,
  academicYear: term.academicYear,
  label: termLabel(term),
  termStart: toDay(term.termStart),
  termEnd: toDay(term.termEnd),
  teachingStart: toDay(term.teachingStart),
  teachingEnd: toDay(term.teachingEnd),
  advisingDeadline: term.advisingDeadline.toISOString(),
  swapDeadline: term.swapDeadline.toISOString(),
  createdAt: term.createdAt,
  updatedAt: term.updatedAt,
});

const NOT_FOUND = 'Academic term not found.';

// Every field a client may set, in the order they are checked.
const TERM_FIELDS = ['season', 'academicYear', ...Object.keys(DAY_FIELDS), ...Object.keys(DEADLINE_FIELDS)];

const isBlank = (value) => value === undefined || value === null || value === '';
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// Reads only the known fields of a request body and checks them; anything else (createdBy, _id, ...) is
// ignored. Throws a 400 naming the first problem. Used by both create (Req 16) and update (Req 17), so a
// term always obeys the same rules.
function parseTermInput(body) {
  const input = isPlainObject(body) ? body : {};

  const season = typeof input.season === 'string' ? input.season.trim() : '';
  if (!season) throw new AppError(400, 'Season is required.');
  if (!SEASONS.includes(season)) throw new AppError(400, 'Season must be Winter, Spring or Summer.');

  const academicYear = typeof input.academicYear === 'string' ? input.academicYear.trim() : '';
  if (!academicYear) throw new AppError(400, 'Academic year is required.');
  if (!isValidAcademicYear(academicYear)) {
    throw new AppError(400, 'Academic year must be two consecutive years, like 2026/2027.');
  }

  const dates = {};
  for (const [field, label] of Object.entries(DAY_FIELDS)) {
    if (isBlank(input[field])) throw new AppError(400, `${label} is required.`);
    dates[field] = parseCalendarDay(input[field]);
    if (!dates[field]) throw new AppError(400, `${label} must be a valid date (YYYY-MM-DD).`);
  }
  for (const [field, label] of Object.entries(DEADLINE_FIELDS)) {
    if (isBlank(input[field])) throw new AppError(400, `${label} is required.`);
    dates[field] = parseDateTime(input[field]);
    if (!dates[field]) throw new AppError(400, `${label} must be a valid date and time.`);
  }

  const [problem] = getDateOrderProblems(dates);
  if (problem) throw new AppError(400, problem.message);

  return { season, academicYear, ...dates };
}

const alreadyExists = (data) => `${termLabel(data)} already exists.`;

// At most one term per season and academic year, and no two terms whose dates overlap (each starts on or
// before the day the other ends). `excludeId` is the term being updated, so it never conflicts with itself.
async function assertNoConflicts(data, excludeId) {
  const otherTerms = excludeId ? { _id: { $ne: excludeId } } : {};

  if (await AcademicTerm.exists({ academicYear: data.academicYear, season: data.season, ...otherTerms })) {
    throw new AppError(409, alreadyExists(data));
  }
  const overlapping = await AcademicTerm.findOne({
    termStart: { $lte: data.termEnd },
    termEnd: { $gte: data.termStart },
    ...otherTerms,
  });
  if (overlapping) {
    throw new AppError(
      409,
      `These dates overlap ${termLabel(overlapping)} (${formatDay(overlapping.termStart)} to ${formatDay(overlapping.termEnd)}).`,
    );
  }
}

// Req 16: an Administrator creates a term. `admin` is the authenticated user (req.user), recorded as the creator.
async function createTerm(body, admin) {
  const data = parseTermInput(body);
  await assertNoConflicts(data);

  try {
    return toDto(await AcademicTerm.create({ ...data, createdBy: admin._id }));
  } catch (err) {
    // Two requests for the same term at the same moment: the unique index stops the second one.
    if (err.code === 11000) throw new AppError(409, alreadyExists(data));
    throw err;
  }
}

// Req 17: an Administrator updates a term. Any of its fields may change (season and academic year too);
// fields left out of the body keep their current values. The merged term must pass exactly the same checks
// as a new one. A moved deadline takes effect at once, because assertBeforeDeadline reads the stored term.
async function updateTerm(id, body) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, NOT_FOUND);

  const changes = isPlainObject(body)
    ? Object.fromEntries(TERM_FIELDS.filter((field) => field in body).map((field) => [field, body[field]]))
    : {};
  if (Object.keys(changes).length === 0) throw new AppError(400, 'Nothing to update.');

  const term = await AcademicTerm.findById(id);
  if (!term) throw new AppError(404, NOT_FOUND);

  const data = parseTermInput({ ...toDto(term), ...changes });
  await assertNoConflicts(data, term._id);
  // A course is only offered in its own seasons (Req 22) and advising schedules check the term's season (Req 70), so
  // changing the season under existing offerings would make every one of them, and the schedules using them, invalid.
  if (data.season !== term.season) {
    const offerings = await CourseOffering.countDocuments({ academicTerm: term._id });
    if (offerings > 0) {
      throw new AppError(
        409,
        `${termLabel(term)} has ${offerings} course offering${offerings === 1 ? '' : 's'}, so its season can't change. ` +
          `Delete ${offerings === 1 ? 'it' : 'them'} first, or create a new term instead.`,
      );
    }
  }

  term.set(data);
  try {
    await term.save();
  } catch (err) {
    // Another update claimed this season and academic year at the same moment.
    if (err.code === 11000) throw new AppError(409, alreadyExists(data));
    throw err;
  }
  return toDto(term);
}

// Newest term first.
async function listTerms() {
  const terms = await AcademicTerm.find().sort({ termStart: -1 });
  return terms.map(toDto);
}

const DEADLINES = Object.freeze({
  advising: { field: 'advisingDeadline', name: 'advising deadline' },
  swap: { field: 'swapDeadline', name: 'schedule swap deadline' },
});

// Req 16: "Affected actions are blocked after their applicable deadline." Later requirements call
// assertBeforeDeadline(term, kind) before acting, so every deadline is enforced the same way:
//   'advising' — advising-season actions, e.g. slot-change requests (Req 40) and preferences (Req 57)
//   'swap'     — normal students' whole-schedule swaps (Req 35, 37)
// `term` may be an AcademicTerm document or a DTO from this service; `now` is only passed by tests.
function isDeadlinePassed(term, kind, now = new Date()) {
  const deadline = DEADLINES[kind];
  if (!deadline) throw new Error(`Unknown deadline kind: ${kind}`);
  return now > new Date(term[deadline.field]);
}

function assertBeforeDeadline(term, kind, now = new Date()) {
  if (isDeadlinePassed(term, kind, now)) {
    throw new AppError(403, `The ${DEADLINES[kind].name} for ${termLabel(term)} has passed.`);
  }
}

module.exports = { parseTermInput, createTerm, updateTerm, listTerms, isDeadlinePassed, assertBeforeDeadline };
