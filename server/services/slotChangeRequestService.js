const mongoose = require('mongoose');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const AdvisingDraft = require('../models/AdvisingDraft');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { runTransaction } = require('../utils/runTransaction');
const { ROLES } = require('../constants/roles');
const { SLOT_TYPES } = require('../utils/offeringRules');
const { DRAFT_STATUS, slotDto, describeSlot } = require('../utils/advisingScheduleRules');
const { timesOverlap } = require('../utils/templateRules');
const { termLabel, parseCalendarDay } = require('../utils/termRules');
const { applySlotDeltas } = require('./seatService');
const {
  SLOT_CHANGE_STATUS,
  CHANGE_REQUEST_PENDING,
  SLOT_CHANGE_REQUEST_TYPE,
  MAX_NOTE_LENGTH,
} = require('../utils/slotChangeRules');
const { assertBeforeDeadline, isDeadlinePassed } = require('./termService');
const staffNotificationService = require('./staffNotificationService');

// Req 40-42: an Advising Student's slot-change requests on their completed schedule (AdvisingDraft, Req 75-81).
// Every function takes the authenticated user (from the verified token), never a student id from the request: a
// student only ever acts on their own schedule and their own requests. The schedule itself never changes here; only
// the Advisor or Coordinator's approval does (Req 48).

const isId = (value) => mongoose.isObjectIdOrHexString(value);
const idOf = (value) => String(value?._id ?? value);

const { PENDING, APPROVED, REJECTED, WITHDRAWN } = SLOT_CHANGE_STATUS;

// The blocking step (Req 6) while the student waits on their Advisor, and while the Advisor waits on the student
// (as markReady sets it).
const ADVISOR_REVIEW = 'Advisor review';
const STUDENT_REVIEW = 'Student review';

// ---------------------------------------------------------------------------------------------------------
// Shapes sent to the client
// ---------------------------------------------------------------------------------------------------------

const REQUEST_POPULATE = [
  { path: 'academicTerm', select: 'season academicYear' },
  { path: 'course', select: 'code name' },
  { path: 'respondedBy', select: 'fullName role' },
];

// A slot snapshot (or an offering's slot) as the client sees it: which group it is and when and where it meets.
// Seat counts are left out: comparing alternatives and their seats is the Advisor's side (Req 47).
const slotView = (type, slot) =>
  slot && {
    id: idOf(slot.slotId ?? slot._id),
    type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
  };

// Req 41: one of the signed-in student's own requests. The response (Req 48) is included once the Advisor or
// Coordinator has answered it: who (name and role), when and their note, and for an Approved request the exact
// replacement slot.
const ownRequestDto = (request) => ({
  id: request.id,
  status: request.status,
  term: request.academicTerm?.season ? termLabel(request.academicTerm) : null,
  course: request.course?.code
    ? { id: String(request.course._id), code: request.course.code, name: request.course.name }
    : null,
  componentType: request.componentType,
  currentSlot: slotView(request.componentType, request.currentSlot),
  note: request.note,
  response: request.respondedAt
    ? {
        note: request.responseNote,
        respondedAt: request.respondedAt,
        respondedBy: request.respondedBy ? { fullName: request.respondedBy.fullName, role: request.respondedBy.role } : null,
      }
    : null,
  replacementSlot: request.status === APPROVED ? slotView(request.componentType, request.replacementSlot) : null,
  createdAt: request.createdAt,
  withdrawnAt: request.withdrawnAt,
});

// ---------------------------------------------------------------------------------------------------------
// Shared checks
// ---------------------------------------------------------------------------------------------------------

const NOT_READY =
  "Your schedule isn't ready for your review yet. You can request a slot change once your Advisor or Coordinator marks it ready.";
const NOT_IN_SCHEDULE = 'Choose a course from your schedule.';
// The page reloads itself after these refusals (403/404/409), so they never ask the student to reload it.
const CHANGED_MEANWHILE = 'Your schedule changed while saving. Please try again.';

const termText = (term) => (term?.season ? termLabel(term) : 'term');

// The schedule the student sees on My schedule (advisingDraftService.studentSchedule picks it the same way): their
// newest advising draft.
const latestDraftOf = (studentId, session = null) =>
  AdvisingDraft.findOne({ student: studentId }).sort({ createdAt: -1 }).session(session);

