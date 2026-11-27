const mongoose = require('mongoose');
const GraduationPlan = require('../models/GraduationPlan');
const User = require('../models/User');
const Course = require('../models/Course');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const AppError = require('../utils/AppError');
const { createNotification } = require('./notificationService');
const staffNotificationService = require('./staffNotificationService');
const { getApprovedExitExam } = require('./exitExamService');
const { ROLES } = require('../constants/roles');
const {
  PLAN_STATUSES,
  ELECTIVES_REQUIRED,
  CREDIT_LIMIT_FIELDS,
  nextPlanTerms,
  termKey,
  creditLimitFor,
} = require('../utils/graduationPlanRules');
const { parseCalendarDay } = require('../utils/termRules');

const isId = (value) => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const idOf = (value) => String(value?._id ?? value);

const PERSON_FIELDS = 'fullName email studentId major';
// The plan's student, with what their credit-hour limit is worked out from.
const STUDENT_FIELDS = `${PERSON_FIELDS} advisor ${CREDIT_LIMIT_FIELDS}`;
const COURSE_FIELDS = 'code name creditHours type seasons prerequisites';
const PLAN_POPULATE = [
  { path: 'student', select: STUDENT_FIELDS },
  { path: 'createdBy', select: 'fullName email' },
  { path: 'terms.courses', select: 'code name creditHours type' },
  { path: 'reviewHistory.decidedBy', select: 'fullName email' },
];

// Req 103, 107: the course an approved exit exam covers (Req 108-109) no longer has to be placed in a term.
async function approvedExitExamCourseIds(studentId) {
  const approved = await getApprovedExitExam(String(studentId));
  return new Set(approved?.course ? [approved.course.id] : []);
}

const courseDto = (course) => ({
  id: course.id,
  code: course.code,
  name: course.name,
  creditHours: course.creditHours,
  type: course.type,
  ...(course.seasons && { seasons: course.seasons }),
  ...(course.populated?.('prerequisites') && {
    prerequisites: course.prerequisites.filter(Boolean).map((p) => ({ id: p.id, code: p.code })),
  }),
});

const personDto = (person) =>
  person
    ? {
        id: person.id,
        fullName: person.fullName,
        email: person.email,
        ...(person.studentId !== undefined && { studentId: person.studentId ?? null, major: person.major ?? null }),
      }
    : null;

async function findOwnStudent(advisor, studentId) {
  if (!isId(studentId)) throw new AppError(400, 'Choose an advising student.');
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }).select(STUDENT_FIELDS);
  if (!student) throw new AppError(404, 'Advising student not found.');
  if (idOf(student.advisor) !== advisor.id) {
    throw new AppError(403, 'You can only plan for advising students assigned to you.');
  }
  return student;
}

// Where the student stands: the courses already completed or being taken, and the courses of their major still
// to plan. Every remaining core and huma course must be placed; electives are the student's choice, but the plan
// must bring them to the curriculum's two electives (`electivesNeeded` more than they already have).
async function planningContext(student) {
  const records = await StudentCourseRecord.find({
    student: student._id,
    status: { $in: ['completed', 'current'] },
  }).select('course');
  const doneIds = new Set(records.map((record) => idOf(record.course)));
  const courses = student.major
    ? await Course.find({ 'majors.major': student.major }).select(COURSE_FIELDS).populate('prerequisites', 'code')
    : [];
  courses.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const open = courses.filter((course) => !doneIds.has(course.id));
  const exitExamIds = await approvedExitExamCourseIds(student._id);
  // An elective already completed or being taken, or a failed one covered by an approved exit exam, counts.
  const electivesHeld = courses.filter(
    (course) => course.type === 'elective' && (doneIds.has(course.id) || exitExamIds.has(course.id)),
  ).length;
  return {
    doneIds,
    courseById: new Map(courses.map((course) => [course.id, course])),
    required: open.filter((course) => course.type !== 'elective' && !exitExamIds.has(course.id)),
    electives: open.filter((course) => course.type === 'elective' && !exitExamIds.has(course.id)),
    electivesNeeded: Math.max(0, ELECTIVES_REQUIRED - electivesHeld),
  };
}

