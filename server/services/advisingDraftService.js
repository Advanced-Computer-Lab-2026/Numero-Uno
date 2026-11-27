const mongoose = require('mongoose');
const Draft = require('../models/AdvisingDraft');
const User = require('../models/User');
const Course = require('../models/Course');
const Offering = require('../models/CourseOffering');
const Term = require('../models/AcademicTerm');
const Record = require('../models/StudentCourseRecord');
const Preference = require('../models/SchedulingPreference');
const Plan = require('../models/GraduationPlan');
const Request = require('../models/ExtraHoursRequest');
const RemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const { ExtraHoursEntitlement } = require('../models/ExtraHoursSettlement');
const AppError = require('../utils/AppError');
const { runTransaction } = require('../utils/runTransaction');
const { DAYS } = require('../utils/offeringRules');
const staffNotificationService = require('./staffNotificationService');
const id = (v) => String(v?._id || v);
const requireId = (v) => { if (!mongoose.isObjectIdOrHexString(v)) throw new AppError(400, 'Invalid identifier.'); };
function staff(user) { if (!['advisor', 'coordinator'].includes(user.role)) throw new AppError(403, 'Only an Advisor or Coordinator may edit advising schedules.'); }
const { standardAllowance } = require('../utils/advisingCreditHours');
async function context(studentId, termId, session) {
  requireId(studentId); requireId(termId);
  const queries = [
    User.findOne({ _id: studentId, role: 'advising_student', isActive: true }).session(session || null),
    Term.findById(termId).session(session || null),
    Record.find({ student: studentId }).populate('academicTerm').session(session || null),
    Course.find().session(session || null),
    Offering.find({ academicTerm: termId, published: true }).session(session || null),
    Preference.findOne({ student: studentId, academicTerm: termId }).session(session || null),
    ExtraHoursEntitlement.find({ student: studentId, academicTerm: termId, active: true }).session(session || null),
    Plan.findOne({ student: studentId, status: 'accepted' }).session(session || null),
    // Req 69: a course whose removal a Coordinator approved is no longer mandatory for this student.
    RemovalRequest.find({ student: studentId, status: 'approved' }).select('course').session(session || null),
  ];
  // A MongoDB transaction must not run concurrent operations on one session.
  const values = [];
  if (session) { for (const query of queries) values.push(await query); }
  else values.push(...await Promise.all(queries));
  const [student, term, records, catalogue, offerings, preferences, active, plan, removals] = values;
  const removed = new Set(removals.map((r) => id(r.course)));
  if (!student || !term) throw new AppError(404, 'Active advising student or academic term not found.');
  const completed = new Set(records.filter((r) => r.status === 'completed').map((r) => id(r.course)));
  const current = new Set(records.filter((r) => r.status === 'current').map((r) => id(r.course)));
  // Later passing results supersede old failures. A later current attempt is not another mandatory course.
  const mandatory = new Set(records.filter((r) => ['failed', 'unattended'].includes(r.status)
    && !completed.has(id(r.course)) && !current.has(id(r.course)) && !removed.has(id(r.course))).map((r) => id(r.course)));
  const offered = new Map(offerings.map((o) => [id(o.course), o]));
  const eligible = catalogue.filter((c) => !completed.has(c.id) && !current.has(c.id)
    && c.majors.some((m) => m.major === student.major && m.semester <= student.currentSemester)
    && c.seasons.includes(term.season) && c.prerequisites.every((p) => completed.has(id(p)))
    && offered.get(c.id)?.eligibleGroups.some((g) => g.major === student.major && g.semester === student.currentSemester));
  const all = new Map(catalogue.map((c) => [c.id, c]));
  const allowance = Number.isInteger(student.currentSemester) && student.currentSemester >= 3 ? standardAllowance(student) : null;
  // An accepted plan is the Coordinator's authoritative within-one-year confirmation (Req 113).
  const graduatingWithinYear = !!plan && plan.terms.length > 0 && plan.terms.every((t) => {
    const endYear = Number(t.academicYear.split('/')[1]);
    const end = new Date(Date.UTC(t.season === 'Winter' ? endYear : endYear, t.season === 'Winter' ? 0 : t.season === 'Spring' ? 5 : 7, 28));
    return end >= new Date() && end <= new Date(Date.now() + 366 * 86400000);
  });
  return { student, term, records, completed, mandatory, eligible, all, offered, preferences, active, allowance, graduatingWithinYear };
}
function editable(draft, ctx) {
  if (draft.status !== 'Draft') throw new AppError(409, 'Reopen the processed schedule before editing; a review-ready schedule is read-only.');
  if (ctx.term.advisingDeadline <= new Date()) throw require('../utils/advisingScheduleRules').deadlinePassed(ctx.term);
}
async function load(draftId, session) {
  requireId(draftId);
  const draft = await Draft.findById(draftId).session(session || null);
  if (!draft) throw new AppError(404, 'Advising schedule not found.');
  return draft;
}
function selectedHours(draft, ctx) { return draft.courses.reduce((sum, e) => sum + (ctx.all.get(id(e.course))?.creditHours || 0), 0); }
function issuesFor(draft, ctx) {
  const issues = [];
  const allowanceKnown = Number.isInteger(ctx.allowance);
  if (!allowanceKnown) issues.push('The student academic profile is incomplete; no verified credit-hour allowance is available.');
  const selected = new Set(draft.courses.map((e) => id(e.course)));
  for (const mandatory of ctx.mandatory) if (!selected.has(mandatory)) issues.push(`Missing mandatory course ${ctx.all.get(mandatory)?.code || mandatory}.`);
  const chosen = [];
  for (const entry of draft.courses) {
    const course = ctx.all.get(id(entry.course));
    if (!course) { issues.push('A selected course is missing from the course catalogue. Remove or repair this course before continuing.'); continue; }
    const offering = ctx.offered.get(id(entry.course));
    if (!offering || id(offering) !== id(entry.offering)) { issues.push(`${course.code} has no matching published offering in this term.`); continue; }
    // A failed or unattended course must remain available for a retake from any published
    // offering in this term, even when that offering targets an earlier semester.
    if (!ctx.mandatory.has(course.id) && !ctx.eligible.some((c) => c.id === id(entry.course))) {
      issues.push(`${course?.code || 'Course'} is not academically eligible.`);
    }
    if (entry.extraRequest && !ctx.active.some((a) => id(a.request) === id(entry.extraRequest) && a.courses.some((c) => id(c) === id(entry.course)))) issues.push(`${course?.code} extra hours are not active.`);
    const slots = entry.slots.map((s) => offering.slots.id(s)).filter(Boolean);
    for (const type of new Set(offering.slots.map((s) => s.type))) if (slots.filter((s) => s.type === type).length !== 1) issues.push(`${course.code} requires one ${type} slot.`);
    if (slots.length !== entry.slots.length) issues.push(`${course.code} has a removed slot.`);
    for (const slot of slots) {
      if (slot.assignedStudentCount > slot.maxCapacity) issues.push(`${course.code} exceeds slot capacity.`);
      if (chosen.some((s) => s.day === slot.day && s.startTime < slot.endTime && slot.startTime < s.endTime)) issues.push(`${course.code} has a timetable clash.`);
      chosen.push(slot);
    }
  }
  const activeExtraHours = ctx.active.reduce((sum, item) => sum + item.hours, 0);
  if (allowanceKnown) {
    const totalAllowed = Math.min(34, ctx.allowance + activeExtraHours);
    if (selectedHours(draft, ctx) > totalAllowed) issues.push(`Selected credit hours exceed the ${totalAllowed}-hour limit, including active approved extra hours.`);
  }
  if (!draft.courses.length) issues.push('Select at least one course.');
  return issues;
}
async function describe(draft, ctx) {
  const bachelorProjectEligibility = await require('./advisingStudentOverviewService').getBachelorProjectEligibility(ctx.student);
  const selected = selectedHours(draft, ctx); const extra = ctx.active.reduce((sum, a) => sum + a.hours, 0);
  const courseDto = (c) => ({ id: c.id, code: c.code, name: c.name, creditHours: c.creditHours, type: c.type, mandatory: ctx.mandatory.has(c.id),
    prerequisites: c.prerequisites.map((p) => ({ id: id(p), code: ctx.all.get(id(p))?.code, name: ctx.all.get(id(p))?.name })),
    offering: ctx.offered.get(c.id) && { id: ctx.offered.get(c.id).id, slots: ctx.offered.get(c.id).slots.map((s) => ({ ...s.toObject(), remainingCapacity: s.maxCapacity - s.assignedStudentCount })) } });
  return { id: draft.id, student: { id: ctx.student.id, fullName: ctx.student.fullName, studentId: ctx.student.studentId },
    academicTerm: ctx.term.id, term: `${ctx.term.season} ${ctx.term.academicYear}`, status: draft.status,
    allowance: ctx.allowance, selectedHours: selected, extraHours: extra, remainingHours: ctx.allowance === null ? null : Math.min(34, ctx.allowance + extra) - selected,
    graduatingWithinYear: ctx.graduatingWithinYear, preferences: ctx.preferences,
    bachelorProject: draft.bachelorProject?.season ? { season: draft.bachelorProject.season, addedAt: draft.bachelorProject.addedAt } : null,
    bachelorProjectEligibility,
    courses: draft.courses.map((e) => ({ ...courseDto(ctx.all.get(id(e.course))), selectedSlots: e.slots, extraRequest: e.extraRequest })),
    eligibleCourses: ctx.eligible.map(courseDto), mandatoryCourses: [...ctx.mandatory].map((c) => ctx.all.get(c)).filter(Boolean).map(courseDto),
    issues: issuesFor(draft, ctx), history: draft.history };
}
async function get(user, draftId) {
  const draft = await load(draftId);
  if (user.role === 'advising_student') {
    if (id(user) !== id(draft.student) || draft.status === 'Draft') throw new AppError(403, 'This schedule is not available for student review.');
  } else staff(user);
  return describe(draft, await context(draft.student, draft.academicTerm));
}
async function options(user) {
  staff(user);
  const drafts = await Draft.find().populate('student', 'fullName studentId email').populate('academicTerm', 'season academicYear').sort({ updatedAt: -1 }).limit(41);
  return { terms: await Term.find().sort({ termStart: -1 }), drafts: drafts.slice(0, 40), hasMoreDrafts: drafts.length > 40 };
}
async function searchStudents(user, query = {}) {
  staff(user);
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search.length < 2 || search.length > 120) throw new AppError(400, 'Enter 2–120 characters of a student ID, name or GUC email.');
  const literal = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(literal, 'i');
  const students = await User.find({ role: 'advising_student', isActive: true,
    $or: [{ studentId: pattern }, { fullName: pattern }, { email: pattern }] })
    .select('fullName studentId email').sort({ fullName: 1, _id: 1 }).limit(21).lean();
  return { students: students.slice(0, 20).map((student) => ({ id: String(student._id), fullName: student.fullName, studentId: student.studentId, email: student.email })), hasMore: students.length > 20 };
}
async function open(user, body = {}) {
  staff(user); requireId(body.student); requireId(body.academicTerm);
  const existing = await Draft.findOne({ student: body.student, academicTerm: body.academicTerm }).select('_id');
  if (existing) return get(user, existing.id);
  return create(user, body);
}
async function create(user, body) {
  staff(user); const ctx = await context(body.student, body.academicTerm);
  if (ctx.term.advisingDeadline <= new Date()) throw require('../utils/advisingScheduleRules').deadlinePassed(ctx.term);
  if (await Draft.exists({ student: body.student, academicTerm: body.academicTerm })) throw new AppError(409, 'A schedule already exists for this student and term.');
  const legacy = await require('../models/AdvisingScheduleDraft').findOne({ student: body.student, academicTerm: body.academicTerm });
  if (legacy) {
    const canonicalId = await require('./advisingScheduleDraftService').resolveCanonicalId(legacy.id, user);
    return get(user, canonicalId);
  }
  const draft = await Draft.create({ student: body.student, academicTerm: body.academicTerm, history: [{ actor: user._id, event: 'Draft created' }] });
  await User.updateOne({ _id: body.student }, { $set: { scheduleStatus: 'Draft', blockingStep: 'Advisor review' } });
  return describe(draft, ctx);
}
async function mutate(user, draftId, action, body = {}) {
  staff(user);
  // Req 75-81 (slots, review and processing) are implemented once, in advisingScheduleWorkflowService, for this route
  // and the course-draft page alike.
  const workflow = require('./advisingScheduleWorkflowService');
  if (action === 'slots') { await workflow.setCourseSlotList(draftId, body.course, body.slots); return get(user, draftId); }
  if (action === 'ready') { await workflow.markReady(draftId, user); return get(user, draftId); }
  if (action === 'process') { await workflow.processSchedule(draftId, user); return get(user, draftId); }
  // Adding a course only mutates one draft document. Use a version-checked atomic update so local standalone
  // MongoDB works too; slot reservations and other multi-document workflows still use transactions below.
  if (action === 'add-course') {
    const draft = await load(draftId);
    const ctx = await context(draft.student, draft.academicTerm);
    editable(draft, ctx);
    requireId(body.course);
    const course = ctx.all.get(body.course);
    const offering = ctx.offered.get(body.course);
    const isMandatory = ctx.mandatory.has(body.course);
    const isEligible = ctx.eligible.some((candidate) => candidate.id === body.course);
    if (!course || !offering || (!isMandatory && !isEligible)) {
      throw new AppError(409, 'Course is not eligible or has no published offering.');
    }
    if (draft.courses.some((entry) => id(entry.course) === body.course)) throw new AppError(409, 'Course is already selected.');
    if (!ctx.mandatory.has(body.course) && [...ctx.mandatory].some((mandatory) => !draft.courses.some((entry) => id(entry.course) === mandatory))) {
      throw new AppError(409, 'Select all mandatory courses before other courses.');
    }
    if (!ctx.mandatory.has(body.course)) {
      if (ctx.allowance === null) throw new AppError(409, 'The student profile has no verified credit-hour allowance. Complete the profile before adding non-mandatory courses.');
      if (selectedHours(draft, ctx) + course.creditHours > Math.min(34, ctx.allowance + ctx.active.reduce((sum, entitlement) => sum + entitlement.hours, 0))) {
        throw new AppError(409, 'Request and settle extra hours before adding this course.');
      }
    }
    const changed = await Draft.updateOne(
      { _id: draft._id, __v: draft.__v },
      { $push: { courses: { course: course._id, offering: offering._id, slots: [] } }, $inc: { __v: 1 } },
    );
    if (!changed.modifiedCount) throw new AppError(409, 'The draft changed while you were adding this course. Reload it and try again.');
    await User.updateOne({ _id: draft.student }, { $set: { scheduleStatus: 'Draft', blockingStep: 'Advisor review' } });
    return get(user, draftId);
  }
  // Removing an unscheduled course changes only the draft document. Keep it usable with standalone MongoDB;
  // removing courses with reserved seats remains transactional so seat counts cannot drift from the draft.
  if (action === 'remove-course') {
    const draft = await load(draftId);
    const ctx = await context(draft.student, draft.academicTerm);
    editable(draft, ctx);
    requireId(body.course);
    const entry = draft.courses.find((candidate) => id(candidate.course) === body.course);
    if (!entry) throw new AppError(404, 'Selected course not found.');
    if (ctx.mandatory.has(body.course) || entry.extraRequest) throw new AppError(409, 'Mandatory or settled extra courses require their removal/cancellation flow.');
    if (entry.slots.length > 0) {
      await runTransaction(async (session) => {
        const current = await load(draftId, session);
        const currentEntry = current.courses.find((candidate) => id(candidate.course) === body.course);
        if (!currentEntry) throw new AppError(404, 'Selected course not found.');
        await User.updateOne({ _id: current.student }, { $inc: { __v: 1 } }, { session });
        const transactionContext = await context(current.student, current.academicTerm, session);
        editable(current, transactionContext);
        if (transactionContext.mandatory.has(body.course) || currentEntry.extraRequest) throw new AppError(409, 'Mandatory or settled extra courses require their removal/cancellation flow.');
        await release(currentEntry, session);
        current.courses = current.courses.filter((candidate) => id(candidate.course) !== body.course);
        await current.save({ session });
        await User.updateOne({ _id: current.student }, { $set: { scheduleStatus: current.status, blockingStep: 'Advisor review' } }, { session });
      });
      return get(user, draftId);
    }
    const changed = await Draft.updateOne(
      { _id: draft._id, __v: draft.__v },
      { $pull: { courses: { course: body.course } }, $inc: { __v: 1 } },
    );
    if (!changed.modifiedCount) throw new AppError(409, 'The draft changed while you were removing this course. Reload it and try again.');
    await User.updateOne({ _id: draft.student }, { $set: { scheduleStatus: 'Draft', blockingStep: 'Advisor review' } });
    return get(user, draftId);
  }
  await runTransaction(async (session) => {
    let reopenReason = null; let reopenVersion = 1;
    let draft = await load(draftId, session);
    await User.updateOne({ _id: draft.student }, { $inc: { __v: 1 } }, { session });
    const ctx = await context(draft.student, draft.academicTerm, session);
    if (action === 'reopen') {
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (draft.status !== 'Processed') throw new AppError(409, 'Only a processed schedule can be reopened.');
      if (!reason) throw new AppError(409, 'A reason is required to reopen a schedule.');
      if (reason.length > 500) throw new AppError(409, 'The reopening reason must be 500 characters or fewer.');
      draft.status = 'Draft'; draft.history.push({ actor: user._id, event: 'Reopened', note: reason });
      // Req 82 / 123: the reopening, with its reason, is recorded in the schedule activity history in the same transaction.
      reopenReason = reason; reopenVersion = Math.max(1, draft.version ?? 0);
    } else {
      editable(draft, ctx);
      if (action === 'save') {
        draft.history.push({ actor: user._id, event: 'Draft saved' });
      } else throw new AppError(400, 'Unknown schedule action.');
    }
    await draft.save({ session });
    await User.updateOne({ _id: draft.student }, { $set: { scheduleStatus: draft.status, blockingStep: draft.status === 'Draft' ? 'Advisor review' : '' } }, { session });
    if (reopenReason) {
      await require('./scheduleActivityService').recordReopened({ student: draft.student, scheduleVersion: reopenVersion, staff: user, reason: reopenReason }, { session });
    }
  });
  if (action === 'reopen') {
    await require('./studentNotificationService').scheduleReopened(draftId);
    // Req 120: if a reopened schedule has an active settled extra-hours charge, notify Coordinators of potential reversal action.
    const reopenedDraft = await Draft.findById(draftId).select('student academicTerm').lean();
    if (reopenedDraft) {
      const settledExtra = await Request.exists({
        student: reopenedDraft.student,
        academicTerm: reopenedDraft.academicTerm,
        decision: 'Approved',
        settlementStatus: { $in: ['Paid', 'Deferred to Next Installment'] },
      });
      if (settledExtra) {
        await staffNotificationService.financialReversalActionNeeded(
          reopenedDraft.student,
          'after reopening a processed schedule with an active extra-hours charge.',
        );
      }
    }
  }
  return get(user, draftId);
}
async function adjust(offering, slot, delta, session) {
  // The slot predicate compares fields on the matching element through an atomic aggregation expression.
  const query = { _id: offering, slots: { $elemMatch: { _id: slot, ...(delta < 0 ? { assignedStudentCount: { $gt: 0 } } : {}) } } };
  if (delta > 0) query.$expr = { $anyElementTrue: { $map: { input: '$slots', as: 's', in: { $and: [{ $eq: ['$$s._id', new mongoose.Types.ObjectId(id(slot))] }, { $lt: ['$$s.assignedStudentCount', '$$s.maxCapacity'] }] } } } };
  const changed = await Offering.updateOne(query, { $inc: { 'slots.$.assignedStudentCount': delta } }, { session });
  if (!changed.modifiedCount) throw new AppError(409, delta > 0 ? 'The slot is full or no longer available.' : 'The reserved slot cannot be released.');
}
async function release(entry, session) { for (const slot of entry.slots) await adjust(entry.offering, slot, -1, session); }
async function setBachelorProject(user, draftId, body = {}) {
  staff(user);
  if (!['Winter', 'Spring'].includes(body.season)) throw new AppError(400, 'Choose Winter or Spring for the Bachelor Project.');
  const draft = await load(draftId);
  const ctx = await context(draft.student, draft.academicTerm);
  editable(draft, ctx);
  const eligibility = await require('./advisingStudentOverviewService').getBachelorProjectEligibility(ctx.student);
  if (eligibility.eligible !== true) throw new AppError(409, `The student is not eligible for the Bachelor Project. ${eligibility.reason}`);
  if (draft.bachelorProject?.season) throw new AppError(409, 'The Bachelor Project has already been added to this schedule.');
  // The Bachelor Project is a single project: it can't be added to a second term's schedule for the same student.
  if (await Draft.exists({ student: draft.student, _id: { $ne: draft._id }, 'bachelorProject.season': { $exists: true } })) {
    throw new AppError(409, 'The Bachelor Project has already been added to this student\u2019s schedule for another term.');
  }
  const changed = await Draft.updateOne(
    { _id: draft._id, __v: draft.__v, status: 'Draft', 'bachelorProject.season': { $exists: false } },
    { $set: { bachelorProject: { season: body.season, addedBy: user._id, addedAt: new Date() } },
      $push: { history: { actor: user._id, event: 'Bachelor Project added', note: body.season } }, $inc: { __v: 1 } },
  );
  if (!changed.modifiedCount) throw new AppError(409, 'The schedule changed or the Bachelor Project was already added. Reload the schedule.');
  await User.updateOne({ _id: draft.student }, { $set: { scheduleStatus: 'Draft', blockingStep: 'Advisor review' } });
  return get(user, draftId);
}