// Why the student can't request a slot change right now, as the AppError to refuse with, or null when they can.
// Req 40: only while their completed schedule is Ready for Student Review (Req 80) and before its term's advising
// deadline (Req 16). A draft that isn't ready yet is never described: the student may not see it (Req 31).
function whyUnavailable(draft, term) {
  if (!draft || !term || draft.status === DRAFT_STATUS.DRAFT) return new AppError(409, NOT_READY);
  if (draft.status === DRAFT_STATUS.PROCESSED) {
    return new AppError(409, `Your ${termText(term)} schedule is processed, so slot changes can no longer be requested.`);
  }
  if (draft.status !== DRAFT_STATUS.READY) return new AppError(409, NOT_READY);
  try {
    assertBeforeDeadline(term, 'advising'); // the one wording and status every deadline uses (Req 16)
  } catch (error) {
    return error;
  }
  return null;
}

// The same per-student write the advising workflow makes (lockStudent in advisingScheduleWorkflowService), so a
// request and a staff action on the student's schedule (marking it ready, processing or reopening it) never
// interleave: MongoDB lets one commit and re-runs the other against it.
async function lockStudent(studentId, session) {
  const { modifiedCount } = await User.updateOne(
    { _id: studentId, isActive: true, role: ROLES.ADVISING_STUDENT },
    { $inc: { __v: 1 } },
    { session },
  );
  if (modifiedCount !== 1) throw new AppError(403, 'Only active Advising Students can make slot-change requests.');
}

