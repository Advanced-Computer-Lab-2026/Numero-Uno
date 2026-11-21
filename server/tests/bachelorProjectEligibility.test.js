// Req 59/60: Bachelor Project eligibility. The course catalogue and the student's records are replaced with
// in-memory data, so this runs without a database.
const Course = require('../models/Course');
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { getBachelorProjectEligibility } = require('../services/advisingStudentOverviewService');

const course = (code, name, semester) => ({ _id: code, code, name, majors: [{ major: 'CS', semester }] });
const catalogue = [
  course('AS 102', 'English for Academic Purposes', 1),
  course('CSEN 101', 'Intro to CS', 1),
  course('CSEN 201', 'Data Structures', 3),
  course('RPW 401', 'Research Paper Writing', 4),
  course('CSEN 301', 'Algorithms', 5),
  course('CSEN 701', 'Advanced Topics', 7),
  course('ENGL 801', 'Advanced English Writing', 8), // an English course the curriculum places after semester 6
];

const chain = (value) => { const c = { lean: () => c, populate: () => c, select: () => c, then: (a, b) => Promise.resolve(value).then(a, b) }; return c; };
const check = async (states) => {
  const [find, recordFind] = [Course.find, StudentCourseRecord.find];
  Course.find = () => chain(catalogue);
  StudentCourseRecord.find = () => chain(Object.entries(states).map(([code, status]) => ({
    course: code, status, createdAt: new Date(2025, 0, 1), academicTerm: { termStart: new Date(2025, 0, 1) },
  })));
  try { return await getBachelorProjectEligibility({ _id: 's1', major: 'CS' }); }
  finally { Course.find = find; StudentCourseRecord.find = recordFind; }
};
const done = { 'AS 102': 'completed', 'CSEN 101': 'completed', 'CSEN 201': 'completed', 'RPW 401': 'completed', 'CSEN 301': 'completed', 'ENGL 801': 'completed' };

describe('Req 60 Bachelor Project eligibility', () => {
  it('is eligible when semesters 1-6 and every English course are complete', async () => {
    expect((await check(done)).eligible).toBe(true);
  });

  it('stays eligible with one or two failed courses from semesters 1-6', async () => {
    expect((await check({ ...done, 'CSEN 101': 'failed' })).eligible).toBe(true);
    expect((await check({ ...done, 'CSEN 101': 'failed', 'CSEN 201': 'failed' })).eligible).toBe(true);
  });

  it('is not eligible with three failed courses', async () => {
    expect((await check({ ...done, 'CSEN 101': 'failed', 'CSEN 201': 'failed', 'CSEN 301': 'failed' })).eligible).toBe(false);
  });

  it('is not eligible when a semester 1-6 course was never completed', async () => {
    const { 'CSEN 301': _omitted, ...missing } = done;
    expect((await check(missing)).eligible).toBe(false);
  });

  it('is not eligible when RPW or any English course is failed or incomplete, even with only one failure', async () => {
    expect((await check({ ...done, 'RPW 401': 'failed' })).eligible).toBe(false);
    expect((await check({ ...done, 'AS 102': 'unattended' })).eligible).toBe(false);
  });

  it('also requires an English course the curriculum places after semester 6', async () => {
    const { 'ENGL 801': _omitted, ...without } = done;
    const result = await check(without);
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe('All English courses, including RPW, must be completed.');
  });

  it('does not require non-English courses after semester 6', async () => {
    expect((await check(done)).eligible).toBe(true); // CSEN 701 (semester 7) has no record
  });
});
