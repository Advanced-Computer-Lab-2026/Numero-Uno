// Req 64: the restricted CS/Math/Physics pairs come from the RESTRICTED_PAIRS environment variable.
const course = (code, hours = 3) => ({ _id: code, code, creditHours: hours });
const failed = (c) => ({ course: c, status: 'failed', examSession: 'regular', createdAt: new Date(2025, 0, 1), academicTerm: { termStart: new Date(2025, 0, 1) } });

function loadRules(value) {
  const saved = process.env.RESTRICTED_PAIRS;
  if (value === undefined) delete process.env.RESTRICTED_PAIRS; else process.env.RESTRICTED_PAIRS = value;
  try {
    let rules;
    jest.isolateModules(() => { rules = require('../utils/mandatoryRemovalRules'); });
    return rules;
  } finally {
    if (saved === undefined) delete process.env.RESTRICTED_PAIRS; else process.env.RESTRICTED_PAIRS = saved;
  }
}

describe('Req 64 restricted pairs setting', () => {
  const records = [failed(course('CSEN 301')), failed(course('MATH 301'))];
  const run = (rules) => rules.evaluateGrounds({ courseId: 'CSEN 301', records, candidateCodes: ['MATH 301'] });

  it('has no restricted pairs when the variable is not set, so that case is never offered', () => {
    const rules = loadRules(undefined);
    expect(rules.RESTRICTED_PAIRS).toEqual([]);
    expect(run(rules).applicable.map((a) => a.ground)).not.toContain(rules.GROUNDS.DEFERRAL_PAIRS);
  });

  it('offers the deferral when both courses of a configured pair are mandatory', () => {
    const rules = loadRules('[["CSEN 301","MATH 301"]]');
    expect(rules.RESTRICTED_PAIRS).toEqual([['CSEN 301', 'MATH 301']]);
    expect(run(rules).applicable.map((a) => a.ground)).toContain(rules.GROUNDS.DEFERRAL_PAIRS);
  });

  it('ignores spacing and case in course codes, and either order of the pair', () => {
    const rules = loadRules('[["math301","csen 301"]]');
    expect(run(rules).applicable.map((a) => a.ground)).toContain(rules.GROUNDS.DEFERRAL_PAIRS);
  });

  it('does not offer it when the other course of the pair is not mandatory', () => {
    const rules = loadRules('[["CSEN 301","MATH 301"]]');
    const result = rules.evaluateGrounds({ courseId: 'CSEN 301', records, candidateCodes: [] });
    expect(result.applicable.map((a) => a.ground)).not.toContain(rules.GROUNDS.DEFERRAL_PAIRS);
  });

  it('ignores a malformed setting instead of crashing', () => {
    expect(loadRules('not json').RESTRICTED_PAIRS).toEqual([]);
    expect(loadRules('{"a":1}').RESTRICTED_PAIRS).toEqual([]);
    expect(loadRules('[["ONLY ONE"],["A","B","C"],["CSEN 301","MATH 301"]]').RESTRICTED_PAIRS).toEqual([['CSEN 301', 'MATH 301']]);
  });
});
