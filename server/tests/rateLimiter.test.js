const { setTestEnv } = require('./helpers/testDb');

setTestEnv(); // must run before the app/services read process.env
process.env.ENABLE_RATE_LIMIT_IN_TESTS = '1'; // other test files leave the limiter off; this one tests it

const request = require('supertest');
const express = require('express');
const app = require('../app');
const { createRateLimiter } = require('../middleware/rateLimiter');

// A request that is rejected before touching the database (not a GUC email), so no MongoDB is needed here.
const forgot = () => request(app).post('/api/auth/forgot-password').send({ email: 'x@gmail.com' });
const reset = () =>
  request(app).post('/api/auth/reset-password').send({ email: 'x@gmail.com', otp: '123456', newPassword: 'Abcdefg1' });

describe('createRateLimiter (reusable middleware)', () => {
  const buildApp = (options) => {
    const a = express();
    a.get('/ping', createRateLimiter(options), (_req, res) => res.json({ success: true, data: 'ok' }));
    return a;
  };

  it('allows 5 requests, then answers 429 in the standard error envelope', async () => {
    const a = buildApp();
    for (let i = 0; i < 5; i += 1) expect((await request(a).get('/ping')).status).toBe(200);

    const res = await request(a).get('/ping');

    expect(res.status).toBe(429);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/too many attempts.*15 minutes/i);
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('accepts a custom limit and message', async () => {
    const a = buildApp({ limit: 2, message: 'Slow down.' });
    await request(a).get('/ping');
    await request(a).get('/ping');

    const res = await request(a).get('/ping');

    expect(res.status).toBe(429);
    expect(res.body).toEqual({ success: false, error: 'Slow down.' });
  });

  it('counts only failed requests when skipSuccessfulRequests is set', async () => {
    const a = express();
    a.get('/ping', createRateLimiter({ limit: 2, skipSuccessfulRequests: true }), (req, res) =>
      req.query.ok ? res.json({ success: true }) : res.status(400).json({ success: false, error: 'No.' }),
    );
    for (let i = 0; i < 5; i += 1) expect((await request(a).get('/ping?ok=1')).status).toBe(200);
    expect((await request(a).get('/ping')).status).toBe(400);
    expect((await request(a).get('/ping')).status).toBe(400);

    expect((await request(a).get('/ping')).status).toBe(429);
  });

  it('gives every limiter its own counter', async () => {
    const a = express();
    a.get('/a', createRateLimiter({ limit: 1 }), (_req, res) => res.json({ success: true }));
    a.get('/b', createRateLimiter({ limit: 1 }), (_req, res) => res.json({ success: true }));

    expect((await request(a).get('/a')).status).toBe(200);
    expect((await request(a).get('/a')).status).toBe(429);
    expect((await request(a).get('/b')).status).toBe(200);
  });
});

describe('password reset endpoints are rate limited (5 requests / 15 minutes / IP, each)', () => {
  it('forgot-password: the 6th request is blocked with 429', async () => {
    for (let i = 0; i < 5; i += 1) expect((await forgot()).status).toBe(400);

    const res = await forgot();

    expect(res.status).toBe(429);
    expect(res.body.success).toBe(false);
  });

  it('reset-password has its own budget, separate from forgot-password', async () => {
    // forgot-password is already exhausted by the previous test; reset-password must still work.
    expect((await forgot()).status).toBe(429);
    for (let i = 0; i < 5; i += 1) expect((await reset()).status).toBe(400);

    expect((await reset()).status).toBe(429);
  });

});

describe('login is rate limited (10 failed attempts / 15 minutes / IP)', () => {
  it('allows 10 failed attempts, then answers 429', async () => {
    const login = () => request(app).post('/api/auth/login').send({ email: 'x@gmail.com', password: 'p' });
    for (let i = 0; i < 10; i += 1) expect((await login()).status).toBe(400);

    const res = await login();

    expect(res.status).toBe(429);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/too many attempts/i);
  });
});
