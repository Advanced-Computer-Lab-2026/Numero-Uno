const { setTestEnv, connect, clear, disconnect } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const User = require('../models/User');
const Notification = require('../models/Notification');
const notificationService = require('../services/notificationService');
const { ROLES } = require('../constants/roles');
const { signToken } = require('../services/tokenService');

const PASSWORD = 'Correct-Horse-1';

// Goes through the model, so the password is hashed and the email/role rule is enforced.
const createUser = (overrides = {}) =>
  User.create({
    fullName: 'Test Student',
    email: 'stu1@student.guc.edu.eg',
    password: PASSWORD,
    role: ROLES.ADVISING_STUDENT,
    studentId: '58-1001',
    major: 'CS',
    currentSemester: 5,
    academicStanding: 'Good Standing',
    scheduleStatus: 'Pending',
    ...overrides,
  });

const createUserA = (overrides = {}) => createUser(overrides);

const createUserB = (overrides = {}) =>
  createUser({
    fullName: 'Other Student',
    email: 'other@student.guc.edu.eg',
    studentId: '58-2002',
    ...overrides,
  });

// Fixed, distinct createdAt values so ordering assertions don't depend on insert timing.
const minutesAgo = (m) => new Date(Date.now() - m * 60 * 1000);

const createNotification = (recipient, overrides = {}) =>
  Notification.create({
    recipient: recipient._id,
    type: 'general',
    message: 'A notification',
    read: false,
    createdAt: minutesAgo(1),
    ...overrides,
  });

const withAuth = (req, token) => (token ? req.set('Authorization', `Bearer ${token}`) : req);

const listNotifications = (token, path = '/api/notifications') =>
  withAuth(request(app).get(path), token);

const markRead = (token, id) => withAuth(request(app).patch(`/api/notifications/${id}/read`), token);

const markAllRead = (token) => withAuth(request(app).patch('/api/notifications/read-all'), token);

beforeAll(connect);
beforeEach(clear);
afterAll(async () => {
  await clear();
  await disconnect();
});

describe('GET /api/notifications', () => {
  describe('returns only the caller\'s own notifications', () => {
    let me;
    let other;

    beforeEach(async () => {
      me = await createUserA();
      other = await createUserB();

      await createNotification(me, { message: 'Mine - oldest', createdAt: minutesAgo(30) });
      await createNotification(me, { message: 'Mine - newest', createdAt: minutesAgo(5) });
      await createNotification(me, { message: 'Mine - middle (read)', createdAt: minutesAgo(15), read: true });
      await createNotification(other, { message: 'SECRET for the other user', createdAt: minutesAgo(2) });
      await createNotification(other, { message: 'SECRET 2 for the other user', createdAt: minutesAgo(1) });
    });

    const expectOwn = (res) => {
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.notifications.map((n) => n.message)).toEqual([
        'Mine - newest',
        'Mine - middle (read)',
        'Mine - oldest',
      ]);
      expect(res.body.data.unreadCount).toBe(2);
      expect(JSON.stringify(res.body)).not.toContain('SECRET');
    };

    it('lists the caller\'s notifications newest first with a correct unreadCount', async () => {
      const res = await listNotifications(signToken(me));

      expectOwn(res);
      expect(res.body.data.notifications.map((n) => n.read)).toEqual([false, true, false]);
    });

    it('lists only the other user\'s notifications for the other user (no cross-over)', async () => {
      const res = await listNotifications(signToken(other));

      expect(res.status).toBe(200);
      expect(res.body.data.notifications.map((n) => n.message)).toEqual([
        'SECRET 2 for the other user',
        'SECRET for the other user',
      ]);
      expect(res.body.data.unreadCount).toBe(2);
      expect(JSON.stringify(res.body)).not.toContain('Mine -');
    });

    it('returns exactly id, type, message, link, read, createdAt per item and no recipient', async () => {
      const res = await listNotifications(signToken(me));

      res.body.data.notifications.forEach((n) => {
        expect(Object.keys(n).sort()).toEqual(['createdAt', 'id', 'link', 'message', 'read', 'type']);
        expect(n.link).toBeNull(); // Req 117: a notification about no page in particular
      });
      const raw = JSON.stringify(res.body);
      expect(raw).not.toContain('recipient');
      expect(raw).not.toContain('"_id"');
      expect(raw).not.toContain('"__v"');
      expect(raw).not.toContain(other.id);
      expect(raw).not.toContain(me.id);
    });

    it('ignores ?userId=<other user id>', async () => {
      expectOwn(await listNotifications(signToken(me), `/api/notifications?userId=${other.id}`));
    });

    it('ignores ?recipient=<other user id>', async () => {
      expectOwn(await listNotifications(signToken(me), `/api/notifications?recipient=${other.id}`));
    });

    it('ignores an id supplied in a request body', async () => {
      const res = await listNotifications(signToken(me)).send({
        id: other.id,
        userId: other.id,
        recipient: other.id,
      });
      expectOwn(res);
    });

    it('ignores an id supplied in custom headers', async () => {
      const res = await listNotifications(signToken(me))
        .set('X-User-Id', other.id)
        .set('X-Id', other.id);
      expectOwn(res);
    });
  });

  it('returns an empty list and unreadCount 0 for a user with no notifications', async () => {
    const me = await createUserA();
    const other = await createUserB();
    await createNotification(other, { message: 'Not for me' });

    const res = await listNotifications(signToken(me));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ notifications: [], unreadCount: 0 });
  });

  it('works for non-student roles too', async () => {
    const advisor = await createUser({
      fullName: 'Dr. Ada Advisor',
      email: 'ada@guc.edu.eg',
      role: ROLES.ADVISOR,
      studentId: undefined,
      major: undefined,
      currentSemester: undefined,
      academicStanding: undefined,
      scheduleStatus: undefined,
    });
    await createNotification(advisor, { message: 'Advisor message' });

    const res = await listNotifications(signToken(advisor));

    expect(res.status).toBe(200);
    expect(res.body.data.notifications).toHaveLength(1);
    expect(res.body.data.notifications[0].message).toBe('Advisor message');
  });
});

