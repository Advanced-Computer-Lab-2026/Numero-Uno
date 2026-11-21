// Req 64: which cases are valid for requesting a mandatory course's removal. Pure rules: no database needed.
const { GROUNDS, evaluateGrounds } = require('../utils/mandatoryRemovalRules');

const course = (code, hours = 3) => ({ _id: code, code, creditHours: hours });
const rec = (c, status, examSession = 'regular', year = 2025) => ({
  course: c, status, examSession, createdAt: new Date(year, 0, 1), academicTerm: { termStart: new Date(year, 0, 1) },
});
const grounds = (result) => result.applicable.map((item) => item.ground);

describe('Req 64 valid cases for removing a mandatory course', () => {
  const a = course('CSEN 101');

  it('always offers a first makeup after a failed regular exam', () => {
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records: [rec(a, 'failed')] }))).toEqual([GROUNDS.FIRST_MAKEUP]);
  });

  it('does not offer a first makeup once it was used, or for an unattended course', () => {
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records: [rec(a, 'failed'), rec(a, 'failed', 'first-makeup')] }))).not.toContain(GROUNDS.FIRST_MAKEUP);
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records: [rec(a, 'unattended')] }))).toEqual([]);
  });

  it('offers a second makeup after a failed first makeup when the student has one or two failed courses', () => {
    const b = course('CSEN 102');
    const records = [rec(a, 'failed'), rec(a, 'failed', 'first-makeup'), rec(b, 'failed')];
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records }))).toEqual([GROUNDS.SECOND_MAKEUP]);
  });

  it('refuses a second makeup with three or more failed courses, or after the second makeup was failed', () => {
    const [b, c] = [course('CSEN 102'), course('CSEN 103')];
    const three = [rec(a, 'failed'), rec(a, 'failed', 'first-makeup'), rec(b, 'failed'), rec(c, 'failed')];
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records: three }))).toEqual([]);
    const used = [rec(a, 'failed'), rec(a, 'failed', 'first-makeup'), rec(a, 'failed', 'second-makeup')];
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records: used }))).toEqual([]);
  });

  it('a course the student later passed is not counted as failed', () => {
    const b = course('CSEN 102');
    const records = [rec(a, 'failed'), rec(a, 'failed', 'first-makeup'), rec(b, 'failed', 'regular', 2024), rec(b, 'completed', 'regular', 2025)];
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records }))).toEqual([GROUNDS.SECOND_MAKEUP]);
  });

  it('allows a deferral only above 157 completed hours', () => {
    const done = (hours) => Array.from({ length: hours / 3 }, (_, i) => rec(course(`X ${i}`), 'completed'));
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records: [...done(156), rec(a, 'unattended')] }))).toEqual([]);
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records: [...done(156), rec(course('Y', 3), 'completed'), rec(a, 'unattended')] }))).toEqual([GROUNDS.DEFERRAL_HOURS]);
  });

  it('counts a repeated course\'s hours once', () => {
    const x = course('X 1', 6);
    const result = evaluateGrounds({ courseId: 'CSEN 101', records: [rec(x, 'failed', 'regular', 2023), rec(x, 'completed', 'regular', 2024), rec(a, 'unattended')] });
    expect(result.completedHours).toBe(6);
  });

  it('allows a deferral for a configured restricted pair when both courses are mandatory', () => {
    const pairs = [['CSEN 101', 'MATH 201']];
    const records = [rec(a, 'unattended')];
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records, candidateCodes: ['MATH 201'], restrictedPairs: pairs }))).toEqual([GROUNDS.DEFERRAL_PAIRS]);
    expect(grounds(evaluateGrounds({ courseId: 'CSEN 101', records, candidateCodes: ['PHYS 101'], restrictedPairs: pairs }))).toEqual([]);
  });
});
