const mongoose = require('mongoose');
const ScheduleActivity = require('../models/ScheduleActivity');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');

const { ACTIVITY_ACTIONS, STAFF_ROLES } = ScheduleActivity;

// Newest N only, like notifications and the wallet: one response must never grow without bound.
// `total` is returned next to the entries so the page can say when older ones are not shown.
const LIST_LIMIT = 200;

const isId = (value) => mongoose.isValidObjectId(value);

// The shape sent to the client: exactly what Req 123 lists for each entry.
const toDto = (entry) => ({
  id: entry.id,
  student: { id: String(entry.student), studentId: entry.studentId, fullName: entry.studentName },
  action: entry.action,
  scheduleVersion: entry.scheduleVersion,
  staff: { fullName: entry.staff.fullName, email: entry.staff.email, role: entry.staff.role },
  reason: entry.reason ?? null,
  createdAt: entry.createdAt,
});

// ---- Recording (called by the processing and reopening code, Req 81 & 82) --------------------------

// Writes one history entry. This is the only way entries are created: there is no endpoint for it, so
// nobody can add, change or remove history by hand ("the system records entries automatically").
//
//   student          the Advising Student whose schedule it is (a User document or its id)
//   action           ACTIVITY_ACTIONS.PROCESSED or ACTIVITY_ACTIONS.REOPENED
//   scheduleVersion  which version of the schedule was processed or reopened (1, 2, 3, ...)
//   staff            the Advisor or Coordinator who did it (req.user, or its id)
//   reason           required for a reopening, ignored for processing
//   session          optional: pass the caller's transaction session so the entry is saved only if
//                    the processing or reopening itself is saved
async function record({ student, action, scheduleVersion, staff, reason }, { session } = {}) {
  if (!Object.values(ACTIVITY_ACTIONS).includes(action)) {
    throw new AppError(400, 'Unknown schedule activity action.');
  }
  if (!Number.isInteger(scheduleVersion) || scheduleVersion < 1) {
    throw new AppError(400, 'Schedule version must be a whole number starting from 1.');
  }

  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (action === ACTIVITY_ACTIONS.REOPENED && !trimmedReason) {
    throw new AppError(400, 'A reason is required to reopen a schedule.');
  }
  if (trimmedReason.length > 500) throw new AppError(400, 'The reason must be 500 characters or fewer.');

  // Both accounts are read again here rather than trusted from the caller, so an entry can only ever
  // name a real Advising Student and a real Advisor or Coordinator.
  const [studentDoc, staffDoc] = await Promise.all([
    User.findById(student?._id ?? student).select('fullName studentId role').session(session ?? null),
    User.findById(staff?._id ?? staff).select('fullName email role').session(session ?? null),
  ]);
  if (!studentDoc || studentDoc.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(404, 'Advising student not found.');
  }
  if (!staffDoc || !STAFF_ROLES.includes(staffDoc.role)) {
    throw new AppError(403, 'Only an Advisor or a Coordinator can process or reopen a schedule.');
  }

  const [entry] = await ScheduleActivity.create(
    [
      {
        student: studentDoc._id,
        studentId: studentDoc.studentId ?? '',
        studentName: studentDoc.fullName,
        action,
        scheduleVersion,
        staff: { user: staffDoc._id, fullName: staffDoc.fullName, email: staffDoc.email, role: staffDoc.role },
        reason: action === ACTIVITY_ACTIONS.REOPENED ? trimmedReason : undefined,
      },
    ],
    { session },
  );
  return entry;
}

// Shorthands so the calling code reads as what happened.
const recordProcessed = (details, options) => record({ ...details, action: ACTIVITY_ACTIONS.PROCESSED }, options);
const recordReopened = (details, options) => record({ ...details, action: ACTIVITY_ACTIONS.REOPENED }, options);

// ---- Filtering (Req 124) ---------------------------------------------------------------------------

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

// A date from the query string: a full date and time (what the page sends, so a "day" is the day in the
// viewer's own time zone), or a plain YYYY-MM-DD, read as the start (`from`) or the end (`to`) of that UTC day.
function parseDate(value, label, { endOfDay = false } = {}) {
  if (typeof value !== 'string') throw new AppError(400, `The "${label}" date is not a valid date.`);
  const date = new Date(DAY_ONLY.test(value) && endOfDay ? `${value}T23:59:59.999Z` : value);
  if (Number.isNaN(date.getTime())) throw new AppError(400, `The "${label}" date is not a valid date.`);
  return date;
}

// Req 125: the longest search text accepted; longer is refused rather than cut short.
const MAX_SEARCH_LENGTH = 100;

// So the text is matched as typed: "." in an email must not mean "any character".
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Turns ?action=&from=&to=&search= into a database filter. A missing or empty value means "do not filter by this";
// anything else that is not understood is refused rather than silently ignored, so a filter never
// quietly shows more than was asked for.
function parseFilters(query = {}) {
  const filter = {};
  const given = (value) => value !== undefined && value !== '';

  if (given(query.action)) {
    if (!Object.values(ACTIVITY_ACTIONS).includes(query.action)) {
      throw new AppError(400, 'Action type must be "processed" or "reopened".');
    }
    filter.action = query.action;
  }

  const from = given(query.from) ? parseDate(query.from, 'from') : null;
  const to = given(query.to) ? parseDate(query.to, 'to', { endOfDay: true }) : null;
  if (from && to && from > to) throw new AppError(400, 'The "from" date must not be after the "to" date.');
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lte = to;
  }

  // Req 125: part of a student ID, a staff member's name or a staff member's GUC email, in any letter case.
  // The student's name is searched too, since it is the first thing people type.
  if (given(query.search)) {
    if (typeof query.search !== 'string') throw new AppError(400, 'Search text is not valid.');
    const text = query.search.trim();
    if (text.length > MAX_SEARCH_LENGTH) {
      throw new AppError(400, `Search text must be ${MAX_SEARCH_LENGTH} characters or fewer.`);
    }
    if (text) {
      const pattern = new RegExp(escapeRegex(text), 'i');
      filter.$or = [
        { studentId: pattern },
        { studentName: pattern },
        { 'staff.fullName': pattern },
        { 'staff.email': pattern },
      ];
    }
  }
  return filter;
}

// ---- Reading (Req 123) -----------------------------------------------------------------------------

async function list(filter) {
  const [entries, total] = await Promise.all([
    ScheduleActivity.find(filter).sort({ createdAt: -1, _id: -1 }).limit(LIST_LIMIT),
    ScheduleActivity.countDocuments(filter),
  ]);
  return { entries: entries.map(toDto), total };
}

// The global history page: every advising student's entries, newest first, narrowed by the filters.
const listAll = async (query) => list(parseFilters(query));

// From a selected student's details: only that student's entries. Only Advising Students have an
// advising schedule, so any other id (a normal student, a staff account, a made-up id) is "not found".
async function listForStudent(studentId, query) {
  const filters = parseFilters(query);
  const student = isId(studentId)
    ? await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }).select('fullName studentId')
    : null;
  if (!student) throw new AppError(404, 'Advising student not found.');

  const history = await list({ ...filters, student: student._id });
  return { student: { id: student.id, studentId: student.studentId ?? null, fullName: student.fullName }, ...history };
}

module.exports = { record, recordProcessed, recordReopened, listAll, listForStudent, ACTIVITY_ACTIONS, LIST_LIMIT };
