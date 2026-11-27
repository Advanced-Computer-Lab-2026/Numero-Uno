
const mongoose = require('mongoose');
const Request = require('../models/MandatoryCourseRemovalRequest');
const Draft = require('../models/AdvisingDraft');
const User = require('../models/User');
const Offering = require('../models/CourseOffering');
const LegacyDraft = require('../models/AdvisingScheduleDraft');
const AppError = require('../utils/AppError');
const { runTransaction } = require('../utils/runTransaction');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const {
  GROUNDS,
  GROUND_LABELS,
  evaluateGrounds
} = require('../utils/mandatoryRemovalRules');
const {
  STATUSES,
  NOTE_MAX_LENGTH
} = require('../models/MandatoryCourseRemovalRequest');
const staffNotificationService = require('./staffNotificationService');

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Convert a populated request into the response object sent to the client.
const dto = (request) => ({
  id: request.id,

  student: request.student
    ? {
        id: request.student.id,
        studentId: request.student.studentId,
        fullName: request.student.fullName,
        email: request.student.email
      }
    : null,

  course: request.course
    ? {
        id: request.course.id,
        code: request.course.code,
        name: request.course.name,
        creditHours: request.course.creditHours
      }
    : null,

  // The second course involved in a restricted-pair concern.
  relatedCourse: request.relatedCourse
    ? {
        id: request.relatedCourse.id,
        code: request.relatedCourse.code,
        name: request.relatedCourse.name,
        creditHours: request.relatedCourse.creditHours
      }
    : null,

  advisor: request.advisor
    ? {
        id: request.advisor.id,
        fullName: request.advisor.fullName,
        email: request.advisor.email
      }
    : null,

  reason: request.reason,

  grounds: request.grounds
    ? {
        value: request.grounds,
        label: GROUND_LABELS[request.grounds]
      }
    : null,

  status: request.status,

  response: request.response?.note
    ? {
        note: request.response.note,
        decidedBy: request.response.decidedBy
          ? {
              id: request.response.decidedBy.id,
              fullName: request.response.decidedBy.fullName,
              email: request.response.decidedBy.email
            }
          : null,
        decidedAt: request.response.decidedAt
      }
    : null,

  createdAt: request.createdAt,
  updatedAt: request.updatedAt
});

// Populate all references needed by the Coordinator and Advisor pages.
const populate = (query) =>
  query
    .populate('student', 'studentId fullName email')
    .populate('course', 'code name creditHours')
    .populate('relatedCourse', 'code name creditHours')
    .populate('advisor', 'fullName email')
    .populate('response.decidedBy', 'fullName email');


// ============================================================
// REQ 64: CREATE MANDATORY-COURSE REMOVAL REQUEST
// ============================================================

