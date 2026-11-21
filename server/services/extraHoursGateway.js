const AppError = require('../utils/AppError');

// Hosted Stripe TEST Checkout: card details never pass through this application's forms or DB.
async function call(path, body, key) {
  const secret = process.env.STRIPE_TEST_SECRET_KEY || '';
  if (!secret.startsWith('sk_test_')) {
    const error = new AppError(503, 'The sandbox payment gateway is not configured. Wallet payment is available.');
    error.checkoutDefinitelyNotCreated = true;
    throw error;
  }
  let response;
  try {
    response = await fetch(`https://api.stripe.com/v1/checkout/sessions${path}`, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${secret}`, ...(body && { 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': key }) },
      ...(body && { body: body.toString() }),
    });
  } catch { throw new AppError(502, 'The sandbox gateway could not be reached. No hours were activated.'); }
  let data;
  try { data = await response.json(); }
  catch { throw new AppError(502, 'The sandbox gateway returned an unreadable response. No hours were activated.'); }
  if (!response.ok) {
    const error = new AppError(502, 'The sandbox gateway could not complete this operation.');
    // Do not unlock a wallet after a timeout, server error or concurrent idempotency conflict:
    // Stripe might already have created the checkout even though this response did not confirm it.
    error.checkoutDefinitelyNotCreated = response.status >= 400 && response.status < 500 && response.status !== 409;
    throw error;
  }
  if (data.livemode !== false) throw new AppError(502, 'Only sandbox gateway payments are allowed.');
  return data;
}
// Req 93: a retry needs a new idempotency key; reusing the first one would return the closed checkout.
async function create(request, attempt = 0) {
  const origin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
  const params = new URLSearchParams({ mode: 'payment', success_url: `${origin}/?extraHours=${request.id}`,
    cancel_url: `${origin}/?extraHours=${request.id}`, client_reference_id: request.id,
    'metadata[request]': request.id, 'metadata[student]': request.student.id,
    'line_items[0][price_data][currency]': 'egp',
    'line_items[0][price_data][product_data][name]': `Extra-hours request ${request.id}`,
    'line_items[0][price_data][unit_amount]': String(request.totalCost * 100), 'line_items[0][quantity]': '1' });
  return call('', params, attempt ? `extra-hours-${request.id}-retry-${attempt}` : `extra-hours-${request.id}`);
}
const retrieve = (id) => call(`/${encodeURIComponent(id)}?expand[]=payment_intent`);
// Req 93: closes a still-open checkout so a failed attempt cannot also be paid alongside its retry.
const expire = (id) => call(`/${encodeURIComponent(id)}/expire`, new URLSearchParams(), `expire-${id}`);
module.exports = { create, retrieve, expire };
