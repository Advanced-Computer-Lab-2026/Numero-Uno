const Course = require('../models/Course');
const AppError = require('../utils/AppError');
const { SEASONS } = require('../utils/termRules');
const {
  MAJORS,
  COURSE_TYPES,
  MIN_SEMESTER,
  MAX_SEMESTER,
  MIN_CREDIT_HOURS,
  MAX_CREDIT_HOURS,
  MAX_NAME_LENGTH,
  MAX_PREREQUISITES,
  normalizeCourseCode,
  isWholeNumberBetween,
  CODE_COLLATION,
  LIST_COLLATION,
} = require('../utils/courseRules');

const PREREQUISITES_NOT_FOUND = 'One or more prerequisites are not in the catalogue.';
const OBJECT_ID = /^[a-f\d]{24}$/i;

const isBlank = (value) => value === undefined || value === null || value === '';
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const inOrderOf = (order) => (a, b) => order.indexOf(a) - order.indexOf(b);

// The shape sent to the client; `prerequisites` must be populated. Majors and seasons always come back in
// the same order. `createdBy` stays on the server.
const toDto = (course) => ({
  id: course.id,
  code: course.code,
  name: course.name,
  creditHours: course.creditHours,
  type: course.type,
  faculty: course.faculty,
  majors: course.majors
    .map(({ major, semester }) => ({ major, semester }))
    .sort((a, b) => MAJORS.indexOf(a.major) - MAJORS.indexOf(b.major)),
  seasons: [...course.seasons].sort(inOrderOf(SEASONS)),
  prerequisites: course.prerequisites
    .map((p) => ({ id: p.id, code: p.code, name: p.name }))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true })),
  createdAt: course.createdAt,
  updatedAt: course.updatedAt,
});

// [{ major: 'DMET', semester: 5 }, { major: 'CS', semester: 7 }]: at least one major, each at most once.
function parseMajors(value) {
  if (!Array.isArray(value) || value.length === 0) throw new AppError(400, 'Choose at least one major.');
  const seen = new Set();
  return value.map((entry) => {
    const major = isPlainObject(entry) ? entry.major : undefined;
    if (!MAJORS.includes(major)) throw new AppError(400, 'Major must be CS or DMET.');
    if (seen.has(major)) throw new AppError(400, `${major} is listed more than once.`);
    seen.add(major);
    if (!isWholeNumberBetween(entry.semester, MIN_SEMESTER, MAX_SEMESTER)) {
      throw new AppError(
        400,
        `Recommended semester for ${major} must be a whole number from ${MIN_SEMESTER} to ${MAX_SEMESTER}.`,
      );
    }
    return { major, semester: entry.semester };
  });
}

// ['Winter', 'Spring']: at least one; a season sent twice counts once.
function parseSeasons(value) {
  if (!Array.isArray(value) || value.length === 0) throw new AppError(400, 'Choose at least one offering season.');
  if (value.some((season) => !SEASONS.includes(season))) {
    throw new AppError(400, 'Offering seasons must be Winter, Spring or Summer.');
  }
  return [...new Set(value)];
}

// Course ids; optional. An id sent twice counts once. Whether they exist is checked against the database.
function parsePrerequisiteIds(value) {
  if (isBlank(value)) return [];
  if (!Array.isArray(value)) throw new AppError(400, 'Prerequisites must be a list of courses.');
  if (value.some((id) => typeof id !== 'string' || !OBJECT_ID.test(id))) {
    throw new AppError(400, PREREQUISITES_NOT_FOUND);
  }
  const ids = [...new Set(value.map((id) => id.toLowerCase()))];
  if (ids.length > MAX_PREREQUISITES) {
    throw new AppError(400, `A course can have at most ${MAX_PREREQUISITES} prerequisites.`);
  }
  return ids;
}

// Reads only the known fields of a request body and checks them; anything else (createdBy, _id, faculty, ...)
// is ignored. Throws a 400 naming the first problem. Req 20 (update a course) should reuse this.
function parseCourseInput(body) {
  const input = isPlainObject(body) ? body : {};

  if (isBlank(input.code)) throw new AppError(400, 'Course code is required.');
  const code = normalizeCourseCode(input.code);
  if (!code) throw new AppError(400, 'Course code must be department letters followed by a number, like CSEN 102.');

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw new AppError(400, 'Course name is required.');
  if (name.length > MAX_NAME_LENGTH) {
    throw new AppError(400, `Course name must be at most ${MAX_NAME_LENGTH} characters.`);
  }

  if (isBlank(input.creditHours)) throw new AppError(400, 'Credit hours are required.');
  if (!isWholeNumberBetween(input.creditHours, MIN_CREDIT_HOURS, MAX_CREDIT_HOURS)) {
    throw new AppError(400, `Credit hours must be a whole number from ${MIN_CREDIT_HOURS} to ${MAX_CREDIT_HOURS}.`);
  }

  if (isBlank(input.type)) throw new AppError(400, 'Course type is required.');
  if (!COURSE_TYPES.includes(input.type)) throw new AppError(400, 'Course type must be core, elective or huma.');

  return {
    code,
    name,
    creditHours: input.creditHours,
    type: input.type,
    majors: parseMajors(input.majors),
    seasons: parseSeasons(input.seasons),
    prerequisites: parsePrerequisiteIds(input.prerequisites),
  };
}

// Req 18: an Administrator adds a course to the catalogue. `admin` is the authenticated user (req.user).
async function createCourse(body, admin) {
  const data = parseCourseInput(body);

  // Named as stored, so "chemp 102" is reported as "CHEMp 102 already exists."
  const existing = await Course.findOne({ code: data.code }).collation(CODE_COLLATION).select('code');
  if (existing) throw new AppError(409, `${existing.code} already exists.`);
  if (data.prerequisites.length > 0) {
    const found = await Course.countDocuments({ _id: { $in: data.prerequisites } });
    if (found !== data.prerequisites.length) throw new AppError(400, PREREQUISITES_NOT_FOUND);
  }

  let course;
  try {
    course = await Course.create({ ...data, createdBy: admin._id });
  } catch (err) {
    // Two requests for the same code at the same moment: the unique index stops the second one.
    if (err.code === 11000) throw new AppError(409, `${data.code} already exists.`);
    throw err;
  }
  await course.populate('prerequisites', 'code name');
  return toDto(course);
}

// The whole catalogue, by code (CSEN 102 before CSEN 1001), each with its prerequisites' codes and names.
async function listCourses() {
  const courses = await Course.find().collation(LIST_COLLATION).sort({ code: 1 }).populate('prerequisites', 'code name');
  return courses.map(toDto);
}

module.exports = { parseCourseInput, createCourse, listCourses };