// The submitted terms laid over the plan's window (the next Winter, Spring and Summer), as course id lists.
function readTerms(input, window) {
  if (!Array.isArray(input)) throw new AppError(400, 'Terms must be a list.');
  const byKey = new Map(window.map((term) => [termKey(term), { ...term, courses: [] }]));
  for (const term of input) {
    const target = term && byKey.get(termKey(term));
    if (!target) {
      throw new AppError(400, `A plan can only use the next terms: ${window.map(termKey).join(', ')}.`);
    }
    if (!Array.isArray(term.courses) || !term.courses.every(isId)) {
      throw new AppError(400, `Courses for ${termKey(term)} must be a list of course ids.`);
    }
    target.courses.push(...term.courses);
  }
  return [...byKey.values()];
}

// Every rule a placement breaks: the course belongs to the major and is still open, is placed once, is offered
// in that season, follows its prerequisites, and each term stays within the student's credit-hour limit.
function placementProblems(terms, context, student) {
  const problems = [];
  const placedIn = new Map();
  const limit = creditLimitFor(student);
  terms.forEach((term, index) => {
    let hours = 0;
    for (const id of term.courses) {
      const course = context.courseById.get(id);
      if (!course) {
        problems.push('A placed course is not part of the student\'s major.');
        continue;
      }
      if (context.doneIds.has(id)) problems.push(`${course.code} is already completed or being taken.`);
      if (placedIn.has(id)) problems.push(`${course.code} is placed in more than one term.`);
      placedIn.set(id, index);
      if (!course.seasons.includes(term.season)) problems.push(`${course.code} is not offered in ${term.season}.`);
      hours += course.creditHours;
    }
    if (limit === null && hours > 0) {
      problems.push(
        "The student's profile has no current semester, so their credit-hour allowance is unknown. Complete the profile first.",
      );
    } else if (hours > limit) {
      problems.push(`${termKey(term)} has ${hours} credit hours, above its ${limit}-hour limit.`);
    }
  });
  for (const [id, index] of placedIn) {
    const course = context.courseById.get(id);
    for (const prerequisite of course.prerequisites.filter(Boolean)) {
      const met = context.doneIds.has(prerequisite.id) || placedIn.get(prerequisite.id) < index;
      if (!met) problems.push(`${course.code} needs ${prerequisite.code} completed or placed in an earlier term.`);
    }
  }
  return [...new Set(problems)];
}

const unassignedOf = (terms, context) => {
  const placed = new Set(terms.flatMap((term) => term.courses.map(idOf)));
  return context.required.filter((course) => !placed.has(course.id));
};

// How many more electives the plan must place to reach the curriculum's two.
const electivesStillNeeded = (terms, context) => {
  const placed = new Set(terms.flatMap((term) => term.courses.map(idOf)));
  const placedElectives = context.electives.filter((course) => placed.has(course.id)).length;
  return Math.max(0, context.electivesNeeded - placedElectives);
};

const electivesMessage = (count) => `Choose ${count} more elective${count === 1 ? '' : 's'}: the curriculum requires two.`;

// Validates the terms for the plan's student; returns them ready to store.
async function checkedTerms(input, student, { requireComplete }) {
  const context = await planningContext(student);
  const terms = readTerms(input, nextPlanTerms());
  const problems = placementProblems(terms, context, student);
  if (problems.length > 0) throw new AppError(400, problems.join(' '));
  const unassigned = unassignedOf(terms, context);
  if (requireComplete && unassigned.length > 0) {
    throw new AppError(400, `Assign every remaining course to a term: ${unassigned.map((c) => c.code).join(', ')}.`);
  }
  const missingElectives = electivesStillNeeded(terms, context);
  if (requireComplete && missingElectives > 0) throw new AppError(400, electivesMessage(missingElectives));
  return terms;
}

async function describePlan(plan) {
  await plan.populate(PLAN_POPULATE);
  const context = await planningContext(plan.student);
  const creditLimit = creditLimitFor(plan.student);
  const terms = plan.terms.map((term) => {
    const courses = term.courses.filter(Boolean).map(courseDto);
    return {
      season: term.season,
      academicYear: term.academicYear,
      label: termKey(term),
      creditHours: courses.reduce((sum, course) => sum + course.creditHours, 0),
      creditLimit,
      courses,
    };
  });
  return {
    id: plan.id,
    status: plan.status,
    student: personDto(plan.student),
    advisor: personDto(plan.createdBy),
    terms,
    totalCreditHours: terms.reduce((sum, term) => sum + term.creditHours, 0),
    unassignedCourses: unassignedOf(plan.terms, context).map(courseDto),
    // Req 107: more electives to choose before the plan can be submitted.
    electivesStillNeeded: electivesStillNeeded(plan.terms, context),
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
    submittedAt: plan.submittedAt ?? null,
    // Req 113: every Coordinator decision, oldest first; the last one is the current response.
    reviewHistory: plan.reviewHistory.map((review) => ({
      decision: review.decision,
      note: review.note,
      decidedBy: personDto(review.decidedBy),
      decidedAt: review.decidedAt,
    })),
  };
}

