const { setTestEnv } = require('./helpers/testDb');
setTestEnv();

const request = require('supertest');
const app = require('../app');
const User = require('../models/User');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const C = ROLES.COORDINATOR;
const A = ROLES.ADMINISTRATOR;
const AD = ROLES.ADVISOR;
const N = ROLES.NORMAL_STUDENT;
const S = ROLES.ADVISING_STUDENT;
const id = '507f1f77bcf86cd799439011';

// Exercise the real JWT/auth/route stack. Forbidden requests must stop before any DB action.
const actions = [
  ['get', '/api/users/account-management', [A]],
  ['patch', `/api/users/${id}/active`, [A]],
  ['get', '/api/users/students', [A, C]],
  ['get', '/api/users/students/filters', [A, C]],
  ['get', `/api/users/students/${id}`, [A, C]],
  ['patch', `/api/users/students/${id}/advisor`, [C]],
  ['get', '/api/advisors', [C]],
  ['get', '/api/advisors/lookup', [C]],
  ['post', '/api/advisors', [C]],
  ['delete', `/api/advisors/${id}`, [C]],
  ['post', '/api/terms', [A]],
  ['patch', `/api/terms/${id}`, [A]],
  ['get', '/api/courses', [A]],
  ['post', '/api/courses', [A]],
  ['post', '/api/courses/import', [A]],
  ['patch', `/api/courses/${id}`, [A]],
  ['delete', `/api/courses/${id}`, [A]],
  ['get', '/api/course-offerings', [A]],
  ['get', `/api/course-offerings/${id}`, [A]],
  ['get', '/api/course-offerings/instructors', [A]],
  ['post', '/api/course-offerings', [A]],
  ['post', '/api/course-offerings/publish', [A]],
  ['patch', `/api/course-offerings/${id}`, [A]],
  ['delete', `/api/course-offerings/${id}`, [A]],
  ['post', `/api/course-offerings/${id}/slots`, [A]],
  ['patch', `/api/course-offerings/${id}/slots/${id}`, [A]],
  ['delete', `/api/course-offerings/${id}/slots/${id}`, [A]],
  ['get', '/api/schedule-templates', [C]],
  ['get', '/api/schedule-templates/available-offerings', [C]],
  ['get', `/api/schedule-templates/${id}`, [C]],
  ['post', '/api/schedule-templates', [C]],
  ['patch', `/api/schedule-templates/${id}`, [C]],
  ['post', `/api/schedule-templates/${id}/publish`, [C]],
  ['get', `/api/schedule-templates/${id}/students`, [C]],
  ['post', `/api/schedule-templates/${id}/students`, [C]],
  ['get', '/api/schedule-templates/weekly', [N, S]],
  ['get', '/api/schedule-templates/registered-courses', [N, S]],
  ['get', '/api/schedule-templates/eligible-swap-groups', [N]],
  ['get', '/api/advising-students', [AD]],
  // Req59 overview is shared by these staff roles; Req50's directory above is Advisor-only.
  ['get', `/api/advising-students/${id}`, [AD, C, A]],
  ['get', '/api/advising-students/transcript/students', [AD, C]],
  ...['academic-history', 'transcript/years', 'transcript', 'transcript/pdf'].map(
    (path) => ['get', `/api/advising-students/${id}/${path}`, [S, AD, C]],
  ),
  ['get', `/api/advising-students/${id}/mandatory-courses`, [AD, C]],
  ['get', '/api/scheduling-preferences/me', [S]],
  ['put', '/api/scheduling-preferences/me', [S]],
  ['get', `/api/scheduling-preferences/students/${id}`, [AD, C]],
  ['get', '/api/wallet', [S]],
];

afterEach(() => jest.restoreAllMocks());

describe.each(actions)('%s %s permissions', (method, path, allowed) => {
  it.each(Object.values(ROLES).filter((role) => !allowed.includes(role)))('rejects %s', async (role) => {
    const user = new User({ _id: id, role, isActive: true, tokenVersion: 0 });
    const lookup = jest.spyOn(User, 'findById').mockResolvedValue(user);
    const result = await request(app)[method](path)
      .set('Authorization', `Bearer ${signToken(user)}`).send({});
    expect(result.status).toBe(403);
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
