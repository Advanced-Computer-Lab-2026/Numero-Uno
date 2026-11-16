jest.mock('nodemailer', () => ({
  createTransport: jest.fn(), createTestAccount: jest.fn(), getTestMessageUrl: jest.fn(),
}));

const keys = ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'MAIL_FROM', 'NODE_ENV'];
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
let send;
let service;

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  // Re-import the mock after resetting the module cache.
  const mailer = require('nodemailer');
  send = jest.fn().mockResolvedValue({ accepted: ['advisor@guc.edu.eg'], rejected: [] });
  mailer.createTransport.mockReturnValue({ sendMail: send });
  mailer.getTestMessageUrl.mockReturnValue(false);
  process.env.GMAIL_USER = 'sender@gmail.com';
  process.env.GMAIL_APP_PASSWORD = 'abcdefghijklmnop';
  process.env.MAIL_FROM = '"Example" <your.address@gmail.com>';
  process.env.NODE_ENV = 'test';
  service = require('../services/mailService');
});

afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

const message = (added = true) => ({ to: 'advisor@guc.edu.eg', fullName: '<Dr & Advisor>', added });

it.each([true, false])('addresses the affected advisor and escapes the email HTML (added=%s)', async (added) => {
  const result = await service.sendAdvisorMembershipEmail(message(added));
  const sent = send.mock.calls[0][0];
  expect(sent.to).toBe('advisor@guc.edu.eg');
  expect(sent.subject).toContain(added ? 'added to' : 'removed from');
  expect(sent.html).toContain('&lt;Dr &amp; Advisor&gt;');
  expect(sent.from).toEqual({ name: 'University Scheduling System', address: 'sender@gmail.com' });
  expect(result.delivery.mode).toBe('smtp');
});

it('does not report a rejected recipient as a successful send', async () => {
  send.mockResolvedValueOnce({ accepted: [], rejected: ['advisor@guc.edu.eg'] });
  await expect(service.sendAdvisorMembershipEmail(message())).rejects.toThrow(/did not accept/);
});

it('uses arbitrary recipients for delivery checks, without hardcoding test addresses or changing roles', async () => {
  send.mockResolvedValueOnce({ accepted: ['different.recipient+tag@example.net'], rejected: [] });
  await service.sendDeliveryTest('Different.Recipient+tag@example.net');
  expect(send.mock.calls[0][0].to).toBe('different.recipient+tag@example.net');
  expect(send.mock.calls[0][0].text).toContain('No account role or advising-system membership was changed.');
});

it.each(['bad-address', 'one@example.net,two@example.net', 'victim@example.net\r\nBcc: other@example.net'])('rejects malformed or multiple recipient input: %s', (to) => {
  expect(() => service.sendDeliveryTest(to)).toThrow(/one valid recipient/);
  expect(send).not.toHaveBeenCalled();
});

it('labels Ethereal output as preview only', async () => {
  const mailer = require('nodemailer');
  delete process.env.GMAIL_USER;
  delete process.env.GMAIL_APP_PASSWORD;
  mailer.createTestAccount.mockResolvedValue({ user: 'temporary', pass: 'temporary', smtp: { host: 'smtp.ethereal.email', port: 587, secure: false } });
  mailer.getTestMessageUrl.mockReturnValue('https://ethereal.email/message/test');
  const result = await service.sendAdvisorMembershipEmail(message());
  expect(result.delivery).toEqual({ mode: 'preview', previewUrl: 'https://ethereal.email/message/test' });
});

it('requires both Gmail credentials', async () => {
  delete process.env.GMAIL_APP_PASSWORD;
  await expect(service.sendAdvisorMembershipEmail(message())).rejects.toThrow(/must both be set/);
});

it('rejects an ordinary-length password before attempting SMTP', async () => {
  process.env.GMAIL_APP_PASSWORD = 'tenletters';
  await expect(service.sendAdvisorMembershipEmail(message())).rejects.toThrow(/16-character Google app password/);
  expect(send).not.toHaveBeenCalled();
});

it('accepts the spaced display format of a Google app password', async () => {
  process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
  await service.sendAdvisorMembershipEmail(message());
  expect(require('nodemailer').createTransport.mock.calls[0][0].auth.pass).toBe('abcdefghijklmnop');
});

it('never falls back to preview mode in production', async () => {
  delete process.env.GMAIL_USER;
  delete process.env.GMAIL_APP_PASSWORD;
  process.env.NODE_ENV = 'production';
  await expect(service.sendAdvisorMembershipEmail(message())).rejects.toThrow(/not set/);
});

it('sends the Req 118 probation warning email after two consecutive probation semesters with termination warning', async () => {
  send.mockResolvedValueOnce({ accepted: ['student@student.guc.edu.eg'], rejected: [] });
  const result = await service.sendProbationWarningEmail({
    to: 'student@student.guc.edu.eg',
    fullName: 'Mariam <Probation>',
    studentId: '64-12345',
    consecutiveSemesters: 2,
  });

  const sent = send.mock.calls[0][0];
  expect(sent.to).toBe('student@student.guc.edu.eg');
  expect(sent.subject).toContain('Academic probation warning');
  expect(sent.text).toContain('2 consecutive semesters');
  expect(sent.text).toContain('termination from the university');
  expect(sent.html).toContain('Mariam &lt;Probation&gt;');
  expect(sent.html).toContain('64-12345');
  expect(result.delivery.mode).toBe('smtp');
});
