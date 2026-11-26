const mongoose = require('mongoose');
const Course = require('../models/Course');
const AppError = require('../utils/AppError');
const { parseCsv, CsvError } = require('../utils/csv');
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
  requires,
} = require('../utils/courseRules');
const { parseCourseInput, scheduleConflicts } = require('./courseService');

const MAX_ROWS = 500;

// The columns a file must have, each with the header spellings accepted for it. Headers are compared
// lower-case with spaces collapsed, so "Credit Hours" and " credit  hours " both match.
const REQUIRED_COLUMNS = {
  code: { label: 'code', names: ['code', 'course code'] },
  name: { label: 'name', names: ['name', 'course name', 'title', 'course title'] },
  creditHours: { label: 'credit hours', names: ['credit hours', 'credit hour', 'credits'] },
  type: { label: 'type', names: ['type', 'course type'] },
  majors: { label: 'major', names: ['major', 'majors', 'faculty/major', 'faculty / major'] },
  semester: { label: 'recommended semester', names: ['recommended semester', 'semester'] },
  seasons: { label: 'offering season', names: ['offering season', 'offering seasons', 'season', 'seasons'] },
  prerequisites: { label: 'prerequisites', names: ['prerequisites', 'prerequisite', 'prereqs'] },
};
// Optional: the system only covers MET, so when present it must be MET (or empty).
const OPTIONAL_COLUMNS = { faculty: { label: 'faculty', names: ['faculty'] } };
const ALL_COLUMNS = { ...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS };

const headerKey = (value) => value.trim().toLowerCase().replace(/\s+/g, ' ');
// Lists inside a cell are separated by ";": "CS;DMET", "Winter;Spring", "CSEN 102;CSEN 202".
const splitList = (value) =>
  value
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean);
const codeKey = (code) => code.toLowerCase(); // codes are unique ignoring case (see the Course model)
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// A spreadsheet saved with another separator puts the whole header in one cell, e.g. "code;name;credit hours;...".
const OTHER_SEPARATORS = Object.freeze({ ';': 'semicolons', '\t': 'tabs' });

// Finds each known column in the header row. Unknown columns are ignored.
function mapColumns(header) {
  const index = {};
  const problems = [];
  const separator = header.length === 1 && Object.keys(OTHER_SEPARATORS).find((mark) => header[0].includes(mark));
  if (separator) {
    problems.push(
      `The columns are separated by ${OTHER_SEPARATORS[separator]}, not commas. Save the file as "CSV UTF-8 ` +
        '(Comma delimited)" and choose it again.',
    );
    return { index, problems };
  }
  header.forEach((name, i) => {
    const field = Object.keys(ALL_COLUMNS).find((f) => ALL_COLUMNS[f].names.includes(headerKey(name)));
    if (!field) return;
    if (field in index) problems.push(`There are two "${ALL_COLUMNS[field].label}" columns.`);
    else index[field] = i;
  });
  Object.entries(REQUIRED_COLUMNS).forEach(([field, { label }]) => {
    if (!(field in index)) problems.push(`Missing column: ${label}.`);
  });
  return { index, problems };
}

// The recommended-semester cell: one number for every listed major ("5"), or one per major ("CS:7;DMET:5").
function readSemesters(text, majorNames) {
  const range = `a whole number from ${MIN_SEMESTER} to ${MAX_SEMESTER}`;
  if (/^\d+$/.test(text)) {
    const semester = Number(text);
    if (!isWholeNumberBetween(semester, MIN_SEMESTER, MAX_SEMESTER)) {
      return { problem: `Recommended semester must be ${range}, not "${text}".` };
    }
    return { majors: majorNames.map((major) => ({ major, semester })) };
  }

  const given = new Map();
  for (const part of splitList(text)) {
    const match = /^([A-Za-z]+)\s*:\s*(\d+)$/.exec(part);
    if (!match) {
      return {
        problem: `Recommended semester must be one number, or one per major like CS:7;DMET:5, not "${text}".`,
      };
    }
    const major = match[1].toUpperCase();
    const semester = Number(match[2]);
    if (!majorNames.includes(major)) {
      return { problem: `The recommended semester gives ${major}, which isn't in the major column.` };
    }
    if (given.has(major)) return { problem: `The recommended semester gives ${major} more than once.` };
    if (!isWholeNumberBetween(semester, MIN_SEMESTER, MAX_SEMESTER)) {
      return { problem: `The recommended semester for ${major} must be ${range}, not "${match[2]}".` };
    }
    given.set(major, semester);
  }
  const missing = majorNames.filter((major) => !given.has(major));
  if (missing.length > 0) return { problem: `The recommended semester is missing for ${missing.join(' and ')}.` };
  return { majors: majorNames.map((major) => ({ major, semester: given.get(major) })) };
}