describe('PATCH /api/notifications/:id/read', () => {
  let me;
  let other;

  beforeEach(async () => {
    me = await createUserA();
    other = await createUserB();
  });

  it('marks the caller\'s notification as read and the change persists in the DB', async () => {
    const n = await createNotification(me, { message: 'Please read me' });

    const res = await markRead(signToken(me), n.id);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.notification).toMatchObject({
      id: n.id,
      type: 'general',
      message: 'Please read me',
      read: true,
    });
    expect(JSON.stringify(res.body)).not.toContain('recipient');

    const stored = await Notification.findById(n._id);
    expect(stored.read).toBe(true);
    expect(stored.recipient.toString()).toBe(me.id);

    // ...and the list endpoint agrees.
    const list = await listNotifications(signToken(me));
    expect(list.body.data.notifications[0].read).toBe(true);
    expect(list.body.data.unreadCount).toBe(0);
  });

  it('only touches the targeted notification, not the caller\'s others', async () => {
    const target = await createNotification(me, { message: 'Target' });
    const sibling = await createNotification(me, { message: 'Sibling' });

    await markRead(signToken(me), target.id);

    expect((await Notification.findById(target._id)).read).toBe(true);
    expect((await Notification.findById(sibling._id)).read).toBe(false);
  });

  it('returns 404 when another user tries to mark it, and the doc stays unread in the DB', async () => {
    const n = await createNotification(me, { message: 'Private to A' });

    const res = await markRead(signToken(other), n.id);

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('Private to A');

    const stored = await Notification.findById(n._id);
    expect(stored.read).toBe(false);
  });

  it('gives the same 404 for another user\'s notification as for a nonexistent one', async () => {
    const n = await createNotification(me);
    const missingId = new mongoose.Types.ObjectId().toString();

    const foreign = await markRead(signToken(other), n.id);
    const missing = await markRead(signToken(other), missingId);

    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(foreign.body).toEqual(missing.body);
  });

  it('returns 404 for a well-formed id that does not exist', async () => {
    const res = await markRead(signToken(me), new mongoose.Types.ObjectId().toString());

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it.each(['not-an-object-id', '123', 'zzzzzzzzzzzzzzzzzzzzzzzz'])(
    'returns 404 (not 500) for the malformed id "%s"',
    async (badId) => {
      const res = await markRead(signToken(me), badId);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    },
  );

  it('is idempotent: marking an already-read notification returns 200 and stays read', async () => {
    const n = await createNotification(me, { read: true, message: 'Already read' });

    const first = await markRead(signToken(me), n.id);
    const second = await markRead(signToken(me), n.id);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.data.notification).toMatchObject({ id: n.id, read: true });
    expect((await Notification.findById(n._id)).read).toBe(true);
  });

  it('ignores a recipient/userId supplied in the body or query (cannot act as another user)', async () => {
    const n = await createNotification(me);

    const res = await markRead(signToken(other), n.id)
      .query({ userId: me.id, recipient: me.id })
      .send({ userId: me.id, recipient: me.id })
      .set('X-User-Id', me.id);

    expect(res.status).toBe(404);
    expect((await Notification.findById(n._id)).read).toBe(false);
  });

  it('does not allow changing other fields through the body', async () => {
    const n = await createNotification(me, { message: 'Original' });

    const res = await markRead(signToken(me), n.id).send({
      message: 'Tampered',
      recipient: other.id,
      type: 'hacked',
    });

    expect(res.status).toBe(200);
    const stored = await Notification.findById(n._id);
    expect(stored.message).toBe('Original');
    expect(stored.type).toBe('general');
    expect(stored.recipient.toString()).toBe(me.id);
  });
});

