const gateway = require('../services/extraHoursGateway');
const original = process.env.STRIPE_TEST_SECRET_KEY;
const request = { id: 'req-1', student: { id: 'student-1' }, totalCost: 2600 };
afterEach(() => { jest.restoreAllMocks(); if (original === undefined) delete process.env.STRIPE_TEST_SECRET_KEY; else process.env.STRIPE_TEST_SECRET_KEY = original; });
it.each(['', 'sk_live_forbidden'])('refuses missing or live gateway credentials', async (key) => {
  process.env.STRIPE_TEST_SECRET_KEY = key;
  const spy = jest.spyOn(global, 'fetch');
  await expect(gateway.create(request)).rejects.toMatchObject({ status: 503 });
  expect(spy).not.toHaveBeenCalled();
});
it('uses hosted test checkout and sends only computed price and request metadata', async () => {
  process.env.STRIPE_TEST_SECRET_KEY = 'sk_test_example';
  const spy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ livemode: false, id: 'cs_test_example' }) });
  await gateway.create({ ...request, card_number: 'DO_NOT_FORWARD_PAN', cvv: 'DO_NOT_FORWARD_CVV', gatewayPassword: 'DO_NOT_FORWARD_PASSWORD' });
  const [url, options] = spy.mock.calls[0];
  expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
  expect(options.headers['Idempotency-Key']).toBe('extra-hours-req-1');
  expect(new URLSearchParams(options.body).get('line_items[0][price_data][unit_amount]')).toBe('260000');
  expect(options.body).not.toMatch(/card_number|cvv|password|DO_NOT_FORWARD/i);
});
it('Req 93 gives each retried checkout its own idempotency key', async () => {
  process.env.STRIPE_TEST_SECRET_KEY = 'sk_test_example';
  const spy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ livemode: false, id: 'cs_test_example' }) });
  await gateway.create(request, 2);
  expect(spy.mock.calls[0][1].headers['Idempotency-Key']).toBe('extra-hours-req-1-retry-2');
});
it('Req 93 expires an open checkout with a POST to the provider', async () => {
  process.env.STRIPE_TEST_SECRET_KEY = 'sk_test_example';
  const spy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ livemode: false, id: 'cs_test_old', status: 'expired' }) });
  await expect(gateway.expire('cs_test_old')).resolves.toMatchObject({ status: 'expired' });
  const [url, options] = spy.mock.calls[0];
  expect(url).toBe('https://api.stripe.com/v1/checkout/sessions/cs_test_old/expire');
  expect(options.method).toBe('POST');
});
it('rejects a live-mode provider response', async () => {
  process.env.STRIPE_TEST_SECRET_KEY = 'sk_test_example';
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ livemode: true }) });
  await expect(gateway.retrieve('cs_test_example')).rejects.toMatchObject({ status: 502 });
});
it.each([400, 401, 409, 500, 503])('classifies HTTP %i without unlocking an uncertain checkout', async (status) => {
  process.env.STRIPE_TEST_SECRET_KEY = 'sk_test_example';
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status, json: async () => ({ error: { message: 'Provider error' } }) });
  try { await gateway.create(request); throw Error('Expected rejection'); }
  catch (error) { expect(error.status).toBe(502); expect(error.checkoutDefinitelyNotCreated).toBe(status >= 400 && status < 500 && status !== 409); }
});
it('handles malformed provider JSON as a gateway failure', async () => {
  process.env.STRIPE_TEST_SECRET_KEY = 'sk_test_example';
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => { throw new Error('Malformed'); } });
  await expect(gateway.create(request)).rejects.toMatchObject({ status: 502 });
});
