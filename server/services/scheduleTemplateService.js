const mongoose = require('mongoose');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const CourseOffering = require('../models/CourseOffering');
const AcademicTerm = require('../models/AcademicTerm');
const AppError = require('../utils/AppError');
const { MAJORS, MIN_SEMESTER, MAX_SEMESTER, isWholeNumberBetween } = require('../utils/courseRules');
const { SLOT_TYPES, slotLabel } = require('../utils/offeringRules');
const { termLabel } = require('../utils/termRules');
const {
  MAX_STUDY_GROUP_LENGTH,
  MAX_TEMPLATE_ENTRIES,
  normalizeStudyGroup,
  timesOverlap,
} = require('../utils/templateRules');

// Where each slot type's chosen group is kept on a template entry.
const SLOT_FIELDS = Object.freeze({ lecture: 'lectureSlot', tutorial: 'tutorialSlot', lab: 'labSlot' });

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

function templateDto(template) {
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
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
  };
}

const POPULATE = [
  { path: 'academicTerm', select: 'season academicYear' },
  { path: 'entries.offering', select: 'course published slots', populate: { path: 'course', select: 'code name creditHours' } },
];

const findTemplate = (id) => ScheduleTemplate.findById(id).populate(POPULATE);

// ---------------------------------------------------------------------------------------------------------
// Reading and checking input
// ---------------------------------------------------------------------------------------------------------

// The fields that name the group (Req 28: "by major, semester and study group", in one term). All required.
async function parseIdentity(body) {
  if (!isId(body.academicTerm)) throw new AppError(400, 'Choose an academic term.');
  const term = await AcademicTerm.findById(body.academicTerm);
  if (!term) throw new AppError(404, 'Academic term not found.');
  if (!MAJORS.includes(body.major)) throw new AppError(400, `Major must be one of: ${MAJORS.join(', ')}.`);
  if (!isWholeNumberBetween(body.semester, MIN_SEMESTER, MAX_SEMESTER)) {
    throw new AppError(400, `Semester must be a whole number from ${MIN_SEMESTER} to ${MAX_SEMESTER}.`);
  }
  const studyGroup = normalizeStudyGroup(body.studyGroup);
  if (!studyGroup) {
    throw new AppError(400, `Study group must be 1-${MAX_STUDY_GROUP_LENGTH} letters, digits, spaces or dashes, e.g. G1.`);
  }
  return { academicTerm: term._id, term, major: body.major, semester: body.semester, studyGroup };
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

// Checks every course of a template against the current offerings and returns what to store. Each offering
// must be published, in the template's term and open to its major and semester; one group of each slot
// type the offering has must be chosen; and no two chosen slots may overlap. Throws on the first problem.
async function resolveEntries(entries, { academicTerm, major, semester }) {
  const offerings = await CourseOffering.find({ _id: { $in: entries.map((entry) => entry.offering) } }).populate(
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
// Req 28
// ---------------------------------------------------------------------------------------------------------

async function assertGroupIsFree(identity) {
  const existing = await ScheduleTemplate.findOne({
    academicTerm: identity.academicTerm,
    major: identity.major,
    semester: identity.semester,
    studyGroup: identity.studyGroup,
  });
  if (existing) {
    throw new AppError(409, `${groupName(identity)} already has a template for ${termLabel(identity.term)}.`);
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
  return templates.map((template) => templateDto(template));
}

async function getTemplate(id) {
  if (!isId(id)) throw new AppError(404, NOT_FOUND);
  const template = await findTemplate(id);
  if (!template) throw new AppError(404, NOT_FOUND);
  return templateDto(template);
}

// Req 28: a new template is always a draft, with or without its courses.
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
  }).catch((error) => duplicateKeyToConflict(error, identity));

  return getTemplate(template.id);
}

module.exports = {
  listTemplates,
  getTemplate,
  createTemplate,
};
