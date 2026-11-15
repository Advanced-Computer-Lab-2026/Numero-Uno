const mongoose = require('mongoose');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const SchedulingPreference = require('../models/SchedulingPreference');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const User = require('../models/User');
const { getStudentPreferences } = require('./schedulingPreferenceService');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');
const { termLabel } = require('../utils/termRules');
const { SLOT_TYPES } = require('../utils/offeringRules');
const { STATUS_LABELS, assertEditable, slotDto } = require('../utils/advisingScheduleRules');
const { SLOT_FIELDS, slotKeys, addDeltas, applySlotDeltas } = require('./seatService');

const standardHoursForSemester = (semester) => {
  if (semester >= 3 && semester <= 4) return 34;
  if (semester >= 5 && semester <= 6) return 30;
  if (semester === 7) return 28;
  if (semester >= 8) return 24;
  return null;
};

const allowedHoursForStudent = (student) => {
  const standardHours = standardHoursForSemester(student.currentSemester);
  if (standardHours === null) return null;
  return student.gpa >= 3.7 ? Math.ceil(standardHours * 0.75) : standardHours;
};

const isId = (value) => mongoose.isObjectIdOrHexString(value);

const preferenceDto = (preference) => preference && ({
  items: preference.items.map(({ type, priority, day, startTime, endTime, groupNumber }) => ({ type, priority, day, startTime, endTime, groupNumber })),
  note: preference.note,
  updatedAt: preference.updatedAt,
});

const courseDto = (course) => ({
  id: course.id,
  code: course.code,
  name: course.name,
  creditHours: course.creditHours,
  prerequisites: (course.prerequisites || []).map((item) => ({ id: item.id, code: item.code, name: item.name })),
});

const offeringDto = (offering) => ({
  id: offering.id,
  course: courseDto(offering.course),
  remainingSlots: offering.slots.reduce((total, slot) => total + Math.max(0, slot.maxCapacity - slot.assignedStudentCount), 0),
  // Req 75-78: the slot types the course needs a group of.
  slotTypes: SLOT_TYPES.filter((type) => offering.slots.some((slot) => slot.type === type)),
});

// Req 75-78: the lecture, tutorial and lab group chosen for a draft course (null when not chosen yet).
const chosenSlotsDto = (entry) =>
  Object.fromEntries(
    SLOT_TYPES.map((type) => [type, (entry[SLOT_FIELDS[type]] && slotDto(entry.offering.slots.id(entry[SLOT_FIELDS[type]]))) || null]),
  );

async function findDraft(id, session = null) {
  if (!isId(id)) throw new AppError(404, 'Schedule draft not found.');
  const draft = await AdvisingScheduleDraft.findById(id)
    .session(session)
    .populate('student', 'fullName email studentId major currentSemester gpa')
    .populate('academicTerm', 'season academicYear')
    .populate({ path: 'entries.offering', populate: { path: 'course', populate: { path: 'prerequisites', select: 'code name' } } });
  if (!draft) throw new AppError(404, 'Schedule draft not found.');
  return draft;
}

async function draftDto(draft) {
  const preference = await SchedulingPreference.findOne({ student: draft.student._id, academicTerm: draft.academicTerm._id });
  const entries = draft.entries.filter((entry) => entry.offering?.course);
  const selectedHours = entries.reduce((total, entry) => total + (entry.offering.course.creditHours || 0), 0);
  const allowedHours = allowedHoursForStudent(draft.student);
  const extraHours = allowedHours === null ? null : Math.max(0, selectedHours - allowedHours);
  return {
    id: draft.id,
    status: draft.status,
    // Req 80 & 81
    statusLabel: STATUS_LABELS[draft.status] ?? draft.status,
    version: draft.version ?? 0,
    readyAt: draft.readyAt ?? null,
    processedAt: draft.processedAt ?? null,
    student: { id: draft.student.id, fullName: draft.student.fullName, email: draft.student.email, studentId: draft.student.studentId, major: draft.student.major, currentSemester: draft.student.currentSemester, gpa: draft.student.gpa ?? null },
    creditHours: {
      selected: selectedHours,
      allowed: allowedHours,
      extra: extraHours,
      remaining: allowedHours === null ? null : Math.max(0, allowedHours - selectedHours),
    },
    term: { id: draft.academicTerm.id, label: termLabel(draft.academicTerm), season: draft.academicTerm.season, academicYear: draft.academicTerm.academicYear },
    preferences: preferenceDto(preference),
    entries: entries.map((entry) => ({ offering: offeringDto(entry.offering), mandatory: entry.mandatory, slots: chosenSlotsDto(entry) })),
    updatedAt: draft.updatedAt,
  };
}

async function getContext() {
  const [students, terms] = await Promise.all([
    User.find({ role: ROLES.ADVISING_STUDENT, isActive: true }).select('fullName email studentId major currentSemester').sort({ fullName: 1 }),
    AcademicTerm.find().select('season academicYear termStart').sort({ termStart: -1 }),
  ]);
  return {
    students: students.map((student) => ({ id: student.id, fullName: student.fullName, email: student.email, studentId: student.studentId, major: student.major, currentSemester: student.currentSemester })),
    terms: terms.map((term) => ({ id: term.id, label: termLabel(term), season: term.season, academicYear: term.academicYear })),
  };
}