// One record of the file -> the course it describes, plus every problem found in it (not just the first).
function readRow(cells, index) {
  const cell = (field) => (index[field] === undefined ? '' : (cells[index[field]] ?? '').trim());
  const problems = [];

  const rawCode = cell('code');
  const code = rawCode ? normalizeCourseCode(rawCode) : null;
  if (!rawCode) problems.push('Course code is missing.');
  else if (!code) problems.push(`"${rawCode}" isn't a course code. Use department letters and a number, like CSEN 102.`);

  const name = cell('name');
  if (!name) problems.push('Course name is missing.');
  else if (name.length > MAX_NAME_LENGTH) problems.push(`Course name must be at most ${MAX_NAME_LENGTH} characters.`);

  const hoursText = cell('creditHours');
  const creditHours = /^\d+$/.test(hoursText) ? Number(hoursText) : NaN;
  if (!hoursText) problems.push('Credit hours are missing.');
  else if (!isWholeNumberBetween(creditHours, MIN_CREDIT_HOURS, MAX_CREDIT_HOURS)) {
    problems.push(
      `Credit hours must be a whole number from ${MIN_CREDIT_HOURS} to ${MAX_CREDIT_HOURS}, not "${hoursText}".`,
    );
  }

  const typeText = cell('type');
  const type = typeText.toLowerCase();
  if (!typeText) problems.push('Course type is missing.');
  else if (!COURSE_TYPES.includes(type)) problems.push(`Course type must be core, elective or huma, not "${typeText}".`);

  const faculty = cell('faculty');
  if (faculty && faculty.toUpperCase() !== 'MET') problems.push(`Faculty must be MET, not "${faculty}".`);

  // "MET/CS" is accepted as CS: the faculty is always MET.
  const majorNames = splitList(cell('majors')).map((m) => m.toUpperCase().replace(/^MET\s*\/\s*/, ''));
  let majorsUsable = majorNames.length > 0;
  if (majorNames.length === 0) problems.push('Major is missing. Use CS, DMET or CS;DMET.');
  const unknownMajors = majorNames.filter((m) => !MAJORS.includes(m));
  if (unknownMajors.length > 0) {
    problems.push(`Major must be CS or DMET, not "${unknownMajors.join(';')}".`);
    majorsUsable = false;
  }
  const repeatedMajor = majorNames.find((m, i) => majorNames.indexOf(m) !== i);
  if (repeatedMajor) {
    problems.push(`${repeatedMajor} is listed more than once in the major column.`);
    majorsUsable = false;
  }

  let majors = [];
  const semesterText = cell('semester');
  if (!semesterText) problems.push('Recommended semester is missing.');
  else if (majorsUsable) {
    const result = readSemesters(semesterText, majorNames);
    if (result.problem) problems.push(result.problem);
    else majors = result.majors;
  }

  const seasons = [];
  const seasonNames = splitList(cell('seasons'));
  if (seasonNames.length === 0) problems.push('Offering season is missing. Use Winter, Spring and/or Summer, separated by ;.');
  seasonNames.forEach((text) => {
    const season = SEASONS.find((s) => s.toLowerCase() === text.toLowerCase());
    if (!season) problems.push(`"${text}" isn't an offering season. Use Winter, Spring or Summer.`);
    else if (!seasons.includes(season)) seasons.push(season);
  });

  const prerequisiteCodes = [];
  splitList(cell('prerequisites')).forEach((text) => {
    const prerequisite = normalizeCourseCode(text);
    if (!prerequisite) problems.push(`Prerequisite "${text}" isn't a course code.`);
    else if (!prerequisiteCodes.some((c) => codeKey(c) === codeKey(prerequisite))) prerequisiteCodes.push(prerequisite);
  });
  if (prerequisiteCodes.length > MAX_PREREQUISITES) {
    problems.push(`A course can have at most ${MAX_PREREQUISITES} prerequisites.`);
  }

  const fields = { name, creditHours, type, majors, seasons };
  // A last check with the exact rules of the API (Req 18), in case a cell slipped past the checks above.
  if (problems.length === 0) {
    try {
      parseCourseInput({ code, ...fields, prerequisites: [] });
    } catch (err) {
      problems.push(err.message);
    }
  }
  return { code, fields, prerequisiteCodes, problems };
}

