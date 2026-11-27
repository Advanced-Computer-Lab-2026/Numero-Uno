const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const GraduationPlan = require('../models/GraduationPlan');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const AdvisingDraft = require('../models/AdvisingDraft');
const AppError = require('../utils/AppError');
const { SEASONS, termLabel } = require('../utils/termRules');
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
  requires,
  CODE_COLLATION,
  LIST_COLLATION,
} = require('../utils/courseRules');

const PREREQUISITES_NOT_FOUND = 'One or more prerequisites are not in the catalogue.';
const NOT_FOUND = 'Course not found.';
const OBJECT_ID = /^[a-f\d]{24}$/i;

// Every field a client may set.
const COURSE_FIELDS = ['code', 'name', 'creditHours', 'type', 'majors', 'seasons', 'prerequisites'];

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
    .filter(Boolean) // a link to a course deleted at the same moment no longer resolves (Req 21)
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
// is ignored. Throws a 400 naming the first problem. Used by both create (Req 18) and update (Req 20).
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

// No other course may already use this code, however it is capitalised. The existing course is named as
// stored, so "chemp 102" is reported as "CHEMp 102 already exists." `excludeId` is the course being updated.
async function assertCodeAvailable(code, excludeId) {
  const filter = excludeId ? { code, _id: { $ne: excludeId } } : { code };
  const existing = await Course.findOne(filter).collation(CODE_COLLATION).select('code');
  if (existing) throw new AppError(409, `${existing.code} already exists.`);
}

async function assertPrerequisitesExist(ids) {
  if (ids.length === 0) return;
  const found = await Course.countDocuments({ _id: { $in: ids } });
  if (found !== ids.length) throw new AppError(400, PREREQUISITES_NOT_FOUND);
}

// Req 20: a course can't list a prerequisite that already requires it (CSEN 202 -> CSEN 301 -> CSEN 202), or
// no student could ever take either. The catalogue is small (about 80 courses), so all links are loaded.
async function assertNoPrerequisiteCycle(courseId, data) {
  if (data.prerequisites.length === 0) return;
  const all = await Course.find().select('code prerequisites').lean();
  const links = new Map(all.map((c) => [String(c._id), c.prerequisites.map(String)]));
  const looping = data.prerequisites.find((id) => requires(links, id, courseId));
  if (looping) {
    const loopingCode = all.find((c) => String(c._id) === looping).code;
    throw new AppError(
      400,
      `${loopingCode} can't be a prerequisite of ${data.code}, because ${loopingCode} already requires ${data.code}.`,
    );
  }
}

// Advising schedules that can still change or be processed (Req 75-81). A processed schedule is history.
const UNPROCESSED = ['Draft', 'Ready for Student Review'];

// Whether `student` may take a course with these majors and prerequisites, by the rule the advising draft uses
// (Req 70): one of its majors is the student's at or before their current semester, and every prerequisite is done.
const availableTo = (student, { majors, prerequisites }, completed) =>
  majors.some((entry) => entry.major === student.major && entry.semester <= student.currentSemester) &&
  prerequisites.every((id) => completed.has(String(id)));

// "Ahmed Hassan", "Ahmed Hassan and Mariam Khaled", "Ahmed Hassan, Mariam Khaled, Youssef Nabil and 2 more"
const namesInWords = (names) =>
  names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : listInWords(names);