// Req 103: what the Advisor plans with: the next three terms and their limits, the courses still to place, the
// electives the student could add and how many of them the plan must include.
async function getPlanningOptions(advisor, studentId) {
  const student = await findOwnStudent(advisor, studentId);
  const context = await planningContext(student);
  const existing = await GraduationPlan.findOne({ student: student._id }).select('_id createdBy status');
  return {
    student: personDto(student),
    terms: nextPlanTerms().map((term) => ({
      ...term,
      label: termKey(term),
      creditLimit: creditLimitFor(student),
    })),
    remainingCourses: context.required.map(courseDto),
    electives: context.electives.map(courseDto),
    electivesRequired: context.electivesNeeded,
    existingPlanId: existing && idOf(existing.createdBy) === advisor.id ? existing.id : null,
    hasPlan: Boolean(existing),
  };
}

// Req 103, 106: create a graduation plan. It is saved as the Advisor's private draft, which may still be
// unfinished: every placement must be valid, but courses may be left unassigned until submission (Req 107).
async function createPlan(advisor, { studentId, terms } = {}) {
  const student = await findOwnStudent(advisor, studentId);
  if (await GraduationPlan.exists({ student: student._id })) {
    throw new AppError(409, 'This student already has a graduation plan.');
  }
  const checked = await checkedTerms(terms, student, { requireComplete: false });
  try {
    const plan = await GraduationPlan.create({ student: student._id, createdBy: advisor._id, terms: checked });
    return describePlan(plan);
  } catch (error) {
    if (error.code === 11000) throw new AppError(409, 'This student already has a graduation plan.');
    throw error;
  }
}

// The row shown in a list of plans.
const toListItem = (plan) => ({
  id: plan.id,
  status: plan.status,
  student: personDto(plan.student),
  advisor: personDto(plan.createdBy),
  totalCreditHours: plan.terms.reduce(
    (sum, term) => sum + term.courses.filter(Boolean).reduce((hours, course) => hours + course.creditHours, 0),
    0,
  ),
  createdAt: plan.createdAt,
  updatedAt: plan.updatedAt,
  submittedAt: plan.submittedAt ?? null,
});

// Req 106: the Advisor's own private drafts, most recently changed first. Nobody else ever sees them.
async function listMyDrafts(advisor) {
  const plans = await GraduationPlan.find({ createdBy: advisor._id, status: PLAN_STATUSES.DRAFT })
    .populate(PLAN_POPULATE)
    .sort({ updatedAt: -1 });
  return plans.map(toListItem);
}

// Req 110: submitted plans and their statuses. An Advisor sees the plans they submitted, a Coordinator every
// submitted plan. Private drafts are never listed here.
function submittedPlansQuery(user) {
  const query = { status: { $ne: PLAN_STATUSES.DRAFT } };
  if (user.role === ROLES.ADVISOR) query.createdBy = user._id;
  return query;
}

const SUBMITTED_STATUSES = Object.values(PLAN_STATUSES).filter((status) => status !== PLAN_STATUSES.DRAFT);
const DAY_MS = 24 * 60 * 60 * 1000;
const asText = (value) => (typeof value === 'string' ? value.trim() : '');

