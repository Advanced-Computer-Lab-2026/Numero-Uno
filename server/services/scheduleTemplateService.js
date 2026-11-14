const mongoose = require('mongoose');
const ScheduleTemplate = require('../models/ScheduleTemplate');

const ScheduleAssignment = require('../models/ScheduleAssignment');
const CourseOffering = require('../models/CourseOffering');
const AcademicTerm = require('../models/AcademicTerm');
const Notification = require('../models/Notification');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { ROLES, STUDENT_ROLES } = require('../constants/roles');
const { MAJORS, MIN_SEMESTER, MAX_SEMESTER, isWholeNumberBetween } = require('../utils/courseRules');
const { SLOT_TYPES, DAYS, slotLabel } = require('../utils/offeringRules');
const { termLabel } = require('../utils/termRules');
const {
  MAX_STUDY_GROUP_LENGTH,
  MAX_TEMPLATE_ENTRIES,
  MAX_STUDENTS_PER_ASSIGNMENT,
  normalizeStudyGroup,
  timesOverlap,
} = require('../utils/templateRules');

// Where each slot type's chosen group is kept on a template entry.
const SLOT_FIELDS = Object.freeze({ lecture: 'lectureSlot', tutorial: 'tutorialSlot', lab: 'labSlot' });

// Status returned for the weekly schedule created from a published template (Req 30).
const PROCESSED = 'Processed';

const NOT_FOUND = 'Schedule template not found.';

const isId = (value) => mongoose.isObjectIdOrHexString(value);
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const groupName = ({ major, semester, studyGroup }) => `${major} semester ${semester} group ${studyGroup}`;

// ---------------------------------------------------------------------------------------------------------
// Shapes sent to the client
// ---------------------------------------------------------------------------------------------------------

const slotDto = (slot) =>
  slot && {
    id: slot.id,
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    maxCapacity: slot.maxCapacity,
    assignedStudentCount: slot.assignedStudentCount,
    remainingCapacity: slot.maxCapacity - slot.assignedStudentCount,
  };

// Expects `entries.offering` populated with its course. An offering an Administrator has since deleted
// (possible only while the template is a draft with no students) comes back as `offering: null`.
function entryDto(entry) {
  const offering = entry.offering;
  if (!offering || !offering.course) return { offering: null, course: null, lecture: null, tutorial: null, lab: null };
  const dto = {
    offering: offering.id,
    published: offering.published,
    course: {
      id: offering.course.id,
      code: offering.course.code,
      name: offering.course.name,
      creditHours: offering.course.creditHours,
    },
  };
  for (const [type, field] of Object.entries(SLOT_FIELDS)) {
    dto[type] = entry[field] ? (slotDto(offering.slots.id(entry[field])) ?? null) : null;
  }
  return dto;
}

function templateDto(template, assignedStudentCount = 0) {
  const entries = template.entries.map(entryDto);
  return {
    id: template.id,
    academicTerm: template.academicTerm?.season
      ? { id: template.academicTerm.id, label: termLabel(template.academicTerm) }
      : { id: String(template.academicTerm), label: null },
    major: template.major,
    semester: template.semester,
    studyGroup: template.studyGroup,
    published: template.published,
    entries,
    totalCreditHours: entries.reduce((sum, entry) => sum + (entry.course?.creditHours ?? 0), 0),
    assignedStudentCount,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
  };
}

const POPULATE = [
  { path: 'academicTerm', select: 'season academicYear' },
  { path: 'entries.offering', select: 'course published slots', populate: { path: 'course', select: 'code name creditHours' } },
];

const findTemplate = (id) => ScheduleTemplate.findById(id).populate(POPULATE);