async function create({
  studentId,
  courseId,
  reason,
  grounds,
  relatedCourseId
} = {}, advisor) {

  // Only Advisors can submit removal requests.
  if (advisor?.role !== 'advisor') {
    throw new AppError(
      403,
      'Only an Advisor may request mandatory-course removal.'
    );
  }

  // Validate the supplied IDs.
  if (
    !mongoose.isObjectIdOrHexString(studentId) ||
    !mongoose.isObjectIdOrHexString(courseId)
  ) {
    throw new AppError(
      400,
      'Choose a valid advising student and course.'
    );
  }

  // Validate the explanation.
  const explanation =
    typeof reason === 'string' ? reason.trim() : '';

  if (!explanation || explanation.length > 2000) {
    throw new AppError(
      400,
      'A reason of up to 2000 characters is required.'
    );
  }

  // Confirm that the student belongs to this Advisor.
  const student = await User.findOne({
    _id: studentId,
    role: 'advising_student',
    advisor: advisor._id
  });

  if (!student) {
    throw new AppError(
      404,
      'Assigned advising student not found.'
    );
  }

  // Get the student's current mandatory-course candidates.
  const candidates =
    await require('./advisingStudentService')
      .getMandatoryCandidates(studentId);

  // Confirm that the selected course is a mandatory candidate.
  const selectedCourse = candidates.find(
    (course) =>
      String(course._id || course.id) === String(courseId)
  );

  if (!selectedCourse) {
    throw new AppError(
      409,
      'This course is not currently a mandatory-course candidate.'
    );
  }

  // Validate the selected ground.
  if (!Object.values(GROUNDS).includes(grounds)) {
  throw new AppError(
    400,
    'Choose a valid reason type for the removal request.'
  );
}

  // Retrieve the student's course records.
  const records = await StudentCourseRecord.find({
    student: studentId
  })
    .populate('course', 'code creditHours')
    .populate('academicTerm', 'termStart');

  // Evaluate the normal removal grounds.
  const verdict = evaluateGrounds({
    courseId: String(courseId),
    records,
    candidateCodes: candidates
      .filter(
        (course) =>
          String(course._id || course.id) !== String(courseId)
      )
      .map((course) => course.code)
  });

  // Use the selected ground, or the first applicable ground
  // if the client did not explicitly provide one.
  const chosen = grounds;

  if (!chosen || !Object.values(GROUNDS).includes(chosen)) {
    throw new AppError(
      400,
      'Choose a valid reason type for the removal request.'
    );
  }

  let relatedCourse = null;

  // ----------------------------------------------------------
  // RESTRICTED CS / MATH / PHYSICS PAIR: MANUAL REVIEW
  // ----------------------------------------------------------

  if (chosen === GROUNDS.DEFERRAL_PAIRS) {

    // The Advisor must select another valid mandatory course.
    if (
      !mongoose.isObjectIdOrHexString(relatedCourseId) ||
      String(relatedCourseId) === String(courseId)
    ) {
      throw new AppError(
        400,
        'Choose the other mandatory course involved in the restricted-pair concern.'
      );
    }

    // Confirm that the second course is also a mandatory candidate.
    relatedCourse = candidates.find(
      (course) =>
        String(course._id || course.id) === String(relatedCourseId)
    );

    if (!relatedCourse) {
      throw new AppError(
        409,
        'The other course must also be a mandatory-course candidate for this student.'
      );
    }

    // No automatic restricted-pair decision is made here.
    // The Coordinator reviews the two courses and explanation.

  } else {

    // For all other grounds, normal eligibility validation applies.
    const applicable = verdict.applicable.some(
      (item) => item.ground === chosen
    );

    if (!applicable) {
      const why = verdict.rejected.find(
        (item) => item.ground === chosen
      )?.reason;

      throw new AppError(
        409,
        `This is not a valid case for removing the course from the mandatory list. ${why || ''}`.trim()
      );
    }
  }

  // Prevent duplicate pending requests for the same student and course.
  const existing = await Request.findOne({
    student: studentId,
    course: courseId,
    status: STATUSES.PENDING
  });

  if (existing) {
    throw new AppError(
      409,
      'A pending removal request already exists for this course.'
    );
  }

  // Save the request.
  const request = await Request.create({
    student: studentId,
    course: courseId,
    advisor: advisor._id,
    reason: explanation,
    grounds: chosen,

    // Store the second course as a MongoDB reference.
    relatedCourse: relatedCourse
      ? String(relatedCourse._id || relatedCourse.id)
      : undefined
  });

  // Notify Coordinators that a request needs action.
  await staffNotificationService
    .mandatoryCourseRemovalRequested(request._id);

  return {
    request: dto(
      await populate(Request.findById(request._id))
    )
  };
}


// ============================================================
// REQ 65-68: COORDINATOR REQUEST LISTING AND FILTERING
// ============================================================

async function list({
  search = '',
  advisor = '',
  status = '',
  from = '',
  to = ''
} = {}) {

  const filter = {};

  if (status) {
    if (!Object.values(STATUSES).includes(status)) {
      throw new AppError(400, 'Invalid request status.');
    }

    filter.status = status;
  }

  if (advisor) {
    if (!mongoose.isObjectIdOrHexString(advisor)) {
      throw new AppError(400, 'Invalid Advisor.');
    }

    filter.advisor = advisor;
  }

  if (from || to) {
    filter.createdAt = {};

    if (from) {
      const date = new Date(from);

      if (Number.isNaN(date.getTime())) {
        throw new AppError(400, 'Invalid start date.');
      }

      filter.createdAt.$gte = date;
    }

    if (to) {
      const date = new Date(to);

      if (Number.isNaN(date.getTime())) {
        throw new AppError(400, 'Invalid end date.');
      }

      date.setUTCHours(23, 59, 59, 999);
      filter.createdAt.$lte = date;
    }

    if (
      filter.createdAt.$gte &&
      filter.createdAt.$lte &&
      filter.createdAt.$gte > filter.createdAt.$lte
    ) {
      throw new AppError(
        400,
        'Start date must be on or before end date.'
      );
    }
  }

  const text =
    typeof search === 'string' ? search.trim() : '';

  let requests = await populate(
    Request.find(filter)
  ).sort({
    createdAt: -1,
    _id: -1
  });

  if (text) {
    const rx = new RegExp(escapeRegex(text), 'i');

    requests = requests.filter(
      (r) =>
        rx.test(r.student?.studentId || '') ||
        rx.test(r.course?.code || '') ||
        rx.test(r.relatedCourse?.code || '') ||
        rx.test(r.advisor?.fullName || '') ||
        rx.test(r.advisor?.email || '')
    );
  }

  return {
    requests: requests.map(dto)
  };
}


// ============================================================
// GET A SINGLE REQUEST
// ============================================================