async function createDraft({ studentId, academicTermId }, staff) {
  if (!isId(studentId)) throw new AppError(400, 'Choose a valid advising student.');
  if (!isId(academicTermId)) throw new AppError(400, 'Choose a valid academic term.');
  const [student, term] = await Promise.all([
    User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }),
    AcademicTerm.findById(academicTermId),
  ]);
  if (!student) throw new AppError(404, 'Advising student not found.');
  if (!term) throw new AppError(404, 'Academic term not found.');

  let draft = await AdvisingScheduleDraft.findOne({ student: student._id, academicTerm: term._id });
  if (!draft) {
    draft = await AdvisingScheduleDraft.create({ student: student._id, academicTerm: term._id, createdBy: staff._id, updatedBy: staff._id });
    await User.updateOne({ _id: student._id }, { $set: { scheduleStatus: 'Draft', blockingStep: 'Schedule drafting' } });
  }
  return draftDto(await findDraft(draft.id));
}

async function getDraft(id) {
  return draftDto(await findDraft(id));
}

// Req 70: offerings for the draft term whose courses the student may take now.
async function getEligibleCourses(id) {
  const draft = await findDraft(id);
  const student = draft.student;
  if (!student.major || !student.currentSemester) return [];

  const records = await StudentCourseRecord.find({ student: student._id }).select('course status createdAt');
  // A completed attempt after a failed/unattended attempt clears that mandatory repeat.
  const latestByCourse = new Map();
  for (const record of records) {
    const key = String(record.course);
    const prior = latestByCourse.get(key);
    if (!prior || prior.createdAt < record.createdAt) latestByCourse.set(key, record);
  }
  const latestRecords = [...latestByCourse.values()];
  const completedRecords = latestRecords.filter((record) => record.status === 'completed');
  const completedIds = new Set(completedRecords.map((record) => String(record.course)));
  const unavailableIds = new Set(latestRecords.filter((record) => ['completed', 'current'].includes(record.status)).map((record) => String(record.course)));
  const selectedOfferingIds = new Set(draft.entries.map((entry) => String(entry.offering?._id ?? entry.offering)));
  const unresolvedMandatoryIds = new Set(latestRecords.filter((record) => ['failed', 'unattended'].includes(record.status)).map((record) => String(record.course)));

  const offerings = await CourseOffering.find({
    academicTerm: draft.academicTerm._id,
    published: true,
    'eligibleGroups.major': student.major,
    'eligibleGroups.semester': { $lte: student.currentSemester },
  }).populate({ path: 'course', populate: { path: 'prerequisites', select: 'code name' } });

  return offerings.filter((offering) => {
    const course = offering.course;
    if (!course || unavailableIds.has(course.id) || unresolvedMandatoryIds.has(course.id) || selectedOfferingIds.has(offering.id)) return false;
    const progression = course.majors.find((item) => item.major === student.major);
    if (!progression || progression.semester > student.currentSemester) return false;
    return course.prerequisites.every((prerequisite) => completedIds.has(prerequisite.id));
  }).map(offeringDto);
}

async function addNonMandatoryCourse(id, offeringId, staff) {
  if (!isId(offeringId)) throw new AppError(400, 'Choose a valid course offering.');
  const draft = await findDraft(id);
  assertEditable(draft);
  const eligible = await getEligibleCourses(id);
  const offering = eligible.find((item) => item.id === String(offeringId));
  if (!offering) throw new AppError(409, 'This course is not currently eligible for this draft.');
  draft.entries.push({ offering: offeringId, mandatory: false });
  draft.updatedBy = staff._id;
  await draft.save();
  return draftDto(await findDraft(draft.id));
}

async function removeNonMandatoryCourse(id, offeringId, staff) {
  if (!isId(offeringId)) throw new AppError(400, 'Choose a valid course offering.');
  // Req 78: the course's chosen lecture, tutorial and lab groups get their seats back, in the same transaction.
  await mongoose.connection.transaction(async (session) => {
    const draft = await findDraft(id, session);
    assertEditable(draft);
    const entry = draft.entries.find((item) => String(item.offering?._id ?? item.offering) === String(offeringId));
    if (!entry) throw new AppError(404, 'This course is not in the draft.');
    if (entry.mandatory) throw new AppError(409, 'Mandatory courses cannot be removed here.');
    const seats = slotKeys([entry]);
    if (seats.length > 0) await applySlotDeltas(addDeltas(new Map(), { removed: seats }), session);
    draft.entries = draft.entries.filter((item) => String(item.offering?._id ?? item.offering) !== String(offeringId));
    draft.updatedBy = staff._id;
    await draft.save({ session });
  });
  return draftDto(await findDraft(id));
}

// Req 74: drafts are persisted on every edit; this explicit save renews its updatedBy/updatedAt audit fields.
async function saveDraft(id, staff) {
  const draft = await findDraft(id);
  draft.updatedBy = staff._id;
  await draft.save();
  return draftDto(await findDraft(draft.id));
}

module.exports = { getContext, createDraft, getDraft, getEligibleCourses, addNonMandatoryCourse, removeNonMandatoryCourse, saveDraft };
