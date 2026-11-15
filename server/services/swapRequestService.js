const mongoose = require('mongoose');
const SwapRequest = require('../models/SwapRequest');
const AcademicTerm = require('../models/AcademicTerm');
const AppError = require('../utils/AppError');
const { termLabel } = require('../utils/termRules');
const { SWAP_STATUS, MAX_DESIRED_GROUPS } = require('../utils/swapRules');
const { assertBeforeDeadline } = require('./termService');
const schedules = require('./scheduleTemplateService');

// Req 35-39: Normal Students' whole-schedule swap requests. A student's processed schedule is the published
// template of the study group they are assigned to in a term (Req 30), so a swap trades those two assignments.
// Every function takes the authenticated user (from the verified token): there is no way to act as another student.

const isId = (value) => mongoose.isObjectIdOrHexString(value);

// ---------------------------------------------------------------------------------------------------------
// Shapes sent to the client
// ---------------------------------------------------------------------------------------------------------

const groupDto = (template) =>
  template ? { id: String(template._id), major: template.major, semester: template.semester, studyGroup: template.studyGroup } : null;

// Populates a request's groups: the one the requester offers with its full schedule, the others by name only.
const REQUEST_POPULATE = [
  { path: 'academicTerm', select: 'season academicYear swapDeadline' },
  { path: 'currentTemplate', populate: schedules.SCHEDULE_POPULATE },
  { path: 'desiredTemplates', select: 'major semester studyGroup' },
  { path: 'completedTemplate', select: 'major semester studyGroup' },
];

// The group a request offers, with its complete lecture, tutorial and lab schedule (Req 35, 36, 38).
function offeredGroupDto(template) {
  if (!template) return null;
  const { group, totalCreditHours, courses, slots } = schedules.describeTemplate(template);
  return { id: String(template._id), ...group, totalCreditHours, courses, slots };
}

// Req 38: one of the signed-in student's own requests. Who completed it is never included (Req 36's privacy
// rule, applied both ways).
const ownRequestDto = (request) => ({
  id: request.id,
  status: request.status,
  term: request.academicTerm?.season ? termLabel(request.academicTerm) : null,
  swapDeadline: request.academicTerm?.swapDeadline ?? null,
  currentGroup: offeredGroupDto(request.currentTemplate),
  desiredGroups: request.desiredTemplates.map(groupDto).filter(Boolean),
  movedTo: groupDto(request.completedTemplate),
  closedReason: request.closedReason,
  createdAt: request.createdAt,
  completedAt: request.completedAt,
  closedAt: request.closedAt,
});

// ---------------------------------------------------------------------------------------------------------
// Shared checks
// ---------------------------------------------------------------------------------------------------------

// Req 16: "Affected actions are blocked after their applicable deadline." An open request whose term's swap
// deadline has passed is Expired. Applied at the start of every swap action and view rather than by a timer, so
// what students see is always up to date and nothing has to run in the background.
async function expireOverdue(now = new Date()) {
  const overdueTerms = await AcademicTerm.find({ swapDeadline: { $lt: now } }).distinct('_id');
  if (overdueTerms.length === 0) return;
  await SwapRequest.updateMany(
    { status: SWAP_STATUS.OPEN, academicTerm: { $in: overdueTerms } },
    { $set: { status: SWAP_STATUS.EXPIRED, closedAt: now } },
  );
}

// The student's processed schedule: the published template of their group in their latest term (as Req 31-34
// show it), with that term, or null when they have none.
async function processedScheduleOf(studentId) {
  const template = await schedules.currentTemplateOf(studentId);
  if (!template || !template.published || !template.academicTerm) return null;
  const term = await AcademicTerm.findById(template.academicTerm._id);
  return term ? { template, term } : null;
}

const NO_PROCESSED_SCHEDULE = "You don't have a processed schedule yet, so there is nothing to swap.";
const ALREADY_OPEN = 'You already have an open swap request. Withdraw it before submitting another.';

// body.desiredGroupIds: the ids of one or more groups (schedule templates) to move to, without repeats.
function parseDesiredGroups(value) {
  if (!Array.isArray(value) || value.length === 0) throw new AppError(400, 'Choose at least one group you want to move to.');
  if (value.length > MAX_DESIRED_GROUPS) throw new AppError(400, `Choose at most ${MAX_DESIRED_GROUPS} groups.`);
  if (!value.every(isId)) throw new AppError(400, 'Invalid group.');
  return [...new Set(value.map(String))];
}

// ---------------------------------------------------------------------------------------------------------
// Req 35: submit a request
// ---------------------------------------------------------------------------------------------------------

// The student only chooses the groups they want. Their current group and its schedule are taken from their
// processed record, never from the body, and each chosen group must be one Req 34 lists as eligible for them:
// same term, exactly the same course codes, not their own.
async function submitRequest(user, body) {
  const desired = parseDesiredGroups(body?.desiredGroupIds);

  const processed = await processedScheduleOf(user._id);
  if (!processed) throw new AppError(409, NO_PROCESSED_SCHEDULE);
  assertBeforeDeadline(processed.term, 'swap');

  const eligible = new Set((await schedules.getEligibleSwapGroups(user._id)).map((group) => group.id));
  if (!desired.every((id) => eligible.has(id))) {
    throw new AppError(400, 'Choose only groups listed as eligible for your swap.');
  }

  await expireOverdue();
  if (await SwapRequest.exists({ requester: user._id, status: SWAP_STATUS.OPEN })) throw new AppError(409, ALREADY_OPEN);

  let request;
  try {
    request = await SwapRequest.create({
      requester: user._id,
      academicTerm: processed.term._id,
      currentTemplate: processed.template._id,
      desiredTemplates: desired,
    });
  } catch (error) {
    // The unique index: another submission of the same student got in first.
    if (error?.code === 11000) throw new AppError(409, ALREADY_OPEN);
    throw error;
  }
  return ownRequestDto(await SwapRequest.findById(request._id).populate(REQUEST_POPULATE));
}

module.exports = { submitRequest, expireOverdue };