// Req 20 & 128: an update may not take a course away from where it is already used in a term that hasn't ended:
//   - an offering season can't be removed while the course is offered in a term of that season (Req 22 only offers a
//     course in its own seasons, and an advising schedule would then see the course as not offered);
//   - its majors, semesters and prerequisites can't change so that a student whose unprocessed advising schedule has
//     the course is no longer eligible for it (the schedule could then never be marked ready or processed).
// `changes` is [{ id, code, before, after }], before/after holding { seasons, majors, prerequisites }. Returns a Map of
// course id to the sentences that explain each problem; empty when nothing breaks.
async function scheduleConflicts(changes, now = new Date()) {
  const problems = new Map();
  if (changes.length === 0) return problems;
  const ids = changes.map((change) => change.id);
  const notEnded = (term) => term && term.termEnd >= now;
  const [offerings, drafts] = await Promise.all([
    CourseOffering.find({ course: { $in: ids } })
      .select('course academicTerm')
      .populate('academicTerm', 'season academicYear termStart termEnd'),
    AdvisingDraft.find({ 'courses.course': { $in: ids }, status: { $in: UNPROCESSED } })
      .select('student academicTerm courses.course')
      .populate('student', 'fullName major currentSemester')
      .populate('academicTerm', 'termEnd'),
  ]);
  const activeDrafts = drafts.filter((draft) => draft.student && notEnded(draft.academicTerm));
  const studentIds = [...new Set(activeDrafts.map((draft) => String(draft.student._id)))];
  const records = studentIds.length
    ? await StudentCourseRecord.find({ student: { $in: studentIds }, status: 'completed' }).select('student course').lean()
    : [];
  const completedOf = new Map(studentIds.map((id) => [id, new Set()]));
  for (const record of records) completedOf.get(String(record.student))?.add(String(record.course));

  for (const { id, code, before, after } of changes) {
    const sentences = [];
    const removed = before.seasons.filter((season) => !after.seasons.includes(season));
    const terms = offerings
      .filter((offering) => String(offering.course) === id && notEnded(offering.academicTerm))
      .map((offering) => offering.academicTerm)
      .filter((term) => removed.includes(term.season))
      .sort((a, b) => a.termStart - b.termStart);
    if (terms.length > 0) {
      const seasons = [...new Set(terms.map((term) => term.season))];
      sentences.push(
        `${code} is offered in ${listInWords(terms.map(termLabel))}, so ${listInWords(seasons)} can't be removed from its ` +
          `offering seasons. Delete ${terms.length === 1 ? 'that offering' : 'those offerings'} first.`,
      );
    }
    const seen = new Set();
    const students = activeDrafts
      .filter((draft) => draft.courses.some((entry) => String(entry.course) === id))
      .map((draft) => draft.student)
      .filter((student) => {
        const key = String(student._id);
        if (seen.has(key)) return false;
        seen.add(key);
        const completed = completedOf.get(key);
        return availableTo(student, before, completed) && !availableTo(student, after, completed);
      });
    if (students.length > 0) {
      const one = students.length === 1;
      sentences.push(
        `${code} is in the advising ${one ? 'schedule' : 'schedules'} of ${namesInWords(students.map((s) => s.fullName))}, ` +
          `who would no longer be eligible for it. Keep its majors, semesters and prerequisites, or remove it from ` +
          `${one ? 'that schedule' : 'those schedules'} first.`,
      );
    }
    if (sentences.length > 0) problems.set(id, sentences);
  }
  return problems;
}

// A stored course in the shape parseCourseInput reads, so an update can merge its changes into it.
const toInput = (course) => ({
  code: course.code,
  name: course.name,
  creditHours: course.creditHours,
  type: course.type,
  majors: course.majors.map(({ major, semester }) => ({ major, semester })),
  seasons: [...course.seasons],
  prerequisites: course.prerequisites.map(String),
});