async function getById(id) {

  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(400, 'Invalid request id.');
  }

  const request = await populate(
    Request.findById(id)
  );

  if (!request) {
    throw new AppError(
      404,
      'Mandatory-course removal request not found.'
    );
  }

  return {
    request: dto(request)
  };
}


// ============================================================
// COORDINATOR FILTER OPTIONS
// ============================================================

async function filterOptions() {

  const advisors = await User.find({
    role: 'advisor'
  })
    .select('fullName email')
    .sort({ fullName: 1 });

  return {
    advisors: advisors.map((a) => ({
      id: a.id,
      fullName: a.fullName,
      email: a.email
    })),
    statuses: Object.values(STATUSES)
  };
}


// ============================================================
// REQ 69: REMOVE COURSE FROM UNPROCESSED SCHEDULES
// ============================================================

const UNPROCESSED = [
  'Draft',
  'Ready for Student Review'
];

async function removeFromUnprocessedSchedules(
  request,
  coordinator,
  note,
  session
) {

  const drafts = await Draft.find({
    student: request.student,
    status: { $in: UNPROCESSED },
    'courses.course': request.course
  })
    .select('_id')
    .session(session);

  for (const { _id } of drafts) {

    const before = await Draft.findOneAndUpdate(
      {
        _id,
        status: { $in: UNPROCESSED },
        'courses.course': request.course
      },
      {
        $pull: {
          courses: {
            course: request.course
          }
        },

        $push: {
          history: {
            actor: coordinator._id,
            event: 'Mandatory course removed',
            note,
            at: new Date()
          }
        },

        $inc: {
          __v: 1
        }
      },
      {
        new: false,
        session
      }
    );

    const entry = before?.courses.find(
      (line) =>
        String(line.course) === String(request.course)
    );

    for (const slot of entry?.slots ?? []) {

      await Offering.updateOne(
        {
          _id: entry.offering,
          slots: {
            $elemMatch: {
              _id: slot,
              assignedStudentCount: { $gt: 0 }
            }
          }
        },
        {
          $inc: {
            'slots.$.assignedStudentCount': -1
          }
        },
        {
          session
        }
      );
    }
  }

  // Remove matching offerings from the older draft collection.
  const offeringIds = (
    await Offering.find({
      course: request.course
    })
      .select('_id')
      .session(session)
  ).map((offering) => offering._id);

  if (offeringIds.length) {
    await LegacyDraft.updateMany(
      {
        student: request.student
      },
      {
        $pull: {
          entries: {
            offering: {
              $in: offeringIds
            }
          }
        }
      },
      {
        session
      }
    );
  }
}


// ============================================================
// REQ 69: COORDINATOR APPROVES OR REJECTS A REQUEST
// ============================================================

async function decide(
  id,
  { decision, note } = {},
  coordinator
) {

  const nextStatus =
    decision === 'approve'
      ? STATUSES.APPROVED
      : decision === 'reject'
        ? STATUSES.REJECTED
        : null;

  if (!nextStatus) {
    throw new AppError(
      400,
      'Decision must be approve or reject.'
    );
  }

  const responseNote =
    typeof note === 'string' ? note.trim() : '';

  if (!responseNote) {
    throw new AppError(
      400,
      'A response note is required.'
    );
  }

  if (responseNote.length > NOTE_MAX_LENGTH) {
    throw new AppError(
      400,
      `The response note must be ${NOTE_MAX_LENGTH} characters or fewer.`
    );
  }

  if (!mongoose.isObjectIdOrHexString(id)) {
    throw new AppError(400, 'Invalid request id.');
  }

  let updated;

  // The decision and schedule cleanup happen in one transaction.
  await runTransaction(async (session) => {

    updated = await Request.findOneAndUpdate(
      {
        _id: id,
        status: STATUSES.PENDING
      },
      {
        $set: {
          status: nextStatus,
          response: {
            note: responseNote,
            decidedBy: coordinator._id,
            decidedAt: new Date()
          }
        }
      },
      {
        new: true,
        runValidators: true,
        session
      }
    );

    if (!updated) {

      const existing = await Request.findById(id)
        .select('status')
        .session(session);

      if (!existing) {
        throw new AppError(
          404,
          'Mandatory-course removal request not found.'
        );
      }

      throw new AppError(
        409,
        `This request has already been ${existing.status}.`
      );
    }

    // Only approved requests trigger schedule cleanup.
    if (nextStatus === STATUSES.APPROVED) {
      await removeFromUnprocessedSchedules(
        updated,
        coordinator,
        responseNote,
        session
      );
    }
  });

  return {
    request: dto(
      await populate(Request.findById(updated._id))
    )
  };
}


// ============================================================
// EXPORTS
// ============================================================

module.exports = {
  create,
  list,
  getById,
  filterOptions,
  decide
};