async function countAssignments(templateIds) {
  const rows = await ScheduleAssignment.aggregate([
    { $match: { template: { $in: templateIds } } },
    { $group: { _id: '$template', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map(({ _id, count }) => [String(_id), count]));
}

// ---------------------------------------------------------------------------------------------------------
// Reading and checking input
// ---------------------------------------------------------------------------------------------------------

// The fields that name the group (Req 28: "by major, semester and study group", in one term). With
// `partial`, only the fields present are read (Req 29); otherwise every one is required.
async function parseIdentity(body, { partial = false } = {}) {
  const identity = {};

  if (!partial || body.academicTerm !== undefined) {
    if (!isId(body.academicTerm)) throw new AppError(400, 'Choose an academic term.');
    const term = await AcademicTerm.findById(body.academicTerm);
    if (!term) throw new AppError(404, 'Academic term not found.');
    identity.academicTerm = term._id;
    identity.term = term;
  }
  if (!partial || body.major !== undefined) {
    if (!MAJORS.includes(body.major)) throw new AppError(400, `Major must be one of: ${MAJORS.join(', ')}.`);
    identity.major = body.major;
  }
  if (!partial || body.semester !== undefined) {
    if (!isWholeNumberBetween(body.semester, MIN_SEMESTER, MAX_SEMESTER)) {
      throw new AppError(400, `Semester must be a whole number from ${MIN_SEMESTER} to ${MAX_SEMESTER}.`);
    }
    identity.semester = body.semester;
  }
  if (!partial || body.studyGroup !== undefined) {
    const studyGroup = normalizeStudyGroup(body.studyGroup);
    if (!studyGroup) {
      throw new AppError(
        400,
        `Study group must be 1-${MAX_STUDY_GROUP_LENGTH} letters, digits, spaces or dashes, e.g. G1.`,
      );
    }
    identity.studyGroup = studyGroup;
  }
  return identity;
}

// [{ offering, lecture, tutorial, lab }] where each slot is a slot id, or null/omitted for none.
function parseEntries(value) {
  if (!Array.isArray(value)) throw new AppError(400, 'Entries must be a list of courses.');
  if (value.length > MAX_TEMPLATE_ENTRIES) {
    throw new AppError(400, `A template can have at most ${MAX_TEMPLATE_ENTRIES} courses.`);
  }
  return value.map((entry) => {
    if (!isPlainObject(entry) || !isId(entry.offering)) throw new AppError(400, 'Each course needs a course offering.');
    const parsed = { offering: String(entry.offering) };
    for (const type of SLOT_TYPES) {
      const slot = entry[type];
      if (slot !== undefined && slot !== null && slot !== '' && !isId(slot)) {
        throw new AppError(400, `Invalid ${type} group.`);
      }
      parsed[type] = slot ? String(slot) : null;
    }
    return parsed;
  });
}

// The stored entries in the shape parseEntries returns, so saved templates are checked the same way.
const storedEntries = (template) =>
  template.entries.map((entry) => ({
    offering: String(entry.offering?._id ?? entry.offering),
    lecture: entry.lectureSlot ? String(entry.lectureSlot) : null,
    tutorial: entry.tutorialSlot ? String(entry.tutorialSlot) : null,
    lab: entry.labSlot ? String(entry.labSlot) : null,
  }));

// Checks every course of a template against the current offerings and returns what to store. Each offering
// must be published, in the template's term and open to its major and semester; one group of each slot
// type the offering has must be chosen; and no two chosen slots may overlap. Throws on the first problem.
async function resolveEntries(entries, { academicTerm, major, semester }, session) {
  const offerings = await CourseOffering.find({ _id: { $in: entries.map((entry) => entry.offering) } }).session(session).populate(
    'course',
    'code',
  );
  const byId = new Map(offerings.map((offering) => [offering.id, offering]));

  const seen = new Set();
  const chosen = []; // { offering, slot, label }
  const stored = entries.map((entry) => {
    const offering = byId.get(entry.offering);
    if (!offering || !offering.course) throw new AppError(400, 'One of the chosen course offerings no longer exists.');
    const code = offering.course.code;

    if (seen.has(offering.id)) throw new AppError(400, `${code} is in the template more than once.`);
    seen.add(offering.id);

    if (String(offering.academicTerm) !== String(academicTerm)) {
      throw new AppError(400, `The ${code} offering belongs to a different academic term.`);
    }
    if (!offering.published) throw new AppError(400, `The ${code} offering is not published yet.`);
    if (!offering.eligibleGroups.some((group) => group.major === major && group.semester === semester)) {
      throw new AppError(400, `${code} is not offered to ${major} semester ${semester}.`);
    }
    if (offering.slots.length === 0) throw new AppError(400, `${code} has no lecture, tutorial or lab groups yet.`);

    const row = { offering: offering._id };
    for (const [type, field] of Object.entries(SLOT_FIELDS)) {
      const offered = offering.slots.some((slot) => slot.type === type);
      const slotId = entry[type];
      if (offered && !slotId) throw new AppError(400, `Choose a ${type} group for ${code}.`);
      if (!offered && slotId) throw new AppError(400, `${code} has no ${type} groups.`);
      if (!slotId) {
        row[field] = null;
        continue;
      }
      const slot = offering.slots.id(slotId);
      if (!slot || slot.type !== type) throw new AppError(400, `Choose one of ${code}'s ${type} groups.`);
      row[field] = slot._id;
      chosen.push({ offering, slot, label: `${code} ${slotLabel(slot)}` });
    }
    return row;
  });

  for (let i = 0; i < chosen.length; i += 1) {
    for (let j = i + 1; j < chosen.length; j += 1) {
      const [a, b] = [chosen[i], chosen[j]];
      if (timesOverlap(a.slot, b.slot)) {
        throw new AppError(
          409,
          `${a.label} (${a.slot.day} ${a.slot.startTime}-${a.slot.endTime}) clashes with ${b.label} ` +
            `(${b.slot.day} ${b.slot.startTime}-${b.slot.endTime}).`,
        );
      }
    }
  }

  return stored;
}

// ---------------------------------------------------------------------------------------------------------
// Slot seat counts
// ---------------------------------------------------------------------------------------------------------

// Every slot a student of the template sits in, as "offeringId:slotId".
const slotKeys = (entries) =>
  entries.flatMap((entry) =>
    Object.values(SLOT_FIELDS)
      .filter((field) => entry[field])
      .map((field) => `${String(entry.offering?._id ?? entry.offering)}:${String(entry[field])}`),
  );

// Adds `times` x (+1 for every slot of `added`, -1 for every slot of `removed`) to `deltas`.
function addDeltas(deltas, { added = [], removed = [], times = 1 }) {
  for (const key of added) deltas.set(key, (deltas.get(key) ?? 0) + times);
  for (const key of removed) deltas.set(key, (deltas.get(key) ?? 0) - times);
  return deltas;
}

// One slot's assignedStudentCount += delta. A seat is only taken when the slot still has room, checked in
// the update's filter so two Coordinators cannot both take the last seat.
async function changeSlotCount(key, delta, session) {
  const [offeringId, slotId] = key.split(':');
  const offering = await CourseOffering.findById(offeringId).session(session).populate('course', 'code');
  const slot = offering?.slots.id(slotId);
  if (!slot) throw new AppError(409, 'A group in this schedule no longer exists. Reload and try again.');

  const match =
    delta > 0
      ? { _id: slot._id, maxCapacity: slot.maxCapacity, assignedStudentCount: { $lte: slot.maxCapacity - delta } }
      : { _id: slot._id, assignedStudentCount: { $gte: -delta } };
  const { modifiedCount } = await CourseOffering.updateOne(
    { _id: offering._id, slots: { $elemMatch: match } },
    { $inc: { 'slots.$.assignedStudentCount': delta } },
    { session },
  );
  if (modifiedCount === 1) return;

  if (delta > 0) {
    const remaining = slot.maxCapacity - slot.assignedStudentCount;
    throw new AppError(
      409,
      `${offering.course?.code ?? 'A course'} ${slotLabel(slot)} has ${remaining} seat${remaining === 1 ? '' : 's'} ` +
        `left, but ${delta} ${delta === 1 ? 'is' : 'are'} needed.`,
    );
  }
  throw new AppError(409, 'Seat counts changed while saving. Reload and try again.');
}

// Applies every delta, or none: if one slot is full, the ones already changed are put back. Seats are freed
// before any are taken.
async function applySlotDeltas(deltas, session) {
  const ordered = [...deltas].filter(([, delta]) => delta !== 0).sort(([, a], [, b]) => a - b);
  const applied = [];
  try {
    for (const [key, delta] of ordered) {
      await changeSlotCount(key, delta, session);
      applied.push([key, delta]);
    }
  } catch (error) {
    if (!session) await revertSlotDeltas(applied);
    throw error;
  }
  return applied;
}

async function revertSlotDeltas(applied) {
  for (const [key, delta] of [...applied].reverse()) {
    const [offeringId, slotId] = key.split(':');
    await CourseOffering.updateOne(
      { _id: offeringId, 'slots._id': slotId },
      { $inc: { 'slots.$.assignedStudentCount': -delta } },
    ).catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------------------
// Req 28-30
// ---------------------------------------------------------------------------------------------------------

async function assertGroupIsFree(identity, excludeId) {
  const existing = await ScheduleTemplate.findOne({
    academicTerm: identity.academicTerm,
    major: identity.major,
    semester: identity.semester,
    studyGroup: identity.studyGroup,
    ...(excludeId && { _id: { $ne: excludeId } }),
  });
  if (existing) {
    const term = identity.term ?? (await AcademicTerm.findById(identity.academicTerm));
    throw new AppError(409, `${groupName(identity)} already has a template for ${termLabel(term)}.`);
  }
}

const duplicateKeyToConflict = (error, identity) => {
  if (error?.code === 11000) throw new AppError(409, `${groupName(identity)} already has a template for this term.`);
  throw error;
};

async function listTemplates(query = {}) {
  const filter = {};
  if (query.term !== undefined && query.term !== '') {
    if (!isId(query.term)) throw new AppError(400, 'Invalid academic term.');
    filter.academicTerm = query.term;
  }
  if (query.major !== undefined && query.major !== '') {
    if (!MAJORS.includes(query.major)) throw new AppError(400, `Major must be one of: ${MAJORS.join(', ')}.`);
    filter.major = query.major;
  }
  if (query.semester !== undefined && query.semester !== '') {
    const semester = Number(query.semester);
    if (!isWholeNumberBetween(semester, MIN_SEMESTER, MAX_SEMESTER)) throw new AppError(400, 'Invalid semester.');
    filter.semester = semester;
  }

  const templates = await ScheduleTemplate.find(filter)
    .populate(POPULATE)
    .sort({ major: 1, semester: 1, studyGroup: 1 })
    .collation({ locale: 'en', numericOrdering: true });
  const counts = await countAssignments(templates.map((template) => template._id));
  return templates.map((template) => templateDto(template, counts.get(template.id) ?? 0));
}

// Only the published scheduling inputs needed by the template editor; never account data.
async function listAvailableOfferings(term) {
  if (!isId(term)) throw new AppError(400, 'Choose an academic term.');
  return CourseOffering.find({ academicTerm: term, published: true })
    .select('course eligibleGroups slots published')
    .populate('course', 'code name creditHours');
}

async function getTemplate(id) {
  if (!isId(id)) throw new AppError(404, NOT_FOUND);
  const template = await findTemplate(id);
  if (!template) throw new AppError(404, NOT_FOUND);
  const counts = await countAssignments([template._id]);
  return templateDto(template, counts.get(template.id) ?? 0);
}

// Req 28: a new template is always a draft. Its courses can be added now or later (Req 29).
async function createTemplate(body, coordinator) {
  if (!isPlainObject(body)) throw new AppError(400, 'Request body must be an object.');
  const identity = await parseIdentity(body);
  const entries = await resolveEntries(parseEntries(body.entries ?? []), identity);
  await assertGroupIsFree(identity);

  const template = await ScheduleTemplate.create({
    academicTerm: identity.academicTerm,
    major: identity.major,
    semester: identity.semester,
    studyGroup: identity.studyGroup,
    entries,
    published: false,
    createdBy: coordinator._id,
    updatedBy: coordinator._id,
  }).catch((error) => duplicateKeyToConflict(error, identity));

  return getTemplate(template.id);
}

// Req 29: change the group it is for and/or its courses and slots. Students already following the template
// move with it: their seats are released from the slots it no longer uses and taken in the new ones.
async function updateTemplate(id, body, coordinator) {
  if (!isPlainObject(body)) throw new AppError(400, 'Request body must be an object.');
  if (!isId(id)) throw new AppError(404, NOT_FOUND);
  const template = await ScheduleTemplate.findById(id);
  if (!template) throw new AppError(404, NOT_FOUND);

  const changes = await parseIdentity(body, { partial: true });
  const identity = {
    academicTerm: changes.academicTerm ?? template.academicTerm,
    term: changes.term,
    major: changes.major ?? template.major,
    semester: changes.semester ?? template.semester,
    studyGroup: changes.studyGroup ?? template.studyGroup,
  };
  const identityChanged =
    String(identity.academicTerm) !== String(template.academicTerm) ||
    identity.major !== template.major ||
    identity.semester !== template.semester ||
    identity.studyGroup !== template.studyGroup;

  if (!identityChanged && body.entries === undefined) return getTemplate(id);

  const assigned = await ScheduleAssignment.countDocuments({ template: template._id });
  if (identityChanged && assigned > 0) {
    throw new AppError(
      409,
      `Reassign this group's ${assigned} student${assigned === 1 ? '' : 's'} before changing its term, major, ` +
        'semester or study group.',
    );
  }
  if (identityChanged) await assertGroupIsFree(identity, template._id);

  const requested = body.entries !== undefined ? parseEntries(body.entries) : storedEntries(template);
  const entries = await resolveEntries(requested, identity);
  if (template.published && entries.length === 0) {
    throw new AppError(400, 'A published template needs at least one course. Unpublish it first to empty it.');
  }

  const applied =
    assigned > 0
      ? await applySlotDeltas(
          addDeltas(new Map(), { added: slotKeys(entries), removed: slotKeys(template.entries), times: assigned }),
        )
      : [];

  template.set({
    academicTerm: identity.academicTerm,
    major: identity.major,
    semester: identity.semester,
    studyGroup: identity.studyGroup,
    entries,
    updatedBy: coordinator._id,
  });
  try {
    await template.save();
  } catch (error) {
    await revertSlotDeltas(applied);
    duplicateKeyToConflict(error, identity);
  }

  if (assigned > 0 && body.entries !== undefined) {
    await notifyStudents(
      await ScheduleAssignment.find({ template: template._id }).distinct('student'),
      `The schedule of your study group ${template.studyGroup} was updated. Check your weekly schedule.`,
    );
  }
  return getTemplate(id);
}

// Publishing re-checks the courses, since an offering may have been unpublished or changed since they were
// saved. A template cannot be unpublished while students follow it.
async function setPublication(id, published, coordinator) {
  if (!isId(id)) throw new AppError(404, NOT_FOUND);
  if (typeof published !== 'boolean') throw new AppError(400, 'Published must be true or false.');
  const template = await ScheduleTemplate.findById(id);
  if (!template) throw new AppError(404, NOT_FOUND);

  if (published) {
    if (template.entries.length === 0) throw new AppError(400, 'Add at least one course before publishing.');
    template.entries = await resolveEntries(storedEntries(template), template);
  } else {
    const assigned = await ScheduleAssignment.countDocuments({ template: template._id });
    if (assigned > 0) {
      throw new AppError(
        409,
        `Reassign this group's ${assigned} student${assigned === 1 ? '' : 's'} before unpublishing it.`,
      );
    }
  }

  template.published = published;
  template.updatedBy = coordinator._id;
  await template.save();
  return getTemplate(id);
}

const studentDto = (student, assignment) => ({
  id: student.id,
  fullName: student.fullName,
  email: student.email,
  studentId: student.studentId,
  major: student.major,
  currentSemester: student.currentSemester,
  assignedTemplate: assignment
    ? { id: String(assignment.template._id ?? assignment.template), studyGroup: assignment.template.studyGroup ?? null }
    : null,
});

// The active normal students who may follow this template (same major and semester), each with the group
// they currently follow in the template's term, if any.
async function listEligibleStudents(id) {
  if (!isId(id)) throw new AppError(404, NOT_FOUND);
  const template = await ScheduleTemplate.findById(id);
  if (!template) throw new AppError(404, NOT_FOUND);

  const students = await User.find({
    role: ROLES.NORMAL_STUDENT,
    isActive: true,
    major: template.major,
    currentSemester: template.semester,
  })
    .select('fullName email studentId major currentSemester')
    .sort({ fullName: 1, email: 1 });
  const assignments = await ScheduleAssignment.find({
    academicTerm: template.academicTerm,
    student: { $in: students.map((student) => student._id) },
  }).populate('template', 'studyGroup');
  const byStudent = new Map(assignments.map((assignment) => [String(assignment.student), assignment]));
  return students.map((student) => studentDto(student, byStudent.get(student.id)));
}

// Req 30: each student's processed schedule becomes this group's published template for the term. Students
// already in another group of the term are moved, giving up their seats there. All-or-nothing.
async function assignStudents(id, studentIds, coordinator) {
  const outcome = await mongoose.connection.transaction((session) => assignStudentsInSession(id, studentIds, coordinator, session));
  await notifyStudents(outcome.recipientIds,
    `You are now in study group ${outcome.studyGroup} for ${outcome.term}. Your weekly schedule is ready.`);
  return {
    assigned: outcome.assigned,
    unchanged: outcome.unchanged,
    students: await listEligibleStudents(id),
    template: await getTemplate(id),
  };
}

async function assignStudentsInSession(id, studentIds, coordinator, session) {
  if (!isId(id)) throw new AppError(404, NOT_FOUND);
  if (!Array.isArray(studentIds) || studentIds.length === 0) throw new AppError(400, 'Choose at least one student.');
  if (studentIds.length > MAX_STUDENTS_PER_ASSIGNMENT) {
    throw new AppError(400, `Assign at most ${MAX_STUDENTS_PER_ASSIGNMENT} students at a time.`);
  }
  if (!studentIds.every(isId)) throw new AppError(400, 'Invalid student id.');
  const ids = [...new Set(studentIds.map(String))];

  const template = await ScheduleTemplate.findById(id).session(session).populate('academicTerm', 'season academicYear');
  if (!template) throw new AppError(404, NOT_FOUND);
  if (!template.published) throw new AppError(409, 'Publish this template before assigning students to it.');
  // Serialize assignment against concurrent edits/unpublication of this same template.
  const claim = await ScheduleTemplate.updateOne({ _id: template._id, published: true }, { $inc: { __v: 1 } }, { session });
  if (claim.modifiedCount !== 1) throw new AppError(409, 'The template changed. Reload and try again.');
  // The offerings may have changed since the template was published.
  await resolveEntries(storedEntries(template), { ...template.toObject(), academicTerm: template.academicTerm._id }, session);

  const students = await User.find({ _id: { $in: ids }, role: ROLES.NORMAL_STUDENT, isActive: true }).session(session);
  if (students.length !== ids.length) {
    throw new AppError(404, 'One or more students were not found or are not active normal students.');
  }
  const mismatch = students.find((s) => s.major !== template.major || s.currentSemester !== template.semester);
  if (mismatch) {
    throw new AppError(
      400,
      `${mismatch.fullName} is ${mismatch.major ?? 'no major'} semester ${mismatch.currentSemester ?? '?'}, ` +
        `but this group is ${template.major} semester ${template.semester}.`,
    );
  }

  const existing = await ScheduleAssignment.find({
    academicTerm: template.academicTerm._id,
    student: { $in: ids },
  }).session(session).populate('template', 'entries');
  const current = new Map(existing.map((assignment) => [String(assignment.student), assignment]));
  const moving = students.filter((student) => String(current.get(student.id)?.template?._id) !== template.id);

  const newKeys = slotKeys(template.entries);
  const deltas = new Map();
  for (const student of moving) {
    const previous = current.get(student.id)?.template;
    addDeltas(deltas, { added: newKeys, removed: previous ? slotKeys(previous.entries) : [] });
  }
  await applySlotDeltas(deltas, session);

    if (moving.length > 0) {
      await ScheduleAssignment.bulkWrite(
        moving.map((student) => ({
          updateOne: {
            filter: { student: student._id, academicTerm: template.academicTerm._id },
            update: { $set: { template: template._id, assignedBy: coordinator._id } },
            upsert: true,
          },
        })),
        { session },
      );
      await User.updateMany(
        { _id: { $in: moving.map((student) => student._id) } },
        { $set: { studyGroup: template.studyGroup, scheduleStatus: 'Schedule Assigned' } },
        { session },
      );
    }

  return {
    assigned: moving.length,
    unchanged: students.length - moving.length,
    recipientIds: moving.map((student) => student._id),
    studyGroup: template.studyGroup,
    term: termLabel(template.academicTerm),
  };
}

// In-app notifications (Req 5) never block the change they describe.
async function notifyStudents(recipients, message) {
  if (recipients.length === 0) return;
  await Notification.insertMany(recipients.map((recipient) => ({ recipient, message, type: 'schedule' }))).catch(
    (error) => console.error('Could not notify students of a schedule change:', error),
  );
}

// ---- What students see of their standard schedule (Req 31-34, 49) ----
// A normal student's processed schedule is the published template of the group they are assigned to (Req 30).

const SCHEDULE_POPULATE = [
  { path: 'academicTerm', select: 'season academicYear termStart' },
  { path: 'entries.offering', select: 'course slots', populate: { path: 'course', select: 'code name creditHours' } },
];

const byDayAndTime = (a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.startTime.localeCompare(b.startTime);

// A template (populated with SCHEDULE_POPULATE) as students see it: each course with its lecture, tutorial and
// lab group resolved from the offering, and every slot of the week with its course, by day and time.
function describeTemplate(template) {
  const courses = template.entries
    .filter((entry) => entry.offering)
    .map((entry) => {
      const { offering } = entry;
      const slotOf = (field) => (entry[field] && slotDto(offering.slots.id(entry[field]))) || null;
      return {
        offeringId: String(offering._id),
        code: offering.course?.code ?? '',
        name: offering.course?.name ?? '',
        creditHours: offering.course?.creditHours ?? 0,
        lecture: slotOf('lectureSlot'),
        tutorial: slotOf('tutorialSlot'),
        lab: slotOf('labSlot'),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const slots = courses
    .flatMap((course) =>
      SLOT_TYPES.map((type) => course[type])
        .filter(Boolean)
        .map((slot) => ({ ...slot, courseCode: course.code, courseName: course.name })),
    )
    .sort(byDayAndTime);
  return {
    id: String(template._id),
    term: template.academicTerm ? termLabel(template.academicTerm) : null,
    group: { major: template.major, semester: template.semester, studyGroup: template.studyGroup },
    totalCreditHours: courses.reduce((sum, course) => sum + course.creditHours, 0),
    courses,
    slots,
  };
}

// The student's current group: their assignment in the latest-starting term, or null.
async function currentTemplateOf(studentId) {
  const assignments = await ScheduleAssignment.find({ student: studentId }).populate('academicTerm', 'termStart');
  if (assignments.length === 0) return null;
  const latest = assignments.reduce((a, b) => ((b.academicTerm?.termStart ?? 0) > (a.academicTerm?.termStart ?? 0) ? b : a));
  return ScheduleTemplate.findById(latest.template).populate(SCHEDULE_POPULATE);
}

// Req 31 & 49: the weekly schedule of one student, or an empty one with a status when there is none yet
// (Advising Students' schedules are built by their Advisor in a later sprint).
async function getStudentSchedule(studentId) {
  const student = isId(studentId)
    ? await User.findOne({ _id: studentId, role: { $in: STUDENT_ROLES } }).select('fullName studentId role')
    : null;
  if (!student) throw new AppError(404, 'Student not found.');

  if (student.role === 'advising_student') {
    const schedule = await require('./advisingDraftService').studentSchedule(studentId);
    if (schedule) return schedule;
  }
  const template = await currentTemplateOf(student._id);
  const studentDto = { id: student.id, fullName: student.fullName, studentId: student.studentId ?? null };
  if (!template) {
    return { student: studentDto, status: 'No schedule yet', term: null, group: null, schedule: { slots: [] }, canPrint: false };
  }
  const { term, group, slots } = describeTemplate(template);
  return { student: studentDto, status: PROCESSED, term, group, schedule: { slots }, canPrint: slots.length > 0 };
}

// Req 32 & 33: the registered courses, each with its credit hours and assigned lecture, tutorial and lab.
async function getRegisteredCourses(studentId) {
  const student = await User.findById(studentId).select('role');
  if (student?.role === 'advising_student') {
    const courses = await require('./advisingDraftService').studentSchedule(studentId, true);
    if (courses) return courses;
  }
  const template = await currentTemplateOf(studentId);
  if (!template) return { term: null, totalCreditHours: 0, courses: [] };
  const { term, totalCreditHours, courses } = describeTemplate(template);
  return { term, totalCreditHours, courses };
}

// Req 34: groups a normal student could swap into: published templates of the same term, other than their own,
// whose set of course codes is exactly theirs (no extra, no missing), each with its full weekly schedule.
async function getEligibleSwapGroups(studentId) {
  const current = await currentTemplateOf(studentId);
  if (!current) return [];
  const codesOf = (described) => described.courses.map((course) => course.code).sort().join('|');
  const mine = codesOf(describeTemplate(current));

  const candidates = await ScheduleTemplate.find({
    academicTerm: current.academicTerm._id,
    published: true,
    _id: { $ne: current._id },
  })
    .populate(SCHEDULE_POPULATE)
    .sort({ major: 1, semester: 1, studyGroup: 1 });
  return candidates.map(describeTemplate).filter((group) => codesOf(group) === mine);
}

module.exports = {
  listAvailableOfferings,
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  setPublication,
  listEligibleStudents,
  assignStudents,
  getStudentSchedule,
  getRegisteredCourses,
  getEligibleSwapGroups
};