// Req 111: narrow submitted plans by status, Advisor and submission date (calendar days, both ends included).
// Drafts can never be asked for: they are private to their creating Advisor.
function applyFilters(query, { status, advisor, submittedFrom, submittedTo } = {}) {
  if (asText(status)) {
    if (!SUBMITTED_STATUSES.includes(asText(status))) {
      throw new AppError(400, `Status must be one of: ${SUBMITTED_STATUSES.join(', ')}.`);
    }
    query.status = asText(status);
  }
  if (asText(advisor)) {
    if (!isId(asText(advisor))) throw new AppError(400, 'Invalid advisor id.');
    if (query.createdBy && idOf(query.createdBy) !== asText(advisor)) query.createdBy = null;
    else query.createdBy = asText(advisor);
  }
  const range = {};
  if (asText(submittedFrom)) {
    const from = parseCalendarDay(asText(submittedFrom));
    if (!from) throw new AppError(400, 'Submitted from must be a date like 2026-11-01.');
    range.$gte = from;
  }
  if (asText(submittedTo)) {
    const to = parseCalendarDay(asText(submittedTo));
    if (!to) throw new AppError(400, 'Submitted to must be a date like 2026-11-30.');
    range.$lt = new Date(to.getTime() + DAY_MS);
  }
  if (range.$gte && range.$lt && range.$gte >= range.$lt) {
    throw new AppError(400, 'Submitted from must be on or before submitted to.');
  }
  if (Object.keys(range).length > 0) query.submittedAt = range;
  return query;
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Req 112: match the student's ID, or the Advisor's name or GUC email (plain text, any case, part of the value).
async function applySearch(query, search) {
  const text = asText(search);
  if (!text) return query;
  const pattern = new RegExp(escapeRegex(text), 'i');
  const [students, advisors] = await Promise.all([
    User.find({ role: ROLES.ADVISING_STUDENT, studentId: pattern }).select('_id'),
    User.find({ role: ROLES.ADVISOR, $or: [{ fullName: pattern }, { email: pattern }] }).select('_id'),
  ]);
  query.$or = [{ student: { $in: students.map((s) => s._id) } }, { createdBy: { $in: advisors.map((a) => a._id) } }];
  return query;
}

async function listSubmittedPlans(user, filters = {}) {
  const query = await applySearch(applyFilters(submittedPlansQuery(user), filters), filters.search);
  const plans = await GraduationPlan.find(query).populate(PLAN_POPULATE).sort({ submittedAt: -1 });
  return plans.map(toListItem);
}

// The values offered by the Coordinator's filters: the statuses, and the Advisors who have submitted a plan.
async function getSubmittedFilterOptions(user) {
  const advisorIds = await GraduationPlan.distinct('createdBy', submittedPlansQuery(user));
  const advisors = await User.find({ _id: { $in: advisorIds } }).select('fullName email').sort({ fullName: 1 });
  return { statuses: SUBMITTED_STATUSES, advisors: advisors.map(personDto) };
}

// A plan the user may open: its creating Advisor always, and a Coordinator once it is submitted (Req 110). A draft
// is private to its creating Advisor (Req 106); anyone else gets "not found", so even its existence is not revealed.
async function findVisiblePlan(user, id) {
  const plan = isId(id) ? await GraduationPlan.findById(id) : null;
  const visible =
    plan &&
    (idOf(plan.createdBy) === user.id || (user.role === ROLES.COORDINATOR && plan.status !== PLAN_STATUSES.DRAFT));
  if (!visible) throw new AppError(404, 'Graduation plan not found.');
  return plan;
}

// The Advisor's own plan, which must still be a draft to change it (Req 104, 105).
async function findOwnDraft(advisor, id, action) {
  const plan = await findVisiblePlan(advisor, id);
  if (plan.status !== PLAN_STATUSES.DRAFT) throw new AppError(409, `A submitted plan cannot be ${action}.`);
  return plan;
}

// Req 104: replace a draft's placements. The same rules as creating apply; courses may stay unassigned.
async function updatePlan(advisor, id, { terms } = {}) {
  const plan = await findOwnDraft(advisor, id, 'updated');
  const student = await User.findById(plan.student).select(STUDENT_FIELDS);
  const checked = await checkedTerms(terms, student, { requireComplete: false });
  // Conditional on still being a draft, so a submission racing this update cannot be overwritten.
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, status: PLAN_STATUSES.DRAFT },
    { $set: { terms: checked } },
    { new: true, runValidators: true },
  );
  if (!updated) throw new AppError(409, 'A submitted plan cannot be updated.');
  return describePlan(updated);
}

// Req 105: delete a draft. Conditional on still being a draft, so a plan submitted meanwhile is kept.
async function deletePlan(advisor, id) {
  const plan = await findOwnDraft(advisor, id, 'deleted');
  const deleted = await GraduationPlan.findOneAndDelete({ _id: plan._id, status: PLAN_STATUSES.DRAFT });
  if (!deleted) throw new AppError(409, 'A submitted plan cannot be deleted.');
}

