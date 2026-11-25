const mongoose = require('mongoose');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingDraft = require('../models/AdvisingDraft');
const ScheduleAssignment = require('../models/ScheduleAssignment');
const SwapRequest = require('../models/SwapRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { SWAP_STATUS } = require('../utils/swapRules');
const { SLOT_CHANGE_STATUS } = require('../utils/slotChangeRules');
const { PLAN_STATUSES } = require('../utils/graduationPlanRules');

// Req 122: the Coordinator's pending-work dashboard. Every student's workflow status, the step that blocks them
// and the requests awaiting someone's action, for one academic term.
//
// Nothing here is read from a stored status that a person can type in (User.scheduleStatus / blockingStep): each
// status is worked out, every time the page loads, from the records the completed actions left behind (the advising
// draft, the swap, slot-change, extra-hours, removal, exit-exam requests and the graduation plan). So an Advisor
// can't overwrite it, and it is never out of date.

const STUDENT_TYPE = Object.freeze({ NORMAL: 'Normal Student', ADVISING: 'Advising Student' });

// Who has to act next.
const WAITING_ON = Object.freeze({
  ADVISOR: 'Advisor',
  COORDINATOR: 'Coordinator',
  STUDENT: 'Student',
  ADVISOR_OR_COORDINATOR: 'Advisor or Coordinator',
  OTHER_STUDENT: 'Another student',
  ADMINISTRATOR: 'Administrator',
});

const REQUEST_TYPE = Object.freeze({
  SWAP: 'Group swap',
  SLOT_CHANGE: 'Slot change',
  EXTRA_HOURS: 'Extra hours',
  EXTRA_HOURS_PAYMENT: 'Extra-hours payment',
  MANDATORY_REMOVAL: 'Mandatory-course removal',
  EXIT_EXAM: 'Exit exam',
  GRADUATION_PLAN: 'Graduation plan',
});

const PAYMENT_WAITING = ['Awaiting Payment Choice', 'Awaiting Payment', 'Failed'];

const key = (value) => String(value?._id ?? value);
const termLabel = (term) => `${term.season} ${term.academicYear}`;

function groupBy(items, field) {
  const map = new Map();
  for (const item of items) {
    const k = key(item[field]);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

// The term the dashboard opens on: the one running today; between terms, the next one (advising, swaps and
// approvals happen before a term starts, so that is where the pending work is); with no term ahead, the latest.
function defaultTerm(terms, now = new Date()) {
  const running = terms.find((t) => t.termStart <= now && now <= t.termEnd);
  if (running) return running;
  const upcoming = terms.filter((t) => t.termStart > now); // terms are sorted newest first
  if (upcoming.length) return upcoming[upcoming.length - 1];
  return terms[0] ?? null;
}

async function resolveTerm(termId) {
  const terms = await AcademicTerm.find().sort({ termStart: -1 }).select('season academicYear termStart termEnd advisingDeadline swapDeadline').lean();
  if (termId !== undefined && termId !== '') {
    if (!mongoose.isObjectIdOrHexString(termId)) throw new AppError(400, 'Invalid academic term.');
    const chosen = terms.find((t) => key(t) === String(termId));
    if (!chosen) throw new AppError(404, 'Academic term not found.');
    return { terms, term: chosen };
  }
  return { terms, term: defaultTerm(terms) };
}

const request = (type, status, waitingOn, { id, submittedAt, summary }) => ({
  id: key(id), type, status, waitingOn, submittedAt: submittedAt ?? null, summary,
});

// ---- Normal students: their group (Req 30) and whole-schedule swaps (Req 35-39) ----------------------------

function normalStudentRow(student, { assignment, swaps, term, now }) {
  const requests = [];
  const completedSwaps = [];
  let openSwap = null;

  for (const swap of swaps) {
    if (swap.status === SWAP_STATUS.OPEN) {
      const expired = term.swapDeadline && term.swapDeadline <= now;
      if (key(swap.requester) === key(student) && !expired) openSwap = swap;
    } else if (swap.status === SWAP_STATUS.COMPLETED) {
      completedSwaps.push(swap);
    }
  }

  if (openSwap) {
    requests.push(request(REQUEST_TYPE.SWAP, SWAP_STATUS.OPEN, WAITING_ON.OTHER_STUDENT, {
      id: openSwap._id,
      submittedAt: openSwap.createdAt,
      summary: `Wants to move from group ${assignment?.template?.studyGroup ?? '?'}; waiting for an eligible student to complete it.`,
    }));
  }

  let workflowStatus;
  let blockingStep = null;
  let waitingOn = null;
  if (!assignment) {
    workflowStatus = 'No group assigned';
    blockingStep = 'Assign the student to a published study group.';
    waitingOn = WAITING_ON.ADMINISTRATOR;
  } else if (openSwap) {
    workflowStatus = 'Swap request open';
    blockingStep = 'Waiting for another student to complete the swap before the swap deadline.';
    waitingOn = WAITING_ON.OTHER_STUDENT;
  } else if (completedSwaps.length) {
    workflowStatus = 'Swap completed';
  } else {
    workflowStatus = 'Schedule assigned';
  }

  return {
    workflowStatus,
    blockingStep,
    waitingOn,
    group: assignment?.template?.studyGroup ?? null,
    swaps: { open: openSwap ? 1 : 0, completed: completedSwaps.length },
    requests,
  };
}

// ---- Advising students: draft → review → change requests → approvals → settlement → processing ----------------

function extraHoursText(extra) {
  const courses = extra.courses ?? [];
  const hours = courses.reduce((sum, c) => sum + (c.hours ?? 0), 0);
  const codes = courses.map((c) => c.code).filter(Boolean).join(', ');
  return `${hours} extra credit hour(s)${codes ? ` (${codes})` : ''}`;
}

const DRAFT_STATUS_LABEL = {
  Draft: 'Draft',
  'Ready for Student Review': 'Ready for student review',
  Processed: 'Processed',
};

function advisingStudentRow(student, data) {
  const { draft, slotChanges, extraHours, removals, exitExams, plan } = data;
  const requests = [];

  for (const change of slotChanges) {
    requests.push(request(REQUEST_TYPE.SLOT_CHANGE, SLOT_CHANGE_STATUS.PENDING, WAITING_ON.ADVISOR_OR_COORDINATOR, {
      id: change._id,
      submittedAt: change.createdAt,
      summary: `${change.course?.code ?? 'Course'} ${change.componentType ?? 'slot'} change requested by the student.`,
    }));
  }
  for (const extra of extraHours) {
    if (extra.decision === 'Pending') {
      requests.push(request(REQUEST_TYPE.EXTRA_HOURS, 'Pending', WAITING_ON.COORDINATOR, {
        id: extra._id, submittedAt: extra.createdAt, summary: `${extraHoursText(extra)} awaiting the Coordinator's decision.`,
      }));
    } else if (PAYMENT_WAITING.includes(extra.settlementStatus)) {
      requests.push(request(REQUEST_TYPE.EXTRA_HOURS_PAYMENT, extra.settlementStatus, WAITING_ON.STUDENT, {
        id: extra._id,
        submittedAt: extra.updatedAt,
        summary: extra.settlementStatus === 'Failed'
          ? 'The gateway payment failed; the student must retry or choose another option.'
          : 'Approved; the student must choose how to pay and settle it.',
      }));
    }
  }
  for (const removal of removals) {
    requests.push(request(REQUEST_TYPE.MANDATORY_REMOVAL, 'Pending', WAITING_ON.COORDINATOR, {
      id: removal._id, submittedAt: removal.createdAt, summary: `Remove mandatory course ${removal.course?.code ?? '(unknown)'}, awaiting the Coordinator.`,
    }));
  }
  for (const exam of exitExams) {
    requests.push(request(REQUEST_TYPE.EXIT_EXAM, 'Pending', WAITING_ON.COORDINATOR, {
      id: exam._id, submittedAt: exam.createdAt, summary: `Exit exam for ${exam.course?.code ?? 'a course'}, awaiting the Coordinator.`,
    }));
  }
  if (plan) {
    requests.push(request(REQUEST_TYPE.GRADUATION_PLAN, 'Submitted', WAITING_ON.COORDINATOR, {
      id: plan._id, submittedAt: plan.submittedAt ?? plan.updatedAt, summary: "Graduation plan submitted, awaiting the Coordinator's decision.",
    }));
  }

  // The schedule's stage, and what is holding it up. Approvals come first: the schedule can't move until the
  // Coordinator has decided; then the student's payment; then a pending slot change; then the draft's own stage.
  const pendingExtra = extraHours.find((e) => e.decision === 'Pending');
  const unpaid = extraHours.find((e) => e.decision === 'Approved' && PAYMENT_WAITING.includes(e.settlementStatus));
  const status = draft?.status;
  let workflowStatus;
  let blockingStep = null;
  let waitingOn = null;

  if (!draft) {
    workflowStatus = 'Not started';
    blockingStep = 'Create the advising draft schedule.';
    waitingOn = WAITING_ON.ADVISOR;
  } else if (status === 'Processed') {
    workflowStatus = 'Processed';
  } else if (pendingExtra) {
    workflowStatus = 'Extra hours pending approval';
    blockingStep = 'Approve or reject the extra-hours request.';
    waitingOn = WAITING_ON.COORDINATOR;
  } else if (removals.length) {
    workflowStatus = 'Removal pending approval';
    blockingStep = 'Approve or reject the mandatory-course removal request.';
    waitingOn = WAITING_ON.COORDINATOR;
  } else if (unpaid) {
    workflowStatus = unpaid.settlementStatus === 'Failed' ? 'Payment failed' : 'Awaiting settlement';
    blockingStep = unpaid.settlementStatus === 'Awaiting Payment Choice'
      ? 'Choose to pay now or add the amount to the next installment.'
      : 'Pay the approved extra-hours amount.';
    waitingOn = WAITING_ON.STUDENT;
  } else if (slotChanges.length) {
    workflowStatus = 'Change request pending';
    blockingStep = 'Approve or reject the slot-change request.';
    waitingOn = WAITING_ON.ADVISOR_OR_COORDINATOR;
  } else if (status === 'Ready for Student Review') {
    workflowStatus = 'Ready for student review';
    blockingStep = 'Process the schedule once the student has reviewed it.';
    waitingOn = WAITING_ON.ADVISOR_OR_COORDINATOR;
  } else {
    workflowStatus = DRAFT_STATUS_LABEL[status] ?? 'Draft';
    blockingStep = 'Complete the schedule and mark it ready for student review.';
    waitingOn = WAITING_ON.ADVISOR;
  }

  return {
    workflowStatus,
    blockingStep,
    waitingOn,
    scheduleStatus: draft ? (DRAFT_STATUS_LABEL[status] ?? status) : 'Not started',
    scheduleVersion: draft?.version ?? 0,
    requests,
  };
}

// ---- The dashboard ---------------------------------------------------------------------------------------

async function getDashboard(query = {}, now = new Date()) {
  const { terms, term } = await resolveTerm(query.term);
  const termOptions = terms.map((t) => ({ id: key(t), label: termLabel(t) }));
  if (!term) return { term: null, terms: termOptions, generatedAt: now, students: [] };

  const students = await User.find({ role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] }, isActive: { $ne: false } })
    .select('fullName email studentId role major currentSemester advisor')
    .populate('advisor', 'fullName email')
    .sort({ studentId: 1, fullName: 1 })
    .lean();

  const normalIds = students.filter((s) => s.role === ROLES.NORMAL_STUDENT).map((s) => s._id);
  const advisingIds = students.filter((s) => s.role === ROLES.ADVISING_STUDENT).map((s) => s._id);

  // One query per collection for everyone, rather than one per student.
  const [assignments, swaps, drafts, slotChanges, extraHours, removals, exitExams, plans] = await Promise.all([
    ScheduleAssignment.find({ academicTerm: term._id, student: { $in: normalIds } }).populate('template', 'studyGroup').lean(),
    SwapRequest.find({ academicTerm: term._id, $or: [{ requester: { $in: normalIds } }, { completedBy: { $in: normalIds } }] })
      .select('requester completedBy status createdAt completedAt').lean(),
    AdvisingDraft.find({ academicTerm: term._id, student: { $in: advisingIds } }).select('student status version updatedAt').lean(),
    SlotChangeRequest.find({ academicTerm: term._id, student: { $in: advisingIds }, status: SLOT_CHANGE_STATUS.PENDING })
      .select('student course componentType createdAt').populate('course', 'code').lean(),
    ExtraHoursRequest.find({
      academicTerm: term._id,
      student: { $in: advisingIds },
      $or: [{ decision: 'Pending' }, { decision: 'Approved', settlementStatus: { $in: PAYMENT_WAITING } }],
    }).select('student decision settlementStatus courses createdAt updatedAt').lean(),
    // Removal, exit-exam and graduation-plan requests aren't tied to a term: a pending one is pending whichever
    // term is shown.
    MandatoryCourseRemovalRequest.find({ student: { $in: advisingIds }, status: 'pending' })
      .select('student course createdAt').populate('course', 'code').lean(),
    ExitExamRequest.find({ student: { $in: advisingIds }, status: 'pending' })
      .select('student course createdAt').populate('course', 'code').lean(),
    GraduationPlan.find({ student: { $in: advisingIds }, status: PLAN_STATUSES.SUBMITTED })
      .select('student submittedAt updatedAt').lean(),
  ]);

  const assignmentOf = new Map(assignments.map((a) => [key(a.student), a]));
  const draftOf = new Map(drafts.map((d) => [key(d.student), d]));
  const planOf = new Map(plans.map((p) => [key(p.student), p]));
  const swapsOf = new Map();
  for (const swap of swaps) {
    for (const who of [swap.requester, swap.completedBy].filter(Boolean)) {
      if (!swapsOf.has(key(who))) swapsOf.set(key(who), []);
      swapsOf.get(key(who)).push(swap);
    }
  }
  const slotChangesOf = groupBy(slotChanges, 'student');
  const extraHoursOf = groupBy(extraHours, 'student');
  const removalsOf = groupBy(removals, 'student');
  const exitExamsOf = groupBy(exitExams, 'student');

  const rows = students.map((student) => {
    const id = key(student);
    const base = {
      id,
      studentId: student.studentId ?? null,
      fullName: student.fullName,
      email: student.email,
      major: student.major ?? null,
      semester: student.currentSemester ?? null,
      studentType: student.role === ROLES.NORMAL_STUDENT ? STUDENT_TYPE.NORMAL : STUDENT_TYPE.ADVISING,
      advisor: student.advisor ? { id: key(student.advisor), fullName: student.advisor.fullName, email: student.advisor.email } : null,
    };
    const derived = student.role === ROLES.NORMAL_STUDENT
      ? normalStudentRow(student, { assignment: assignmentOf.get(id), swaps: swapsOf.get(id) ?? [], term, now })
      : advisingStudentRow(student, {
        draft: draftOf.get(id),
        slotChanges: slotChangesOf.get(id) ?? [],
        extraHours: extraHoursOf.get(id) ?? [],
        removals: removalsOf.get(id) ?? [],
        exitExams: exitExamsOf.get(id) ?? [],
        plan: planOf.get(id),
      });
    return { ...base, ...derived };
  });

  return {
    term: { id: key(term), label: termLabel(term), advisingDeadline: term.advisingDeadline, swapDeadline: term.swapDeadline },
    terms: termOptions,
    generatedAt: now,
    students: rows,
  };
}

module.exports = { getDashboard, defaultTerm, STUDENT_TYPE, WAITING_ON, REQUEST_TYPE };