async function submitExtra(user, draftId, body) {
  if (user.role !== 'advisor') throw new AppError(403, 'Only an Advisor may request extra hours.');
  let requestId;
  await runTransaction(async (session) => {
    const draft = await load(draftId, session);
    await User.updateOne({ _id: draft.student }, { $inc: { __v: 1 } }, { session });
    const ctx = await context(draft.student, draft.academicTerm, session); editable(draft, ctx);
    if (!Array.isArray(body.courses) || !body.courses.length || new Set(body.courses).size !== body.courses.length) throw new AppError(400, 'Select distinct courses for extra hours.');
    body.courses.forEach(requireId);
    if (body.courses.some((c) => draft.courses.some((e) => id(e.course) === c))) throw new AppError(409, 'Extra courses must not already be in the draft.');
    const courses = body.courses.map((c) => ctx.eligible.find((item) => item.id === c));
    if (courses.some((c) => !c)) throw new AppError(409, 'Every requested course must be academically eligible with a published offering.');
    if (body.purpose !== undefined && !['general', 'bachelor_project'].includes(body.purpose)) throw new AppError(400, 'Invalid extra-hours request purpose.');
    const purpose = body.purpose || 'general';
    const isBachelorProjectCourse = (course) => course.type === 'core' || (course.type === 'huma' && /german|seminar|introduction to management|project management/i.test(course.name));
    if (purpose === 'general' && draft.bachelorProject?.season && courses.some(isBachelorProjectCourse)) {
      throw new AppError(400, 'Use the Bachelor Project accompanying-courses request for core and approved humanities courses.');
    }
    if (purpose === 'bachelor_project') {
      if (!draft.bachelorProject?.season) throw new AppError(409, 'Add the Bachelor Project to the schedule before requesting its accompanying courses.');
      const allowedHumanities = courses.filter((course) => course.type === 'huma' && /german|seminar|introduction to management|project management/i.test(course.name));
      const allowedCore = courses.filter((course) => course.type === 'core');
      if (allowedHumanities.length + allowedCore.length !== courses.length) {
        throw new AppError(400, 'Bachelor Project accompanying courses must be core courses or German, Seminar, Introduction to Management, or Project Management.');
      }
      const priorRequests = await Request.find({ student: draft.student, academicTerm: draft.academicTerm,
        purpose: 'bachelor_project', decision: { $in: ['Pending', 'Approved'] },
        settlementStatus: { $nin: ['Cancelled', 'Refunded', 'Failed'] } }).select('courses.course').session(session);
      const alreadyRequested = new Set(priorRequests.flatMap((request) => request.courses.map((line) => id(line.course))));
      const newIds = new Set(body.courses);
      if ([...newIds].some((courseId) => alreadyRequested.has(courseId))) throw new AppError(409, 'A selected Bachelor Project course is already in an active request.');
      const priorCourses = await Course.find({ _id: { $in: [...alreadyRequested] } }).select('type name').session(session);
      const allBachelorCourses = [...priorCourses, ...courses];
      const coreCount = allBachelorCourses.filter((course) => course.type === 'core').length;
      const humanitiesCount = allBachelorCourses.filter((course) => course.type === 'huma' && /german|seminar|introduction to management|project management/i.test(course.name)).length;
      if (coreCount > 2 || humanitiesCount > 2 || coreCount + humanitiesCount > 4) {
        throw new AppError(409, 'A Bachelor Project may have at most four accompanying courses: two core courses and two approved humanities courses.');
      }
    }

    if (courses.some((c) => !ctx.mandatory.has(c.id)) && [...ctx.mandatory].some((m) => !draft.courses.some((e) => id(e.course) === m))) throw new AppError(409, 'Select mandatory courses before requesting non-mandatory extra courses.');
    if (await Request.exists({ student: draft.student, academicTerm: draft.academicTerm, 'courses.course': { $in: body.courses },
      decision: { $in: ['Pending', 'Approved'] }, settlementStatus: { $nin: ['Cancelled', 'Refunded', 'Failed'] } }).session(session)) throw new AppError(409, 'An active request already includes one of these courses.');
    const repeated = new Set(ctx.records.filter((r) => r.status === 'failed').map((r) => id(r.course)));
    const activeIds = new Set(ctx.active.flatMap((a) => a.courses.map(id)));
    const snapshot = { student: draft.student, advisor: user._id, academicTerm: draft.academicTerm, purpose,
      allowance: ctx.allowance, baseHours: draft.courses.filter((e) => !activeIds.has(id(e.course))).reduce((sum, e) => sum + ctx.all.get(id(e.course)).creditHours, 0),
      graduatingWithinYear: ctx.graduatingWithinYear, courses: courses.map((c) => ({ course: c._id, code: c.code, name: c.name, hours: c.creditHours, repeated: repeated.has(c.id) })) };
    const check = require('./extraHoursService').eligibility(snapshot, ctx.student, ctx.active);
    if (!check.eligible) throw new AppError(409, check.issues.join(' '));
    if (body.requestedHours !== check.requestedHours) throw new AppError(400, 'Requested hours must equal the selected courses’ credit hours.');
    const [row] = await Request.create([{ ...snapshot, history: [{ actor: user._id, event: 'Submitted', at: new Date(), decision: 'Pending', settlementOption: 'None', settlementStatus: 'Not Applicable' }] }], { session });
    requestId = row.id;
  });
  // Req 120: notify Coordinators that an extra-hours request requires action.
  await staffNotificationService.extraHoursRequested(requestId);
  return require('./extraHoursService').get(user, requestId);
}
// Called inside the payment/deferral transaction: rollback the financial movement if the draft cannot accept the courses.
async function activate(request, session) {
  const draft = await Draft.findOne({ student: request.student, academicTerm: request.academicTerm }).session(session);
  if (!draft) return; // Legacy standalone records stay readable; newly submitted requests always have a draft.
  const ctx = await context(draft.student, draft.academicTerm, session); editable(draft, ctx);
  if (selectedHours(draft, ctx) + request.courses.reduce((sum, c) => sum + c.hours, 0) > Math.min(34, ctx.allowance + ctx.active.reduce((sum, a) => sum + a.hours, 0))) throw new AppError(409, 'The current schedule exceeds its allowed hours.');
  for (const line of request.courses) {
    if (draft.courses.some((e) => id(e.course) === id(line.course))) throw new AppError(409, 'A requested course is already in the schedule.');
    if (!ctx.eligible.some((c) => c.id === id(line.course))) throw new AppError(409, 'A requested course is no longer eligible or published.');
    draft.courses.push({ course: line.course, offering: ctx.offered.get(id(line.course))._id, extraRequest: request._id });
  }
  draft.history.push({ event: 'Extra hours activated', note: request.id });
  await draft.save({ session });
}
async function requestEligibility(row, student, active, session) {
  // Historical requests remain reviewable when an account is deactivated or changes role.
  // context() intentionally requires an active advising student for draft editing; calling it here
  // would turn one ineligible request into a 404 for the Coordinator's entire collection.
  if (!student || !student.isActive || student.role !== 'advising_student') {
    return require('./extraHoursService').eligibility(row, student, active);
  }
  const draft = await Draft.findOne({ student: row.student, academicTerm: row.academicTerm }).session(session || null);
  if (!draft) return require('./extraHoursService').eligibility(row, student, active);
  const ctx = await context(row.student, row.academicTerm, session);
  const activeIds = new Set(ctx.active.flatMap((a) => a.courses.map(id)));
  const snapshot = { courses: row.courses, allowance: ctx.allowance, graduatingWithinYear: ctx.graduatingWithinYear,
    baseHours: draft.courses.filter((e) => !activeIds.has(id(e.course))).reduce((sum, e) => sum + (ctx.all.get(id(e.course))?.creditHours || 0), 0) };
  const check = require('./extraHoursService').eligibility(snapshot, student, active);
  if (row.purpose === 'bachelor_project') {
    if (!draft.bachelorProject?.season) check.issues.push('The Bachelor Project is no longer on the schedule.');
    const lines = row.courses.map((line) => ctx.all.get(id(line.course))).filter(Boolean);
    const allowed = (course) => course.type === 'core' || (course.type === 'huma' && /german|seminar|introduction to management|project management/i.test(course.name));
    if (lines.length !== row.courses.length || lines.some((course) => !allowed(course))) check.issues.push('A Bachelor Project accompanying course is no longer an approved core or humanities course.');
    const otherRequests = await Request.find({ student: row.student, academicTerm: row.academicTerm, purpose: 'bachelor_project', _id: { $ne: row._id },
      decision: { $in: ['Pending', 'Approved'] }, settlementStatus: { $nin: ['Cancelled', 'Refunded', 'Failed'] } }).select('courses.course').session(session || null);
    const otherIds = [...new Set(otherRequests.flatMap((request) => request.courses.map((line) => id(line.course))))];
    const otherCourses = await Course.find({ _id: { $in: otherIds } }).select('type name').session(session || null);
    const combined = [...otherCourses, ...lines];
    const coreCount = combined.filter((course) => course.type === 'core').length;
    const humanitiesCount = combined.filter((course) => course.type === 'huma' && /german|seminar|introduction to management|project management/i.test(course.name)).length;
    if (coreCount > 2 || humanitiesCount > 2 || coreCount + humanitiesCount > 4) check.issues.push('A Bachelor Project may have at most four accompanying courses: two core courses and two approved humanities courses.');
  }
  if (draft.status !== 'Draft') check.issues.push('Reopen the advising schedule before approving or settling extra hours.');
  for (const line of row.courses) {
    const current = ctx.all.get(id(line.course));
    if (!ctx.eligible.some((c) => c.id === id(line.course)) || current?.creditHours !== line.hours) check.issues.push(`${line.code} is no longer eligible or its catalogue credit hours changed.`);
    if (!ctx.active.some((a) => id(a.request) === row.id) && draft.courses.some((e) => id(e.course) === id(line.course))) check.issues.push(`${line.code} is already selected.`);
  }
  check.eligible = !check.issues.length;
  return check;
}
async function revoke(request, session) {
  const draft = await Draft.findOne({ student: request.student, academicTerm: request.academicTerm }).session(session);
  if (!draft) return;
  if (draft.status !== 'Draft') throw new AppError(409, 'Reopen the processed schedule before cancelling its extra courses.');
  for (const entry of draft.courses.filter((e) => id(e.extraRequest) === request.id)) await release(entry, session);
  draft.courses = draft.courses.filter((e) => id(e.extraRequest) !== request.id);
  draft.history.push({ event: 'Extra hours revoked', note: request.id });
  await draft.save({ session });
}
async function assertOfferingChange(changed) {
  const drafts = await Draft.find({ 'courses.offering': changed._id });
  for (const draft of drafts) {
    const others = await Offering.find({ _id: { $in: draft.courses.map((e) => e.offering) } });
    const offerings = new Map(others.map((o) => [o.id, o])); offerings.set(changed.id, changed);
    const student = await User.findById(draft.student);
    if (!changed.eligibleGroups.some((g) => g.major === student?.major && g.semester === student?.currentSemester)) throw new AppError(409, 'This change would invalidate an advising schedule’s eligible group.');
    const slots = draft.courses.flatMap((e) => e.slots.map((s) => offerings.get(id(e.offering))?.slots.id(s)));
    if (slots.some((s) => !s)) throw new AppError(409, 'This slot is used in an advising schedule.');
    if (slots.some((s, i) => slots.slice(i + 1).some((t) => s.day === t.day && s.startTime < t.endTime && t.startTime < s.endTime))) throw new AppError(409, 'This change would clash with an advising schedule.');
  }
}
// Req 31: the student sees the schedule only once it is ready for review; staff (`studentView: false`) see a draft too.
async function studentSchedule(studentId, registered = false, { studentView = true } = {}) {
  const draft = await Draft.findOne({ student: studentId }).populate('academicTerm').sort({ 'createdAt': -1 });
  if (!draft) return null;
  if (draft.status === 'Draft' && (registered || studentView)) {
    if (registered) return { term: null, totalCreditHours: 0, courses: [] };
    const student = await User.findById(studentId).select('fullName studentId');
    return { student: { id: student.id, fullName: student.fullName, studentId: student.studentId }, status: 'No schedule yet', term: null, group: null, schedule: { slots: [] }, canPrint: false };
  }
  const ctx = await context(studentId, draft.academicTerm._id); const view = await describe(draft, ctx);
  const courses = view.courses.map((c) => {
    const slots = c.offering.slots.filter((s) => c.selectedSlots.some((chosen) => id(chosen) === id(s)));
    return { ...c, lecture: slots.find((s) => s.type === 'lecture') || null, tutorial: slots.find((s) => s.type === 'tutorial') || null, lab: slots.find((s) => s.type === 'lab') || null };
  });
  if (registered) return { term: view.term, totalCreditHours: view.selectedHours, bachelorProject: view.bachelorProject, courses };
  const slots = courses.flatMap((c) => [c.lecture, c.tutorial, c.lab].filter(Boolean).map((s) => ({ ...s, courseCode: c.code, courseName: c.name, course: { code: c.code, name: c.name } })))
    .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.startTime.localeCompare(b.startTime));
  return { student: view.student, status: view.status, term: view.term, group: null, advising: true, bachelorProject: view.bachelorProject, schedule: { slots }, canPrint: view.status === 'Processed' };
}
module.exports = { context, issuesFor, standardAllowance, options, searchStudents, open, create, get, mutate, setBachelorProject, submitExtra, activate, revoke, assertOfferingChange, requestEligibility, studentSchedule };
