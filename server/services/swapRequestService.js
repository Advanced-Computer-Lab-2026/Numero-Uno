const mongoose = require('mongoose');
const SwapRequest = require('../models/SwapRequest');
const AcademicTerm = require('../models/AcademicTerm');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const User = require('../models/User');
const NotificationOutbox = require('../models/NotificationOutbox');
const { flushForRecipient } = require('./notificationOutboxService');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { termLabel } = require('../utils/termRules');
const { SWAP_STATUS, CLOSED_REASON, MAX_DESIRED_GROUPS } = require('../utils/swapRules');
const { assertBeforeDeadline, isDeadlinePassed } = require('./termService');
const { notifyStudent } = require('./studentNotificationService');
const schedules = require('./scheduleTemplateService');

// Req 35-39: Normal Students' whole-schedule swap requests. A student's processed schedule is the published
// template of the study group they are assigned to in a term (Req 30), so a swap trades those two assignments.
// Every function takes the authenticated user (from the verified token): there is no way to act as another student.

const isId = (value) => mongoose.isObjectIdOrHexString(value);
const sameId = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);

// A described template's course codes as one comparable value ("exact same course-code set", Req 34, 36, 37).
const codesOf = (described) => described.courses.map((course) => course.code).sort().join('|');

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
// rule, applied both ways). Expects `academicTerm` populated with its swapDeadline, to tell Open from Expired.
const ownRequestDto = (request) => ({
  id: request.id,
  status: statusOf(request, request.academicTerm),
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

// Req 38: a request someone else made that the signed-in student completed. `tookGroup` is the requester's
// group they moved into; `leftGroup` the one they gave up. The requester is not identified here either.
const completedByMeDto = (request) => ({
  id: request.id,
  status: request.status,
  term: request.academicTerm?.season ? termLabel(request.academicTerm) : null,
  tookGroup: groupDto(request.currentTemplate),
  leftGroup: groupDto(request.completedTemplate),
  completedAt: request.completedAt,
});

// Req 36: an open request as a student who could complete it sees it. The requester's identity (name, email,
// student ID, user id) is never included: only their group, its complete schedule and the groups they want.
const openRequestDto = (request) => ({
  id: request.id,
  term: request.academicTerm?.season ? termLabel(request.academicTerm) : null,
  swapDeadline: request.academicTerm?.swapDeadline ?? null,
  currentGroup: offeredGroupDto(request.currentTemplate),
  desiredGroups: request.desiredTemplates.map(groupDto).filter(Boolean),
  createdAt: request.createdAt,
});

// ---------------------------------------------------------------------------------------------------------
// Shared checks
// ---------------------------------------------------------------------------------------------------------

// Req 16: "Affected actions are blocked after their applicable deadline." A request that is still Open once its
// term's swap deadline has passed is Expired. That is worked out from the term every time a request is read, never
// stored, so it can't depend on whether anyone happened to look, and an Administrator moving the deadline (Req 17)
// takes effect at once: later, and the request is Open again; earlier, and it is Expired.
const isExpired = (request, term, now = new Date()) =>
  request.status === SWAP_STATUS.OPEN && Boolean(term?.swapDeadline) && isDeadlinePassed(term, 'swap', now);

const statusOf = (request, term) => (isExpired(request, term) ? SWAP_STATUS.EXPIRED : request.status);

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

const NOT_OPEN = Object.freeze({
  [SWAP_STATUS.COMPLETED]: 'This request has already been completed by another student.',
  [SWAP_STATUS.WITHDRAWN]: 'This request was withdrawn by the student who made it.',
  [SWAP_STATUS.EXPIRED]: 'This request has expired: the swap deadline passed.',
});

const isActiveNormalStudent = (user) => Boolean(user) && user.role === ROLES.NORMAL_STUDENT && user.isActive;

// Everything Req 36 and Req 37 require of a request and the student who would complete it, checked against the
// database as it is now (inside the caller's transaction when `session` is given):
//   - the request is still Open and its term's swap deadline hasn't passed
//   - the completer isn't the requester, and both are active Normal Students
//   - both have a processed schedule in the request's term: an assignment to a published template
//   - the requester is still in the group the request offers, and the completer's group is one it asks for
//   - both groups have exactly the same course codes
// Throws an AppError saying what failed; otherwise returns both assignments and templates for the swap itself.
async function assertCompletable(request, completerId, session = null) {
  if (request.status !== SWAP_STATUS.OPEN) throw new AppError(409, NOT_OPEN[request.status] ?? 'This request is no longer open.');
  if (sameId(request.requester, completerId)) throw new AppError(400, "You can't complete your own swap request.");

  const term = await AcademicTerm.findById(request.academicTerm).session(session);
  if (!term) throw new AppError(409, 'This request no longer stands: its academic term no longer exists.');
  if (isExpired(request, term)) throw new AppError(409, NOT_OPEN[SWAP_STATUS.EXPIRED]);

  const completer = await User.findById(completerId).session(session);
  if (!isActiveNormalStudent(completer)) throw new AppError(403, 'Only active Normal Students can complete swap requests.');
  const requester = await User.findById(request.requester).session(session);
  if (!isActiveNormalStudent(requester)) {
    throw new AppError(409, 'This request no longer stands: the student who made it can no longer swap.');
  }

  const completerAssignment = await ScheduleAssignment.findOne({ student: completer._id, academicTerm: term._id }).session(session);
  if (!completerAssignment) throw new AppError(409, `You don't have a processed schedule in ${termLabel(term)}.`);
  const requesterAssignment = await ScheduleAssignment.findOne({ student: requester._id, academicTerm: term._id }).session(session);
  if (!requesterAssignment || !sameId(requesterAssignment.template, request.currentTemplate)) {
    throw new AppError(409, 'This request no longer stands: the student who made it has since changed group.');
  }
  if (!request.desiredTemplates.some((id) => sameId(id, completerAssignment.template))) {
    throw new AppError(409, 'Your group is not one of the groups this request asks for.');
  }

  const completerTemplate = await ScheduleTemplate.findById(completerAssignment.template)
    .session(session)
    .populate(schedules.SCHEDULE_POPULATE);
  const requesterTemplate = await ScheduleTemplate.findById(requesterAssignment.template)
    .session(session)
    .populate(schedules.SCHEDULE_POPULATE);
  if (!completerTemplate?.published || !requesterTemplate?.published) {
    throw new AppError(409, 'Both schedules must be processed before they can be swapped.');
  }
  if (!sameId(completerTemplate.academicTerm, term) || !sameId(requesterTemplate.academicTerm, term)) {
    throw new AppError(409, 'Both schedules must be in the same term.');
  }
  if (codesOf(schedules.describeTemplate(completerTemplate)) !== codesOf(schedules.describeTemplate(requesterTemplate))) {
    throw new AppError(409, "You and the student who made this request don't have exactly the same courses.");
  }

  return { term, completer, requester, completerAssignment, requesterAssignment, completerTemplate, requesterTemplate };
}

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

  // In one transaction that starts with the same per-student write a completion makes (Req 37), so a submission
  // and a swap that moves this student never interleave: whichever commits second is re-run against the first.
  // Without it, a request read "you are in G2" before the swap committed and was saved after it, offering a group
  // the student had already left.
  let requestId;
  try {
    await inTransaction(async (session) => {
      await updateExactlyOne(User, { _id: user._id, isActive: true }, { $inc: { __v: 1 } }, session);
      const assignment = await ScheduleAssignment.findOne({ student: user._id, academicTerm: processed.term._id }).session(session);
      if (!assignment || !sameId(assignment.template, processed.template)) {
        throw new AppError(409, 'Your group changed while submitting. Reload and try again.');
      }
      // "Only one active swap request": an Open one of any term counts unless its deadline has passed (Expired).
      const open = await SwapRequest.find({ requester: user._id, status: SWAP_STATUS.OPEN })
        .session(session)
        .populate('academicTerm', 'swapDeadline');
      if (open.some((request) => !isExpired(request, request.academicTerm))) throw new AppError(409, ALREADY_OPEN);
      const [created] = await SwapRequest.create(
        [{ requester: user._id, academicTerm: processed.term._id, currentTemplate: processed.template._id, desiredTemplates: desired }],
        { session },
      );
      requestId = created._id;
    });
  } catch (error) {
    // The unique index (one Open request per student per term): another submission got in first.
    if (error?.code === 11000) throw new AppError(409, ALREADY_OPEN);
    throw error;
  }
  // Req 117: the request is open now that the transaction has committed. notifyStudent never throws.
  await notifyStudent(
    user._id,
    'swap',
    `Your ${termLabel(processed.term)} swap request is open. A student in one of the groups you chose can complete it ` +
      'until the swap deadline.',
    'swap-requests',
  );
  return ownRequestDto(await SwapRequest.findById(requestId).populate(REQUEST_POPULATE));
}

// ---------------------------------------------------------------------------------------------------------
// Req 36: open requests the student could complete
// ---------------------------------------------------------------------------------------------------------

// Open requests of the student's current term that ask for the student's current group, other than their own, each
// still passing every Req 37 check (so a request the student would only be refused on is never offered). Oldest
// first, the order in which they were made.
async function listCompletableRequests(user) {
  const mine = await processedScheduleOf(user._id);
  if (!mine || isDeadlinePassed(mine.term, 'swap')) return [];

  const candidates = await SwapRequest.find({
    status: SWAP_STATUS.OPEN,
    academicTerm: mine.term._id,
    desiredTemplates: mine.template._id,
    requester: { $ne: user._id },
  }).sort({ createdAt: 1, _id: 1 });

  const completable = [];
  for (const request of candidates) {
    try {
      await assertCompletable(request, user._id);
      completable.push(request._id);
    } catch (error) {
      if (!(error instanceof AppError)) throw error; // a request that no longer stands is simply not offered
    }
  }
  const populated = await SwapRequest.find({ _id: { $in: completable } })
    .populate(REQUEST_POPULATE)
    .sort({ createdAt: 1, _id: 1 });
  return populated.map(openRequestDto);
}

// ---------------------------------------------------------------------------------------------------------
// Req 37: complete a request
// ---------------------------------------------------------------------------------------------------------

const REQUEST_NOT_FOUND = 'Swap request not found.';
const CHANGED_MEANWHILE = 'One of these schedules changed while saving. Reload and try again.';

// Writes `update` to exactly the document `filter` names, or throws: every write of the swap is conditional on
// what assertCompletable just checked still being true.
async function updateExactlyOne(Model, filter, update, session, message = CHANGED_MEANWHILE) {
  const { modifiedCount } = await Model.updateOne(filter, update, { session });
  if (modifiedCount !== 1) throw new AppError(409, message);
}

// The id of the latest-starting term the student has a group in (the one Req 31-34 show), read in `session`.
async function latestTermOf(studentId, session) {
  const assignments = await ScheduleAssignment.find({ student: studentId }).session(session).populate('academicTerm', 'termStart');
  const latest = assignments.reduce(
    (best, a) => (!best || (a.academicTerm?.termStart ?? 0) > (best.academicTerm?.termStart ?? 0) ? a : best),
    null,
  );
  return latest?.academicTerm?._id ?? null;
}

// Runs `work(session)` in a MongoDB transaction. On a write conflict the helper re-runs `work` from the start, so
// it re-reads what the other writer committed; if the conflict outlasts its retries, the student gets a 409.
async function inTransaction(work) {
  try {
    return await mongoose.connection.transaction(work);
  } catch (error) {
    if (error?.errorLabels?.includes?.('TransientTransactionError') || error?.code === 112) {
      throw new AppError(409, CHANGED_MEANWHILE);
    }
    throw error;
  }
}

// In one transaction: re-check every rule against the database as it is now, then mark the request Completed and
// exchange the two students' group assignments, which is what moves every lecture, tutorial and lab slot of each
// student (a processed schedule is its group's template, Req 30). Registered courses are untouched: the two
// groups have exactly the same ones. Seat counts are untouched too: each slot of either group loses one student
// and gains one.
//
// Only the first valid completion succeeds. Two completions touching the same request, the same student or the
// same group write the same documents, so MongoDB lets only one commit and aborts the other with a write
// conflict. The transaction helper then retries the loser from the start, where assertCompletable sees the
// winner's changes and refuses with the reason (already completed, your group changed, ...). Nothing is ever
// half-applied: either every write below commits or none does.
async function swapInSession(requestId, user, session) {
  const request = await SwapRequest.findById(requestId).session(session);
  if (!request) throw new AppError(404, REQUEST_NOT_FOUND);
  const ctx = await assertCompletable(request, user._id, session);
  const { completer, requester, completerAssignment, requesterAssignment, completerTemplate, requesterTemplate } = ctx;
  const now = new Date();

  // Claim the request; the filter is what makes it single-use.
  await updateExactlyOne(
    SwapRequest,
    { _id: request._id, status: SWAP_STATUS.OPEN },
    {
      $set: {
        status: SWAP_STATUS.COMPLETED,
        completedBy: completer._id,
        completedTemplate: completerTemplate._id,
        completedAt: now,
      },
    },
    session,
    NOT_OPEN[SWAP_STATUS.COMPLETED],
  );

  // Serialize against a Coordinator editing or reassigning either group at the same moment (Req 29, 30 bump the
  // same version), as Req 30's assignment does.
  for (const template of [completerTemplate, requesterTemplate]) {
    await updateExactlyOne(ScheduleTemplate, { _id: template._id, published: true }, { $inc: { __v: 1 } }, session);
  }

  // Exchange the assignments, each only if it is still the one checked above.
  await updateExactlyOne(
    ScheduleAssignment,
    { _id: completerAssignment._id, template: completerTemplate._id },
    { $set: { template: requesterTemplate._id } },
    session,
  );
  await updateExactlyOne(
    ScheduleAssignment,
    { _id: requesterAssignment._id, template: requesterTemplate._id },
    { $set: { template: completerTemplate._id } },
    session,
  );
  // The __v bump is the per-student write the advising workflow also makes (lockStudent), so it always lands even
  // when both groups have the same name (e.g. CS G1 and DMET G1), and it serializes other writes to either student.
  // User.studyGroup names the group of the student's latest term (as Req 31's schedule does), so a swap in an
  // earlier term leaves it alone.
  for (const [student, newGroup] of [[completer, requesterTemplate], [requester, completerTemplate]]) {
    const isLatestTerm = sameId(await latestTermOf(student._id, session), ctx.term);
    const update = { $inc: { __v: 1 }, ...(isLatestTerm && { $set: { studyGroup: newGroup.studyGroup } }) };
    await updateExactlyOne(User, { _id: student._id, isActive: true }, update, session);
  }

  // The completer's own open request offered the group they just left, so it no longer stands. Only that one: a
  // request of theirs in another term still offers a group they are in.
  const { modifiedCount: closedOwnRequest } = await SwapRequest.updateOne(
    { requester: completer._id, status: SWAP_STATUS.OPEN, currentTemplate: completerTemplate._id },
    { $set: { status: SWAP_STATUS.WITHDRAWN, closedAt: now, closedReason: CLOSED_REASON.MOVED_BY_ANOTHER_SWAP } },
    { session },
  );

  // Both participants were validated as active Normal Students. Commit delivery intents with the
  // swap; notification delivery itself remains non-blocking and can be retried by an inbox read.
  await NotificationOutbox.create([
    { recipient: requester._id, type: 'swap', link: 'my-schedule',
      message: `Your ${termLabel(ctx.term)} swap request was completed. You are now in group ${completerTemplate.studyGroup}, so your schedule has changed.` },
    { recipient: completer._id, type: 'swap', link: 'my-schedule',
      message: `You completed a ${termLabel(ctx.term)} swap. You are now in group ${requesterTemplate.studyGroup}, so your schedule has changed.` +
        (closedOwnRequest === 1 ? ' Your own open swap request was closed, since it offered the group you left.' : '') },
  ], { session, ordered: true });

  return { ...ctx, closedOwnRequest: closedOwnRequest === 1 };
}

async function completeRequest(user, requestId) {
  if (!isId(requestId)) throw new AppError(404, REQUEST_NOT_FOUND);

  const swapped = await inTransaction((session) => swapInSession(requestId, user, session));

  const { term, requester, completer, completerTemplate, requesterTemplate, closedOwnRequest } = swapped;
  await Promise.all([flushForRecipient(requester._id), flushForRecipient(completer._id)]);

  return {
    term: termLabel(term),
    movedFrom: groupDto(completerTemplate),
    movedTo: groupDto(requesterTemplate),
    closedOwnRequest,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Req 38 & 39: the student's own requests
// ---------------------------------------------------------------------------------------------------------

// Req 38: the requests the student submitted (any status, newest first, each with its group details) and those
// of other students they completed (newest first). Only ever the signed-in student's: the query names them.
// `currentTerm` is the term of the student's processed schedule with its swap deadline (Req 16), so the page can
// say when swapping closes before the student acts; null without a processed schedule.
async function listOwnRequests(user) {
  const processed = await processedScheduleOf(user._id);
  const currentTerm = processed && {
    label: termLabel(processed.term),
    swapDeadline: processed.term.swapDeadline,
    swapDeadlinePassed: isDeadlinePassed(processed.term, 'swap'),
  };
  const [submitted, completed] = await Promise.all([
    SwapRequest.find({ requester: user._id }).populate(REQUEST_POPULATE).sort({ createdAt: -1, _id: -1 }),
    SwapRequest.find({ completedBy: user._id, status: SWAP_STATUS.COMPLETED })
      .populate([
        { path: 'academicTerm', select: 'season academicYear' },
        { path: 'currentTemplate', select: 'major semester studyGroup' },
        { path: 'completedTemplate', select: 'major semester studyGroup' },
      ])
      .sort({ completedAt: -1, _id: -1 }),
  ]);
  return { currentTerm, submitted: submitted.map(ownRequestDto), completed: completed.map(completedByMeDto) };
}

const CANNOT_WITHDRAW = Object.freeze({
  [SWAP_STATUS.COMPLETED]: 'This request has already been completed, so it can no longer be withdrawn.',
  [SWAP_STATUS.WITHDRAWN]: 'This request has already been withdrawn.',
  [SWAP_STATUS.EXPIRED]: 'This request has expired, so it can no longer be withdrawn.',
});

// The student's own request with its current status (Expired worked out from its term), or a 404 for a request
// that doesn't exist or isn't theirs: the two look the same.
async function ownStatus(user, requestId) {
  const own = await SwapRequest.findOne({ _id: requestId, requester: user._id }).populate('academicTerm', 'swapDeadline');
  if (!own) throw new AppError(404, REQUEST_NOT_FOUND);
  return statusOf(own, own.academicTerm);
}

const cannotWithdraw = (status) => new AppError(409, CANNOT_WITHDRAW[status] ?? 'This request can no longer be withdrawn.');

// Req 39: withdraw one of the student's own open requests. A request past its swap deadline is Expired, not
// withdrawable. The write itself is conditional: it only matches the student's own request while it is still Open,
// so it can't race a completion (Req 37) into a half state; whichever writes first wins and the other is refused.
async function withdrawRequest(user, requestId) {
  if (!isId(requestId)) throw new AppError(404, REQUEST_NOT_FOUND);
  const status = await ownStatus(user, requestId);
  if (status !== SWAP_STATUS.OPEN) throw cannotWithdraw(status);

  const withdrawn = await SwapRequest.findOneAndUpdate(
    { _id: requestId, requester: user._id, status: SWAP_STATUS.OPEN },
    { $set: { status: SWAP_STATUS.WITHDRAWN, closedAt: new Date() } },
    { returnDocument: 'after' },
  ).populate(REQUEST_POPULATE);
  if (withdrawn) return ownRequestDto(withdrawn);
  throw cannotWithdraw(await ownStatus(user, requestId)); // completed a moment ago
}

module.exports = {
  submitRequest,
  listCompletableRequests,
  completeRequest,
  listOwnRequests,
  withdrawRequest,
};