const emptyReport = (errors) => ({ imported: false, rowCount: 0, newCourses: [], updatedCourses: [], errors });

const changedMeanwhile = () => new AppError(409, 'The catalogue changed while importing. Check the file again.');
const CHANGED_MEANWHILE_ERRORS = ['MongooseBulkSaveIncompleteError', 'DocumentNotFoundError'];

// MongoDB refuses a transaction on a server that isn't part of a replica set with this code (IllegalOperation),
// before anything is written.
const NO_TRANSACTIONS = 20;

async function inTransactionIfSupported(work) {
  try {
    await mongoose.connection.transaction(work);
  } catch (err) {
    if (err.code !== NO_TRANSACTIONS) throw err;
    await work(null);
  }
}

// Creates the new courses (with the ids chosen during the check, so links between rows already resolve) and
// updates the matched ones, keeping their stored code spelling and creator, with a single bulkSave.
// `session` is null when the server has no transactions.
async function writeCourses(rows, admin, session) {
  const options = session ? { session } : {};
  const toObjectIds = (ids) => ids.map((id) => new mongoose.Types.ObjectId(id));

  const updates = rows.filter((r) => r.existing);
  const docs = await Course.find({ _id: { $in: updates.map((r) => r.existing._id) } }, null, options);
  const docById = new Map(docs.map((d) => [d.id, d]));
  const changed = updates.map((r) => {
    const doc = docById.get(r.id);
    if (!doc) throw changedMeanwhile(); // deleted by someone else a moment ago
    return doc.set({ ...r.fields, prerequisites: toObjectIds(r.prerequisiteIds) });
  });
  const created = rows
    .filter((r) => r.newId)
    .map(
      (r) =>
        new Course({
          _id: r.newId,
          code: r.code,
          ...r.fields,
          prerequisites: toObjectIds(r.prerequisiteIds),
          createdBy: admin._id,
        }),
    );

  await Course.bulkSave([...created, ...changed], options);
}