// Req 18: an Administrator adds a course to the catalogue. `admin` is the authenticated user (req.user).
async function createCourse(body, admin) {
  const data = parseCourseInput(body);

  await assertCodeAvailable(data.code);
  await assertPrerequisitesExist(data.prerequisites);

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

// Req 20: an Administrator updates a course. Any field may change; fields left out of the body keep their
// current values, and the merged course must pass the same checks as a new one, plus: it can't be its own
// prerequisite and its prerequisites can't form a cycle. Other courses link to it by id, so they follow a
// changed code automatically.
async function updateCourse(id, body) {
  if (!OBJECT_ID.test(String(id))) throw new AppError(404, NOT_FOUND);

  const changes = isPlainObject(body)
    ? Object.fromEntries(COURSE_FIELDS.filter((field) => field in body).map((field) => [field, body[field]]))
    : {};
  if (Object.keys(changes).length === 0) throw new AppError(400, 'Nothing to update.');

  const course = await Course.findById(id);
  if (!course) throw new AppError(404, NOT_FOUND);

  const data = parseCourseInput({ ...toInput(course), ...changes });
  if (data.prerequisites.includes(course.id)) throw new AppError(400, "A course can't be its own prerequisite.");
  await assertPrerequisitesExist(data.prerequisites);
  await assertNoPrerequisiteCycle(course.id, data);
  await assertCodeAvailable(data.code, course._id);
  const conflicts = await scheduleConflicts([{ id: course.id, code: data.code, before: toInput(course), after: data }]);
  if (conflicts.size > 0) throw new AppError(409, conflicts.get(course.id).join(' '));

  course.set(data);
  try {
    await course.save();
  } catch (err) {
    // Another update claimed this code at the same moment.
    if (err.code === 11000) throw new AppError(409, `${data.code} already exists.`);
    throw err;
  }
  await course.populate('prerequisites', 'code name');
  return toDto(course);
}

// "CSEN 202", "CSEN 202 and CSEN 301", "CSEN 202, CSEN 301 and DMET 502"
const listInWords = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

// Req 21: the student data that refers to a course by id, with what each kind is called in messages. A course any
// of it uses stays in the catalogue: transcripts and completed hours would lose it, and a failed one would stay
// mandatory (Req 61) with no course left to take.
const STUDENT_DATA = [
  { model: StudentCourseRecord, path: 'course', name: 'student course records' },
  { model: GraduationPlan, path: 'terms.courses', name: 'graduation plans' },
  { model: ExtraHoursRequest, path: 'courses.course', name: 'extra-hours requests' },
  { model: MandatoryCourseRemovalRequest, path: 'course', name: 'mandatory-course removal requests' },
  { model: ExitExamRequest, path: 'course', name: 'exit-exam requests' },
  { model: SlotChangeRequest, path: 'course', name: 'slot-change requests' },
];

// Req 21: an Administrator deletes a course. It stays while other courses list it as a prerequisite (the
// admin removes it from them first, Req 20), while it is offered in a term (the admin deletes those
// offerings first, Req 26, which also protects their assigned students), or while student data uses it. Nothing
// changes silently, and nothing is left pointing at a course that no longer exists. Returns what was deleted.
async function deleteCourse(id) {
  if (!OBJECT_ID.test(String(id))) throw new AppError(404, NOT_FOUND);

  const course = await Course.findById(id).select('code');
  if (!course) throw new AppError(404, NOT_FOUND);

  const dependents = await Course.find({ prerequisites: course._id })
    .collation(LIST_COLLATION)
    .sort({ code: 1 })
    .select('code');
  if (dependents.length > 0) {
    throw new AppError(
      409,
      `${course.code} is a prerequisite of ${listInWords(dependents.map((d) => d.code))}. Remove it from ${
        dependents.length === 1 ? 'that course' : 'those courses'
      } first.`,
    );
  }

  const offerings = await CourseOffering.find({ course: course._id })
    .select('academicTerm')
    .populate('academicTerm', 'season academicYear termStart');
  if (offerings.length > 0) {
    const terms = offerings
      .map((o) => o.academicTerm)
      .filter(Boolean)
      .sort((a, b) => a.termStart - b.termStart)
      .map(termLabel);
    throw new AppError(
      409,
      `${course.code} is offered in ${listInWords(terms)}. Delete ${
        offerings.length === 1 ? 'that offering' : 'those offerings'
      } first.`,
    );
  }

  const used = await Promise.all(STUDENT_DATA.map(({ model, path }) => model.exists({ [path]: course._id })));
  const uses = STUDENT_DATA.filter((_, index) => used[index]).map(({ name }) => name);
  if (uses.length > 0) {
    throw new AppError(409, `${course.code} can't be deleted because it is used in ${listInWords(uses)}.`);
  }

  const { deletedCount } = await Course.deleteOne({ _id: course._id });
  if (deletedCount === 0) throw new AppError(404, NOT_FOUND); // deleted by another request a moment ago
  return { id: course.id, code: course.code };
}

// The whole catalogue, by code (CSEN 102 before CSEN 1001), each with its prerequisites' codes and names.
async function listCourses() {
  const courses = await Course.find().collation(LIST_COLLATION).sort({ code: 1 }).populate('prerequisites', 'code name');
  return courses.map(toDto);
}

module.exports = { parseCourseInput, createCourse, updateCourse, deleteCourse, listCourses, scheduleConflicts };