// Runs `work(session)` in a MongoDB transaction. On a write conflict the helper re-runs `work` from the start, so
// it re-reads what the other writer committed; if the conflict outlasts its retries, the student gets a 409.
async function inTransaction(work) {
  try {
    return await runTransaction(work);
  } catch (error) {
    if (error?.errorLabels?.includes?.('TransientTransactionError') || error?.code === 112) {
      throw new AppError(409, CHANGED_MEANWHILE);
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Req 40: submit a request
// ---------------------------------------------------------------------------------------------------------

function parseNote(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new AppError(400, 'The preference note must be text.');
  const note = value.trim();
  if (note.length > MAX_NOTE_LENGTH) {
    throw new AppError(400, `Keep the preference note to ${MAX_NOTE_LENGTH} characters or fewer.`);
  }
  return note || null;
}

// body: { courseId, componentType, currentSlotId, note? }. Ids are only checked for shape here; whether they name
// the student's own course and current slot is checked against the schedule itself.
function parseSubmission(body) {
  const { courseId, componentType, currentSlotId, note } = body ?? {};
  if (!isId(courseId)) throw new AppError(400, NOT_IN_SCHEDULE);
  if (!SLOT_TYPES.includes(componentType)) throw new AppError(400, 'Component type must be lecture, tutorial or lab.');
  if (!isId(currentSlotId)) throw new AppError(400, 'Choose the slot you want changed.');
  return { courseId: String(courseId), componentType, currentSlotId: String(currentSlotId), note: parseNote(note) };
}

const alreadyPending = (code, type) =>
  `You already have a pending request to change your ${code} ${type} slot. Withdraw it before submitting another.`;

const snapshotOf = (slot) => ({
  slotId: slot._id,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
});

// The student names a course of their schedule, a component type and the slot of that type assigned to them now,
// and may add a preference note. They never choose the replacement. Everything is checked inside one transaction,
// against the schedule as it is at that moment:
//   - the student is an active Advising Student, and their schedule is Ready for Student Review
//   - its term's advising deadline hasn't passed
//   - the course is in the schedule and its offering is published (Req 27)
//   - the slot is the one of that type assigned to them, not a slot of another course, type or student
//   - no request for that slot is already Pending
async function submitRequest(user, body) {
  const input = parseSubmission(body);

  let requestId;
  try {
    await inTransaction(async (session) => {
      await lockStudent(user._id, session);
      const draft = await latestDraftOf(user._id, session);
      const term = draft && (await AcademicTerm.findById(draft.academicTerm).session(session));
      const unavailable = whyUnavailable(draft, term);
      if (unavailable) throw unavailable;

      const entry = draft.courses.find((item) => idOf(item.course) === input.courseId);
      if (!entry) throw new AppError(400, NOT_IN_SCHEDULE);
      const offering = await CourseOffering.findById(entry.offering).populate('course', 'code name').session(session);
      if (!offering?.course) throw new AppError(400, NOT_IN_SCHEDULE);
      const { code } = offering.course;
      if (!offering.published) {
        throw new AppError(409, `The ${code} offering isn't published, so its slots can't be changed right now.`);
      }

      const assigned = entry.slots.some((slotId) => idOf(slotId) === input.currentSlotId);
      const slot = assigned ? offering.slots.id(input.currentSlotId) : null;
      if (!slot || slot.type !== input.componentType) {
        throw new AppError(409, `That isn't your current ${code} ${input.componentType} slot.`);
      }

      const pending = await SlotChangeRequest.exists({
        draft: draft._id,
        offering: offering._id,
        componentType: input.componentType,
        status: PENDING,
      }).session(session);
      if (pending) throw new AppError(409, alreadyPending(code, input.componentType));

      const [created] = await SlotChangeRequest.create(
        [
          {
            student: user._id,
            draft: draft._id,
            academicTerm: term._id,
            course: entry.course,
            offering: offering._id,
            componentType: input.componentType,
            currentSlot: snapshotOf(slot),
            note: input.note,
          },
        ],
        { session },
      );
      requestId = created._id;

      // Req 6: the student's workflow now waits on their Advisor, which also keeps the schedule from being processed
      // (Req 81). Only the review status this request moves on from is replaced, never an unrelated one such as an
      // extra-hours approval.
      await User.updateOne(
        { _id: user._id, scheduleStatus: { $in: [DRAFT_STATUS.READY, CHANGE_REQUEST_PENDING] } },
        { $set: { scheduleStatus: CHANGE_REQUEST_PENDING, blockingStep: ADVISOR_REVIEW, pendingRequestType: SLOT_CHANGE_REQUEST_TYPE } },
        { session },
      );
    });
  } catch (error) {
    // The unique index (one Pending request per slot): another submission for this slot got in first.
    if (error?.code === 11000) {
      throw new AppError(409, 'You already have a pending request for this slot. Withdraw it before submitting another.');
    }
    throw error;
  }

  // Req 119: notify the student's assigned Advisor once the submission commits.
  await staffNotificationService.slotChangeSubmitted(requestId);

  return ownRequestDto(await SlotChangeRequest.findById(requestId).populate(REQUEST_POPULATE));
}

// ---------------------------------------------------------------------------------------------------------
// Req 41: the student's own requests (and what the request form needs)
// ---------------------------------------------------------------------------------------------------------

// Each lecture, tutorial and lab slot assigned in the schedule, by course code and then lecture, tutorial, lab, with
// the id of the Pending request for it, if any. Courses whose offering isn't published are left out (Req 27).
async function assignedSlots(draft) {
  const [offerings, pending] = await Promise.all([
    CourseOffering.find({ _id: { $in: draft.courses.map((entry) => entry.offering) } }).populate('course', 'code name'),
    SlotChangeRequest.find({ draft: draft._id, status: PENDING }).select('offering componentType'),
  ]);
  const byId = new Map(offerings.map((offering) => [offering.id, offering]));
  const pendingFor = new Map(pending.map((request) => [`${idOf(request.offering)}:${request.componentType}`, request.id]));

  return draft.courses
    .flatMap((entry) => {
      const offering = byId.get(idOf(entry.offering));
      if (!offering?.course || !offering.published) return [];
      return entry.slots
        .map((slotId) => offering.slots.id(slotId))
        .filter(Boolean)
        .map((slot) => ({
          course: { id: idOf(entry.course), code: offering.course.code, name: offering.course.name },
          componentType: slot.type,
          slot: slotView(slot.type, slot),
          pendingRequestId: pendingFor.get(`${offering.id}:${slot.type}`) ?? null,
        }));
    })
    .sort(
      (a, b) =>
        a.course.code.localeCompare(b.course.code, 'en', { numeric: true }) ||
        SLOT_TYPES.indexOf(a.componentType) - SLOT_TYPES.indexOf(b.componentType),
    );
}

// The schedule the student could ask about, as the request form needs it: its term, status and advising deadline
// (so the page can say when requests close before the student acts), whether a request can be made now and, if not,
// why, and when it can, each assigned slot. A schedule that isn't ready for review yet is never described (Req 31).
async function scheduleView(draft, term) {
  const unavailable = whyUnavailable(draft, term);
  const visible = Boolean(draft && term && draft.status !== DRAFT_STATUS.DRAFT);
  return {
    term: visible ? termLabel(term) : null,
    status: visible ? draft.status : null,
    advisingDeadline: visible ? term.advisingDeadline : null,
    advisingDeadlinePassed: visible ? isDeadlinePassed(term, 'advising') : false,
    canRequest: !unavailable,
    unavailableReason: unavailable?.message ?? null,
    slots: unavailable ? [] : await assignedSlots(draft),
  };
}

// Req 40 & 41: { schedule, requests }, for the signed-in student only (the queries name them). `requests` is every
// request they made, any status, newest first, each with the Advisor or Coordinator's response once there is one.
async function listOwnRequests(user) {
  const draft = await latestDraftOf(user._id);
  const term = draft && (await AcademicTerm.findById(draft.academicTerm));
  const [schedule, requests] = await Promise.all([
    scheduleView(draft, term),
    SlotChangeRequest.find({ student: user._id }).populate(REQUEST_POPULATE).sort({ createdAt: -1, _id: -1 }),
  ]);
  return { schedule, requests: requests.map(ownRequestDto) };
}

// ---------------------------------------------------------------------------------------------------------
// Req 42: withdraw a Pending request
// ---------------------------------------------------------------------------------------------------------

const REQUEST_NOT_FOUND = 'Slot-change request not found.';

const CANNOT_WITHDRAW = Object.freeze({
  [SLOT_CHANGE_STATUS.APPROVED]: 'This request has already been approved, so it can no longer be withdrawn.',
  [SLOT_CHANGE_STATUS.REJECTED]: 'This request has already been rejected, so it can no longer be withdrawn.',
  [SLOT_CHANGE_STATUS.WITHDRAWN]: 'This request has already been withdrawn.',
});

// Req 6: the workflow status belongs to the student, not to one schedule, so it stays "Change Request Pending" while
// any of their requests, in any term, is Pending. Once none is, it goes back to the review it moved on from: only the
// status the requests set is replaced, and only while the schedule the student sees (their newest) is still Ready for
// Student Review.
//
// The "Slot change" request type only says a slot change is waiting, so it is cleared whatever the status is by now:
// staff starting another term's schedule meanwhile, for example, sets the status to Draft but leaves the type.
async function releaseWorkflow(studentId, session) {
  if (await SlotChangeRequest.exists({ student: studentId, status: PENDING }).session(session)) return;
  await User.updateOne(
    { _id: studentId, pendingRequestType: SLOT_CHANGE_REQUEST_TYPE },
    { $unset: { pendingRequestType: '' } },
    { session },
  );
  const draft = await latestDraftOf(studentId, session);
  if (draft?.status !== DRAFT_STATUS.READY) return;
  await User.updateOne(
    { _id: studentId, scheduleStatus: CHANGE_REQUEST_PENDING },
    { $set: { scheduleStatus: DRAFT_STATUS.READY, blockingStep: STUDENT_REVIEW } },
    { session },
  );
}

// Only the student's own request, and only while it is Pending: an Approved, Rejected or already Withdrawn one is
// refused with why. A request that doesn't exist and one of another student's look the same (404). Withdrawing isn't
// tied to the advising deadline: it only takes back a question, and leaves the schedule as it is.
//
// In one transaction that starts with the per-student write, re-reading the request inside it, so a withdrawal can't
// interleave with a submission or the Advisor's answer (Req 48): whichever commits second sees the first.
async function withdrawRequest(user, requestId) {
  if (!isId(requestId)) throw new AppError(404, REQUEST_NOT_FOUND);

  await inTransaction(async (session) => {
    await lockStudent(user._id, session);
    const request = await SlotChangeRequest.findOne({ _id: requestId, student: user._id }).session(session);
    if (!request) throw new AppError(404, REQUEST_NOT_FOUND);
    if (request.status !== PENDING) {
      throw new AppError(409, CANNOT_WITHDRAW[request.status] ?? 'This request can no longer be withdrawn.');
    }

    const { modifiedCount } = await SlotChangeRequest.updateOne(
      { _id: request._id, student: user._id, status: PENDING },
      { $set: { status: WITHDRAWN, withdrawnAt: new Date() } },
      { session },
    );
    if (modifiedCount !== 1) throw new AppError(409, CHANGED_MEANWHILE);
    await releaseWorkflow(user._id, session);
  });

  // Req 119: notify the student's assigned Advisor once the withdrawal commits.
  await staffNotificationService.slotChangeWithdrawn(requestId);

  return ownRequestDto(await SlotChangeRequest.findById(requestId).populate(REQUEST_POPULATE));
}

// ---------------------------------------------------------------------------------------------------------
// Req 43-45: Advisor / Coordinator list, search and filter of advising-student slot-change requests
// ---------------------------------------------------------------------------------------------------------

const ALL_STATUSES = Object.values(SLOT_CHANGE_STATUS);
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SEARCH_LENGTH = 100;
const asText = (value) => (typeof value === 'string' ? value.trim() : '');
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STAFF_POPULATE = [
  ...REQUEST_POPULATE,
  {
    path: 'student',
    select: 'studentId fullName email advisor',
    populate: { path: 'advisor', select: 'fullName email' },
  },
];

const staffRequestDto = (request) => ({
  ...ownRequestDto(request),
  student: request.student?._id
    ? {
        id: idOf(request.student),
        studentId: request.student.studentId ?? null,
        fullName: request.student.fullName,
        email: request.student.email,
      }
    : null,
  advisor: request.student?.advisor?._id
    ? {
        id: idOf(request.student.advisor),
        fullName: request.student.advisor.fullName,
        email: request.student.advisor.email,
      }
    : null,
});

// Req 43: an Advisor sees only requests from their assigned advising students; a Coordinator may see all.
async function staffScopeFilter(user, advisorFilter) {
  const advisorId = asText(advisorFilter);
  if (advisorId && !isId(advisorId)) throw new AppError(400, 'Invalid advisor id.');

  if (user.role === ROLES.ADVISOR) {
    // An Advisor can never widen their view to another Advisor's students.
    if (advisorId && advisorId !== user.id) return { student: { $in: [] } };
    const assigned = await User.find({ role: ROLES.ADVISING_STUDENT, advisor: user._id }).select('_id');
    return { student: { $in: assigned.map((s) => s._id) } };
  }

  if (user.role === ROLES.COORDINATOR) {
    if (!advisorId) return {};
    const assigned = await User.find({ role: ROLES.ADVISING_STUDENT, advisor: advisorId }).select('_id');
    return { student: { $in: assigned.map((s) => s._id) } };
  }

  throw new AppError(403, 'Only Advisors and Coordinators may view advising-student slot-change requests.');
}

// Req 45: status, course and submission date range (calendar days, both ends included).
function applyStaffFilters(query, { status, course, submittedFrom, submittedTo } = {}) {
  const statusText = asText(status);
  if (statusText) {
    if (!ALL_STATUSES.includes(statusText)) {
      throw new AppError(400, `Status must be one of: ${ALL_STATUSES.join(', ')}.`);
    }
    query.status = statusText;
  }

  const courseId = asText(course);
  if (courseId) {
    if (!isId(courseId)) throw new AppError(400, 'Invalid course id.');
    query.course = courseId;
  }

  const range = {};
  const fromText = asText(submittedFrom);
  if (fromText) {
    const from = parseCalendarDay(fromText);
    if (!from) throw new AppError(400, 'Submitted from must be a date like 2026-11-01.');
    range.$gte = from;
  }
  const toText = asText(submittedTo);
  if (toText) {
    const to = parseCalendarDay(toText);
    if (!to) throw new AppError(400, 'Submitted to must be a date like 2026-11-30.');
    range.$lt = new Date(to.getTime() + DAY_MS);
  }
  if (range.$gte && range.$lt && range.$gte >= range.$lt) {
    throw new AppError(400, 'Submitted from must be on or before submitted to.');
  }
  if (Object.keys(range).length > 0) query.createdAt = range;
  return query;
}

// Req 44: search by student ID, student name or course code (plain text, case-insensitive substring).
async function applyStaffSearch(query, search) {
  const text = asText(search);
  if (!text) return query;
  if (text.length > MAX_SEARCH_LENGTH) {
    throw new AppError(400, `Search text must be ${MAX_SEARCH_LENGTH} characters or fewer.`);
  }
  const pattern = new RegExp(escapeRegex(text), 'i');
  const [matchingStudents, matchingCourses] = await Promise.all([
    User.find({ role: ROLES.ADVISING_STUDENT, $or: [{ studentId: pattern }, { fullName: pattern }] }).select('_id'),
    Course.find({ code: pattern }).select('_id'),
  ]);
  const searchClause = {
    $or: [
      { student: { $in: matchingStudents.map((s) => s._id) } },
      { course: { $in: matchingCourses.map((c) => c._id) } },
    ],
  };
  return { $and: [query, searchClause] };
}

// Filter options scoped to what the signed-in Advisor or Coordinator is allowed to view.
async function getStaffFilterOptions(user, baseScope) {
  const [courseIds, advisorDocs] = await Promise.all([
    SlotChangeRequest.distinct('course', baseScope),
    user.role === ROLES.COORDINATOR
      ? User.find({ role: ROLES.ADVISOR, isActive: true, isAdvisorInSystem: true })
          .select('fullName email')
          .sort({ fullName: 1 })
      : Promise.resolve([{ _id: user._id, id: user.id, fullName: user.fullName, email: user.email }]),
  ]);

  const courses = await Course.find({ _id: { $in: courseIds } }).select('code name');
  courses.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));

  // For Coordinators, also include any Advisor assigned to a student with an existing request even if later removed.
  let advisors = advisorDocs.map((a) => ({ id: idOf(a), fullName: a.fullName, email: a.email }));
  if (user.role === ROLES.COORDINATOR) {
    const requestStudentIds = await SlotChangeRequest.distinct('student', {});
    const assignedAdvisorIds = await User.distinct('advisor', { _id: { $in: requestStudentIds }, advisor: { $ne: null } });
    const known = new Set(advisors.map((a) => a.id));
    const missingIds = assignedAdvisorIds.map(String).filter((id) => !known.has(id));
    if (missingIds.length > 0) {
      const extraAdvisors = await User.find({ _id: { $in: missingIds } }).select('fullName email');
      advisors = [...advisors, ...extraAdvisors.map((a) => ({ id: a.id, fullName: a.fullName, email: a.email }))]
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
    }
  }

  return {
    statuses: ALL_STATUSES,
    advisors,
    courses: courses.map((c) => ({ id: c.id, code: c.code, name: c.name })),
  };
}

// Req 43-45: list, search and filter advising-student slot-change requests for Advisors and Coordinators.
async function listForStaff(user, filters = {}) {
  const baseScope = await staffScopeFilter(user, undefined);
  const scopedQuery = await staffScopeFilter(user, filters.advisor);
  applyStaffFilters(scopedQuery, filters);
  const finalQuery = await applyStaffSearch(scopedQuery, filters.search);

  const [requests, filterOptions] = await Promise.all([
    SlotChangeRequest.find(finalQuery).populate(STAFF_POPULATE).sort({ createdAt: -1, _id: -1 }),
    getStaffFilterOptions(user, baseScope),
  ]);

  return {
    requests: requests.map(staffRequestDto),
    filterOptions,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Req 46-48: staff details, alternative slot comparison (seats & clashes), and atomic approve/reject
// ---------------------------------------------------------------------------------------------------------

const MAX_RESPONSE_NOTE_LENGTH = 1000;
const DECISIONS = Object.freeze({ approve: APPROVED, reject: REJECTED });

function assertCanAccessStaffRequest(user, request) {
  if (!request) throw new AppError(404, REQUEST_NOT_FOUND);
  if (user.role === ROLES.COORDINATOR) return;
  if (user.role === ROLES.ADVISOR) {
    const advisorId = request.student?.advisor ? idOf(request.student.advisor) : null;
    if (advisorId === user.id) return;
    throw new AppError(404, REQUEST_NOT_FOUND);
  }
  throw new AppError(403, 'Only Advisors and Coordinators may review advising-student slot-change requests.');
}

// Loads every currently assigned slot of the student's draft except the slot(s) for the component being changed.
async function otherScheduledSlots(draft, targetOfferingId, excludedSlotIds, session = null) {
  if (!draft?.courses?.length) return [];
  const excluded = new Set(
    (Array.isArray(excludedSlotIds) ? excludedSlotIds : [excludedSlotIds]).filter(Boolean).map(String)
  );
  const offeringIds = [...new Set(draft.courses.map((entry) => idOf(entry.offering)))];
  const offerings = await CourseOffering.find({ _id: { $in: offeringIds } })
    .populate('course', 'code name')
    .session(session);
  const byId = new Map(offerings.map((offering) => [offering.id, offering]));

  const slots = [];
  for (const entry of draft.courses) {
    const offering = byId.get(idOf(entry.offering));
    if (!offering?.course) continue;
    for (const slotId of entry.slots) {
      if (idOf(entry.offering) === String(targetOfferingId) && excluded.has(idOf(slotId))) continue;
      const slot = offering.slots.id(slotId);
      if (slot) {
        slots.push({
          offeringId: offering.id,
          course: { id: idOf(offering.course), code: offering.course.code, name: offering.course.name },
          code: offering.course.code,
          slot,
        });
      }
    }
  }
  return slots;
}

function whyStaffCannotDecide(request, draft, term, offering) {
  if (request.status !== PENDING) {
    return `This request has already been ${request.status.toLowerCase()}.`;
  }
  if (!draft || draft.status !== DRAFT_STATUS.READY) {
    return 'This schedule is no longer Ready for Student Review.';
  }
  if (!term) return 'The academic term for this schedule could not be found.';
  if (isDeadlinePassed(term, 'advising')) return 'The advising deadline has passed.';
  if (!offering || !offering.published) return 'This course offering is not published.';
  return null;
}

// Req 46 & 47: open one slot-change request's details and compare the student's current slot against every
// alternative slot of the same component type, showing remaining seats and timetable clashes.
async function getRequestDetail(user, requestId) {
  if (!isId(requestId)) throw new AppError(404, REQUEST_NOT_FOUND);

  const request = await SlotChangeRequest.findById(requestId).populate(STAFF_POPULATE);
  assertCanAccessStaffRequest(user, request);

  const [draft, term, offering] = await Promise.all([
    AdvisingDraft.findById(request.draft),
    AcademicTerm.findById(request.academicTerm),
    CourseOffering.findById(request.offering).populate('course', 'code name'),
  ]);

  const currentSlotId = idOf(request.currentSlot.slotId);
  const liveCurrent = offering?.slots?.id(currentSlotId) ?? null;
  const currentSlot = liveCurrent
    ? slotDto(liveCurrent)
    : {
        ...slotView(request.componentType, request.currentSlot),
        maxCapacity: null,
        assignedStudentCount: null,
        remainingCapacity: null,
      };

  const others = await otherScheduledSlots(draft, request.offering, [
    currentSlotId,
    request.replacementSlot?.slotId ? idOf(request.replacementSlot.slotId) : null,
  ]);

  const alternatives = offering
    ? offering.slots
        .filter((slot) => slot.type === request.componentType && slot.id !== currentSlotId)
        .sort((a, b) => a.groupNumber - b.groupNumber)
        .map((slot) => {
          const clashing = others.filter((other) => timesOverlap(slot, other.slot));
          const clashes = clashing.map((other) => describeSlot(other.code, other.slot));
          const full = slot.assignedStudentCount >= slot.maxCapacity;
          return {
            ...slotDto(slot),
            full,
            clashes,
            clash: clashes.length > 0 ? clashes.join('; ') : null,
            selectable: !full && clashes.length === 0,
          };
        })
    : [];

  const cannotDecideReason = whyStaffCannotDecide(request, draft, term, offering);

  return {
    request: staffRequestDto(request),
    currentSlot,
    alternatives,
    scheduleSlots: others.map((item) => ({
      course: item.course,
      slot: slotView(item.slot.type, item.slot),
    })),
    draftStatus: draft?.status ?? null,
    advisingDeadline: term?.advisingDeadline ?? null,
    canDecide: !cannotDecideReason,
    cannotDecideReason,
  };
}

function parseOptionalResponseNote(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new AppError(400, 'The response note must be text.');
  const note = value.trim();
  if (note.length > MAX_RESPONSE_NOTE_LENGTH) {
    throw new AppError(400, `Keep the response note to ${MAX_RESPONSE_NOTE_LENGTH} characters or fewer.`);
  }
  return note || null;
}

// Req 48: approve or reject a pending slot-change request with an optional response note.
// Approval requires an exact replacement slot, revalidates capacity and timetable clashes inside the transaction,
// updates the student's Ready for Student Review schedule and both slot capacities atomically (so the final seat
// cannot be double-assigned), and leaves the schedule Ready for Student Review until all pending requests are
// resolved and staff process it.
async function decideRequest(user, requestId, body = {}) {
  if (![ROLES.ADVISOR, ROLES.COORDINATOR].includes(user?.role)) {
    throw new AppError(403, 'Only Advisors and Coordinators may decide slot-change requests.');
  }
  if (!isId(requestId)) throw new AppError(404, REQUEST_NOT_FOUND);

  const normalizedDecision = typeof body.decision === 'string' ? body.decision.trim().toLowerCase() : '';
  const targetStatus = DECISIONS[normalizedDecision];
  if (!targetStatus) throw new AppError(400, 'Decision must be approve or reject.');

  const responseNote = parseOptionalResponseNote(body.note);
  const replacementSlotId = body.replacementSlotId !== undefined && body.replacementSlotId !== null
    ? String(body.replacementSlotId).trim()
    : '';
  if (targetStatus === APPROVED && !isId(replacementSlotId)) {
    throw new AppError(400, 'Choose a replacement slot to approve this request.');
  }

  await inTransaction(async (session) => {
    const request = await SlotChangeRequest.findById(requestId)
      .populate('student', 'advisor role isActive')
      .session(session);
    assertCanAccessStaffRequest(user, request);

    const studentId = request.student._id;
    // Serialize against concurrent submissions, withdrawals, decisions, and schedule processing for this student.
    await User.updateOne({ _id: studentId }, { $inc: { __v: 1 } }, { session });

    // Re-read request after acquiring student lock so concurrent decisions cannot race.
    const fresh = await SlotChangeRequest.findById(request._id).session(session);
    if (!fresh) throw new AppError(404, REQUEST_NOT_FOUND);
    if (fresh.status !== PENDING) {
      throw new AppError(409, `This request has already been ${fresh.status.toLowerCase()}.`);
    }

    const draft = await AdvisingDraft.findById(fresh.draft).session(session);
    const term = await AcademicTerm.findById(fresh.academicTerm).session(session);
    if (!draft || draft.status !== DRAFT_STATUS.READY) {
      throw new AppError(409, 'This schedule is no longer Ready for Student Review.');
    }
    assertBeforeDeadline(term, 'advising');

    if (targetStatus === APPROVED) {
      const entry = draft.courses.find((item) => idOf(item.offering) === idOf(fresh.offering));
      if (!entry) throw new AppError(409, "This course is no longer in the student's schedule.");

      const offering = await CourseOffering.findById(entry.offering).populate('course', 'code name').session(session);
      if (!offering?.course || !offering.published) {
        throw new AppError(409, 'This course offering is not published, so its slots cannot be changed.');
      }

      const currentSlotId = idOf(fresh.currentSlot.slotId);
      const isStillAssigned = entry.slots.some((slotId) => idOf(slotId) === currentSlotId);
      if (!isStillAssigned || !offering.slots.id(currentSlotId)) {
        throw new AppError(409, "The student's current slot changed. Reload the request and try again.");
      }

      const replacement = offering.slots.id(replacementSlotId);
      if (!replacement || replacement.type !== fresh.componentType) {
        throw new AppError(400, `Choose a valid ${offering.course.code} ${fresh.componentType} slot.`);
      }
      if (replacement.id === currentSlotId) {
        throw new AppError(400, "Choose a different slot from the student's current slot.");
      }

      // Revalidate timetable clashes against every other slot currently assigned in the student's schedule.
      const others = await otherScheduledSlots(draft, offering._id, currentSlotId, session);
      const clash = others.find((other) => timesOverlap(replacement, other.slot));
      if (clash) {
        throw new AppError(
          409,
          `${describeSlot(offering.course.code, replacement)} clashes with ${describeSlot(clash.code, clash.slot)}.`,
        );
      }

      // Atomically decrement the old slot and increment the replacement slot (checking maxCapacity in the filter
      // so the last seat can never be double-assigned).
      const deltas = new Map([
        [`${offering.id}:${currentSlotId}`, -1],
        [`${offering.id}:${replacement.id}`, 1],
      ]);
      await applySlotDeltas(deltas, session);

      // Update the completed schedule while keeping status === 'Ready for Student Review'.
      entry.slots = entry.slots.map((slotId) => (idOf(slotId) === currentSlotId ? replacement._id : slotId));
      draft.history.push({
        actor: user._id,
        event: 'Slot change approved',
        note: `${offering.course.code} ${fresh.componentType} group ${fresh.currentSlot.groupNumber} → group ${replacement.groupNumber}`,
      });
      await draft.save({ session });

      const updated = await SlotChangeRequest.findOneAndUpdate(
        { _id: fresh._id, status: PENDING },
        {
          $set: {
            status: APPROVED,
            replacementSlot: snapshotOf(replacement),
            responseNote,
            respondedBy: user._id,
            respondedAt: new Date(),
          },
        },
        { returnDocument: 'after', session },
      );
      if (!updated) throw new AppError(409, 'This request has already been decided.');
    } else {
      const updated = await SlotChangeRequest.findOneAndUpdate(
        { _id: fresh._id, status: PENDING },
        {
          $set: {
            status: REJECTED,
            responseNote,
            respondedBy: user._id,
            respondedAt: new Date(),
          },
        },
        { returnDocument: 'after', session },
      );
      if (!updated) throw new AppError(409, 'This request has already been decided.');
    }

    // Release student workflow status back to 'Ready for Student Review' ONLY when no Pending requests remain.
    await releaseWorkflow(studentId, session);
  });

  // Req 117 + Req 48: notify the Advising Student of the decision after commit (never fails the decision).
  await require('./studentNotificationService').slotChangeDecided(requestId);

  return getRequestDetail(user, requestId);
}

module.exports = { submitRequest, listOwnRequests, withdrawRequest, listForStaff, getRequestDetail, decideRequest };