// Req 128: an Administrator imports courses from a CSV file. `body` is { csv: "<file text>", dryRun }.
// Every row is checked first; problems are reported per row (with its line number) and, if there are any,
// nothing is written. A row whose code is already in the catalogue (ignoring case) updates that course and
// keeps its stored spelling; other rows create courses; courses not in the file are left alone. Prerequisites
// may name courses in the catalogue or rows anywhere in the file, and the result can't contain a loop.
// With dryRun: true only the check runs, so the admin can see what would happen before importing.
async function importCourses(body, admin) {
  if (!isPlainObject(body) || typeof body.csv !== 'string') {
    throw new AppError(400, 'Send the text of the CSV file as "csv".');
  }
  const dryRun = body.dryRun === true;

  let records;
  try {
    records = parseCsv(body.csv);
  } catch (err) {
    if (err instanceof CsvError) return emptyReport([{ row: null, code: null, message: err.message }]);
    throw err;
  }
  if (records.length === 0) return emptyReport([{ row: null, code: null, message: 'The file is empty.' }]);

  const [header, ...rows] = records;
  const { index, problems: headerProblems } = mapColumns(header.cells);
  const fileErrors = headerProblems.map((message) => ({ row: header.row, code: null, message }));
  if (rows.length === 0) {
    fileErrors.push({ row: null, code: null, message: 'The file has no courses below the header row.' });
  }
  if (rows.length > MAX_ROWS) {
    fileErrors.push({
      row: null,
      code: null,
      message: `A file can have at most ${MAX_ROWS} courses; this one has ${rows.length}.`,
    });
  }
  if (fileErrors.length > 0) return { ...emptyReport(fileErrors), rowCount: rows.length };

  // 1. Each row on its own.
  const parsed = rows.map(({ row, cells }) => ({ row, ...readRow(cells, index) }));

  // 2. Across rows: a code may appear only once in the file.
  const rowByCode = new Map();
  parsed.forEach((r) => {
    if (!r.code) return;
    const earlier = rowByCode.get(codeKey(r.code));
    if (earlier) {
      r.problems.push(`${r.code} is already in row ${earlier}.`);
      r.duplicate = true;
    } else rowByCode.set(codeKey(r.code), r.row);
  });

  // 3. Against the catalogue: which rows update an existing course, and every course's id, so prerequisites can
  //    point at existing courses or at other rows. New courses get their ids now.
  const existing = await Course.find().select('code prerequisites seasons majors').lean();
  const existingByKey = new Map(existing.map((c) => [codeKey(c.code), c]));
  const idByKey = new Map(existing.map((c) => [codeKey(c.code), String(c._id)]));
  const codeById = new Map(existing.map((c) => [String(c._id), c.code]));
  parsed.forEach((r) => {
    if (!r.code || r.duplicate) return;
    r.existing = existingByKey.get(codeKey(r.code));
    if (r.existing) {
      r.id = String(r.existing._id);
    } else {
      r.newId = new mongoose.Types.ObjectId();
      r.id = String(r.newId);
      idByKey.set(codeKey(r.code), r.id);
      codeById.set(r.id, r.code);
    }
  });

  // 4. Prerequisites: each must be in the catalogue or the file, and not the course itself.
  parsed.forEach((r) => {
    r.prerequisiteIds = [];
    r.prerequisiteCodes.forEach((prerequisite) => {
      if (r.code && codeKey(prerequisite) === codeKey(r.code)) {
        r.problems.push("A course can't be its own prerequisite.");
      } else if (!idByKey.has(codeKey(prerequisite))) {
        r.problems.push(`Prerequisite ${prerequisite} isn't in the catalogue or in this file.`);
      } else {
        r.prerequisiteIds.push(idByKey.get(codeKey(prerequisite)));
      }
    });
  });

  // 4b. A row that updates a course may not take it away from an offering or an advising schedule that uses it
  //     (the same rule as editing one course, Req 20).
  const updates = parsed.filter((r) => r.existing && r.problems.length === 0);
  const conflicts = await scheduleConflicts(
    updates.map((r) => ({
      id: r.id,
      code: r.existing.code,
      before: { seasons: r.existing.seasons, majors: r.existing.majors, prerequisites: r.existing.prerequisites.map(String) },
      after: { seasons: r.fields.seasons, majors: r.fields.majors, prerequisites: r.prerequisiteIds },
    })),
  );
  updates.forEach((r) => r.problems.push(...(conflicts.get(r.id) ?? [])));

  // 5. No loops in the catalogue as it would be after the import: the file's rows replace the links of the
  //    courses they describe.
  const links = new Map(existing.map((c) => [String(c._id), c.prerequisites.map(String)]));
  parsed.forEach((r) => {
    if (r.id) links.set(r.id, r.prerequisiteIds);
  });
  parsed.forEach((r) => {
    if (!r.id) return;
    const looping = r.prerequisiteIds.find((id) => requires(links, id, r.id));
    if (looping) {
      const loopingCode = codeById.get(looping);
      const ownCode = codeById.get(r.id);
      r.problems.push(`${loopingCode} can't be a prerequisite of ${ownCode}, because ${loopingCode} already requires ${ownCode}.`);
    }
  });

  const errors = parsed.flatMap((r) => r.problems.map((message) => ({ row: r.row, code: r.code, message })));
  const report = {
    imported: false,
    rowCount: parsed.length,
    newCourses: parsed.filter((r) => r.newId).map((r) => r.code),
    updatedCourses: parsed.filter((r) => r.existing).map((r) => r.existing.code),
    errors,
  };
  if (errors.length > 0 || dryRun) return report;

  // 6. Every row is valid: write them all in one request. On a replica set (MongoDB Atlas) that request runs
  //    in a transaction, so if anything fails part-way nothing is kept. A single local server has no
  //    transactions; there "nothing unless everything" rests on the full check above, and only a change made
  //    by someone else in the meantime can interrupt the write.
  try {
    await inTransactionIfSupported((session) => writeCourses(parsed, admin, session));
  } catch (err) {
    // Between the check and the write, another admin deleted a matched course (it can't be found or updated)
    // or added one of these codes (duplicate key).
    if (CHANGED_MEANWHILE_ERRORS.includes(err.name) || err.code === 11000) throw changedMeanwhile();
    throw err;
  }
  return { ...report, imported: true };
}

module.exports = { importCourses, MAX_ROWS };