// Req 107: submit a finished draft for the Coordinator's decision. Every remaining course must be placed in the
// next terms (an approved exit exam may cover the one failed course instead), and the plan becomes read-only.
async function submitPlan(advisor, id) {
  const plan = await findVisiblePlan(advisor, id);
  if (plan.status !== PLAN_STATUSES.DRAFT) throw new AppError(409, 'This plan has already been submitted.');
  const student = await User.findById(plan.student).select(STUDENT_FIELDS);
  // Checked again now: the student's records or the plan's terms may have moved on since it was saved.
  const stored = plan.terms.map(({ season, academicYear, courses }) => ({ season, academicYear, courses: courses.map(idOf) }));
  await checkedTerms(stored, student, { requireComplete: true });

  const submitted = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, status: PLAN_STATUSES.DRAFT },
    { $set: { status: PLAN_STATUSES.SUBMITTED, submittedAt: new Date() } },
    { new: true },
  );
  if (!submitted) throw new AppError(409, 'This plan has already been submitted.');

  // Req 120: notify Coordinators when a graduation plan is submitted.
  await staffNotificationService.graduationPlanSubmitted(submitted._id);
  return describePlan(submitted);
}

const MAX_NOTE_LENGTH = 1000;
const DECISIONS = { accept: 'accepted', reject: 'rejected' };

// Req 113: a Coordinator accepts or rejects a submitted plan with a response note. Acceptance confirms the student
// can complete their remaining graduation requirements within one year; rejection returns the plan to its creating
// Advisor as a private draft to correct and resubmit.
async function decidePlan(coordinator, id, { decision, note } = {}) {
  const outcome = DECISIONS[decision];
  if (!outcome) throw new AppError(400, 'Decision must be accept or reject.');
  const text = asText(note);
  if (!text) throw new AppError(400, 'Write a response note for the Advisor.');
  if (text.length > MAX_NOTE_LENGTH) throw new AppError(400, `The response note can be at most ${MAX_NOTE_LENGTH} characters.`);

  const plan = await findVisiblePlan(coordinator, id);
  if (plan.status !== PLAN_STATUSES.SUBMITTED) throw new AppError(409, 'This plan has already been decided.');

  const review = { decision: outcome, note: text, decidedBy: coordinator._id, decidedAt: new Date() };
  const changes =
    outcome === 'accepted'
      ? { $set: { status: PLAN_STATUSES.ACCEPTED }, $push: { reviewHistory: review } }
      : { $set: { status: PLAN_STATUSES.DRAFT, submittedAt: null }, $push: { reviewHistory: review } };
  // Conditional on still being submitted, so two Coordinators cannot both decide it.
  const decided = await GraduationPlan.findOneAndUpdate({ _id: plan._id, status: PLAN_STATUSES.SUBMITTED }, changes, {
    new: true,
  });
  if (!decided) throw new AppError(409, 'This plan has already been decided.');

  const student = await User.findById(decided.student).select('fullName studentId');
  // Req 114: the student can see the plan from now on, so tell them.
  if (outcome === 'accepted') {
    await createNotification({
      recipient: decided.student,
      type: 'graduation_plan',
      message: 'Your graduation plan was accepted. You can now view it under My graduation plan.',
    });
  }
  await createNotification({
    recipient: decided.createdBy,
    type: 'graduation_plan',
    message:
      outcome === 'accepted'
        ? `The graduation plan for ${student.fullName} (${student.studentId ?? 'no ID'}) was accepted.`
        : `The graduation plan for ${student.fullName} (${student.studentId ?? 'no ID'}) was rejected and returned to your drafts: ${text}`.slice(0, 500),
  });
  return describePlan(decided);
}

// Req 114: the signed-in advising student's graduation plan, only once the Coordinator has accepted it. Before
// that it is the Advisor's draft or awaiting a decision, and the student sees nothing.
async function getMyAcceptedPlan(student) {
  const plan = await GraduationPlan.findOne({ student: student._id, status: PLAN_STATUSES.ACCEPTED });
  return plan ? describePlan(plan) : null;
}

async function getPlan(user, id) {
  return describePlan(await findVisiblePlan(user, id));
}

module.exports = { getPlanningOptions, createPlan, listMyDrafts, listSubmittedPlans, getSubmittedFilterOptions, getPlan, getMyAcceptedPlan, updatePlan, deletePlan, submitPlan, decidePlan, findOwnDraft, findVisiblePlan, toListItem, PLAN_POPULATE, checkedTerms, describePlan, findOwnStudent };