describe('PATCH /api/notifications/read-all', () => {
  let me;
  let other;

  beforeEach(async () => {
    me = await createUserA();
    other = await createUserB();
  });

  it('marks all of the caller\'s unread notifications as read and returns the updated count', async () => {
    await createNotification(me, { message: 'u1' });
    await createNotification(me, { message: 'u2' });
    await createNotification(me, { message: 'u3' });
    await createNotification(me, { message: 'already read', read: true });

    const res = await markAllRead(signToken(me));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({ updated: 3 });

    const stored = await Notification.find({ recipient: me._id });
    expect(stored).toHaveLength(4);
    expect(stored.every((n) => n.read === true)).toBe(true);

    const list = await listNotifications(signToken(me));
    expect(list.body.data.unreadCount).toBe(0);
  });

  it('leaves another user\'s notifications untouched in the DB', async () => {
    await createNotification(me, { message: 'mine' });
    const theirs1 = await createNotification(other, { message: 'theirs 1' });
    const theirs2 = await createNotification(other, { message: 'theirs 2' });

    const res = await markAllRead(signToken(me));

    expect(res.body.data.updated).toBe(1);
    expect((await Notification.findById(theirs1._id)).read).toBe(false);
    expect((await Notification.findById(theirs2._id)).read).toBe(false);

    const otherList = await listNotifications(signToken(other));
    expect(otherList.body.data.unreadCount).toBe(2);
  });

  it('returns updated: 0 on a second call', async () => {
    await createNotification(me);
    await createNotification(me);

    const first = await markAllRead(signToken(me));
    const second = await markAllRead(signToken(me));

    expect(first.body.data.updated).toBe(2);
    expect(second.status).toBe(200);
    expect(second.body.data).toEqual({ updated: 0 });
  });

  it('returns updated: 0 for a user with no notifications', async () => {
    const res = await markAllRead(signToken(me));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ updated: 0 });
  });

  it('is not shadowed by the /:id/read route (read-all is not treated as an id)', async () => {
    await createNotification(me);

    const res = await markAllRead(signToken(me));

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('updated');
    expect(res.body.data).not.toHaveProperty('notification');
  });

  it('ignores a user id supplied in the query, body or headers', async () => {
    await createNotification(me);
    const theirs = await createNotification(other);

    const res = await markAllRead(signToken(me))
      .query({ userId: other.id, recipient: other.id })
      .send({ userId: other.id, recipient: other.id })
      .set('X-User-Id', other.id);

    expect(res.status).toBe(200);
    expect(res.body.data.updated).toBe(1);
    expect((await Notification.findById(theirs._id)).read).toBe(false);
  });
});

describe('authentication', () => {
  let me;
  let notification;

  beforeEach(async () => {
    me = await createUserA();
    notification = await createNotification(me, { message: 'Should never leak' });
  });

  const routes = [
    ['GET /api/notifications', (token) => listNotifications(token)],
    ['PATCH /api/notifications/:id/read', (token, id) => markRead(token, id)],
    ['PATCH /api/notifications/read-all', (token) => markAllRead(token)],
  ];

  describe.each(routes)('%s', (_name, call) => {
    it('returns 401 with no Authorization header and no data', async () => {
      const res = await call(undefined, notification.id);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.data).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('Should never leak');
    });

    it('returns 401 for a garbage token and no data', async () => {
      const res = await call('this.is.not-a-jwt', notification.id);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.data).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('Should never leak');
    });
  });

  it('does not modify anything when an unauthenticated request tries to mark read / read-all', async () => {
    await markRead(undefined, notification.id);
    await markAllRead(undefined);
    await markAllRead('this.is.not-a-jwt');

    expect((await Notification.findById(notification._id)).read).toBe(false);
  });

  it('returns 401 on all three routes for a valid token whose account has been deactivated', async () => {
    const token = signToken(me);
    expect((await listNotifications(token)).status).toBe(200);

    await User.updateOne({ _id: me._id }, { isActive: false });

    const responses = await Promise.all([
      listNotifications(token),
      markRead(token, notification.id),
      markAllRead(token),
    ]);

    responses.forEach((res) => {
      expect(res.status).toBe(401);
      expect(res.body.data).toBeUndefined();
    });
    expect((await Notification.findById(notification._id)).read).toBe(false);
  });
});

describe('notificationService.createNotification', () => {
  it('defaults the type to "general" when none is given', async () => {
    const me = await createUserA();

    const created = await notificationService.createNotification({
      recipient: me._id,
      message: 'Hello',
    });

    expect(created.type).toBe('general');
    expect(created.read).toBe(false);
    const stored = await Notification.findById(created._id);
    expect(stored.type).toBe('general');
    expect(stored.recipient.toString()).toBe(me.id);
  });

  it('accepts an arbitrary type string (not an enum) and shows up in the recipient\'s list', async () => {
    const me = await createUserA();

    await notificationService.createNotification({
      recipient: me._id,
      message: 'Your swap request was approved',
      type: 'approval_decision',
    });

    const res = await listNotifications(signToken(me));

    expect(res.status).toBe(200);
    expect(res.body.data.notifications).toHaveLength(1);
    expect(res.body.data.notifications[0]).toMatchObject({
      type: 'approval_decision',
      message: 'Your swap request was approved',
      read: false,
    });
    expect(res.body.data.unreadCount).toBe(1);
  });

  it('rejects a notification without a message', async () => {
    const me = await createUserA();

    await expect(
      notificationService.createNotification({ recipient: me._id, type: 'general' }),
    ).rejects.toThrow(/message/i);
  });
});
