// Req 59: the advising reasons are calculated from the student's record. The student's course records are replaced
// with in-memory data, so this runs without a database.
const StudentCourseRecord = require('../models/StudentCourseRecord');
const { getAdvisingReasons } = require('../services/advisingStudentOverviewService');

const chain = (value) => { const c = { lean: () => c, populate: () => c, select: () => c, then: (a, b) => Promise.resolve(value).then(a, b) }; return c; };
const term = (season, academicYear = '2025/2026') => {
  const startYear = Number(academicYear.split('/')[0]);
  return { season, academicYear, termStart: season === 'Winter' ? new Date(startYear, 8, 1) : new Date(startYear + 1, 1, 1) };
};
const rec = (course, status, t = term('Winter'), examSession = 'regular') => ({ course, status, examSession, academicTerm: t, createdAt: new Date(2025, 0, 1) });

const reasonsFor = async (student, records = []) => {
  const original = StudentCourseRecord.find;
  StudentCourseRecord.find = () => chain(records);
  try { return await getAdvisingReasons({ _id: 's1', major: 'CS', gpa: 2, academicStanding: 'Good Standing', ...student }); }
  finally { StudentCourseRecord.find = original; }
};

describe('Req 59 advising reasons', () => {
  it('has none for a student in good standing with no problems', async () => {
    expect(await reasonsFor({}, [rec('c1', 'completed')])).toEqual([]);
  });

  it('flags probation at GPA 3.70 or above on the GUC scale, not below', async () => {
    expect(await reasonsFor({ gpa: 3.7 })).toContain('Probation');
    expect(await reasonsFor({ gpa: 4.2 })).toContain('Probation');
    expect(await reasonsFor({ gpa: 3.69 })).not.toContain('Probation');
    expect(await reasonsFor({ academicStanding: 'Academic Probation' })).toContain('Probation');
  });

  it('flags more than two failed courses in one season, not two', async () => {
    const two = [rec('c1', 'failed'), rec('c2', 'failed')];
    expect(await reasonsFor({}, two)).not.toContain('More than two failed courses in a season');
    expect(await reasonsFor({}, [...two, rec('c3', 'failed')])).toContain('More than two failed courses in a season');
  });

  it('does not add up failures from different seasons', async () => {
    const spread = [rec('c1', 'failed', term('Winter')), rec('c2', 'failed', term('Spring')), rec('c3', 'failed', term('Winter', '2026/2027'))];
    expect(await reasonsFor({}, spread)).not.toContain('More than two failed courses in a season');
  });

  it('does not count a course that was passed later', async () => {
    const records = [rec('c1', 'failed'), rec('c2', 'failed'), rec('c3', 'failed'), rec('c3', 'completed', term('Spring', '2026/2027'))];
    expect(await reasonsFor({}, records)).not.toContain('More than two failed courses in a season');
  });

  it('flags unattended courses that were not taken up again', async () => {
    expect(await reasonsFor({}, [rec('c1', 'unattended')])).toContain('Unattended courses');
    const retaken = [rec('c1', 'unattended'), rec('c1', 'completed', term('Spring', '2026/2027'))];
    expect(await reasonsFor({}, retaken)).not.toContain('Unattended courses');
  });

  it('flags an undeclared CS or DMET major', async () => {
    expect(await reasonsFor({ major: undefined })).toContain('Undeclared major');
    expect(await reasonsFor({ major: 'Undeclared' })).toContain('Undeclared major');
    expect(await reasonsFor({ major: 'DMET' })).not.toContain('Undeclared major');
  });

  it('flags a transfer from another major or university', async () => {
    expect(await reasonsFor({ advisingReason: 'Transfer from another university' })).toContain('Transfer from another major/university');
    expect(await reasonsFor({ advisingReason: 'Failed course' })).not.toContain('Transfer from another major/university');
  });

  it('can list several reasons together', async () => {
    const reasons = await reasonsFor({ gpa: 3.8, major: undefined }, [rec('c1', 'unattended')]);
    expect(reasons).toEqual(expect.arrayContaining(['Probation', 'Unattended courses', 'Undeclared major']));
  });
});
