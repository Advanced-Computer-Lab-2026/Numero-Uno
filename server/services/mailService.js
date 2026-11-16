const nodemailer = require('nodemailer');

// The transporter is created lazily (and once) so importing this file never touches the network.
let transporterPromise;

// With GMAIL_USER and GMAIL_APP_PASSWORD set, sends through Gmail's SMTP server (an app password, not the
// account password; credentials come from .env).
// Without them (local dev only), creates a throwaway Ethereal test account: emails are NOT delivered,
// but each one gets a preview URL that is printed in the server console.
async function createTransporter() {
  const { GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;

  if (GMAIL_USER || GMAIL_APP_PASSWORD) {
    if (!GMAIL_USER || !GMAIL_APP_PASSWORD) {
      throw new Error('GMAIL_USER and GMAIL_APP_PASSWORD must both be set to send through Gmail.');
    }
    const appPassword = GMAIL_APP_PASSWORD.replace(/\s/g, '');
    if (appPassword.length !== 16) {
      throw new Error('GMAIL_APP_PASSWORD must be the sender account\'s 16-character Google app password, not its normal Gmail password.');
    }
    return nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false, // STARTTLS on 587
      requireTLS: true,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
      auth: { user: GMAIL_USER.trim(), pass: appPassword },
    });
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('GMAIL_USER and GMAIL_APP_PASSWORD are not set. Configure the Gmail SMTP settings in the environment.');
  }

  const account = await nodemailer.createTestAccount();
  console.log(`[mail] GMAIL_USER not set: using a temporary Ethereal test account (${account.user}).`);
  console.log('[mail] Emails are not delivered; open the preview URL printed after each send.');
  return nodemailer.createTransport({
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
    auth: { user: account.user, pass: account.pass },
  });
}

function getTransporter() {
  if (!transporterPromise) {
    // Don't cache a failure (e.g. no internet for Ethereal): the next send tries again.
    transporterPromise = createTransporter().catch((err) => {
      transporterPromise = undefined;
      throw err;
    });
  }
  return transporterPromise;
}

async function sendMail({ to, subject, text, html }) {
  const transporter = await getTransporter();
  const info = await transporter.sendMail({
    // Gmail only sends as the authenticated account, so the fallback is that account, not a made-up address.
    from: process.env.GMAIL_USER
      ? { name: 'University Scheduling System', address: process.env.GMAIL_USER }
      : (process.env.MAIL_FROM || '"University Scheduling System" <no-reply@guc.edu.eg>'),
    to,
    subject,
    text,
    html,
  });

  const previewUrl = nodemailer.getTestMessageUrl(info); // false unless the message went to Ethereal
  if (!info.accepted?.some((address) => String(address).toLowerCase() === to.toLowerCase())) {
    throw new Error('The mail server did not accept the recipient.');
  }
  if (previewUrl) console.log(`[mail] Preview for ${to}: ${previewUrl}`);
  else console.log(`[mail] Sent "${subject}" to ${to} (accepted: ${info.accepted.length}, rejected: ${info.rejected.length}).`);
  return { ...info, delivery: { mode: previewUrl ? 'preview' : 'smtp', ...(previewUrl && { previewUrl }) } };
}

function sendPasswordResetOtp({ to, fullName, otp, expiresInMinutes }) {
  const text = [
    `Hello ${fullName},`,
    '',
    `Your password reset code is: ${otp}`,
    `It expires in ${expiresInMinutes} minutes and can only be used once.`,
    '',
    'If you did not ask to reset your password, you can ignore this email: your password has not changed.',
  ].join('\n');

  const html = `
    <p>Hello ${escapeHtml(fullName)},</p>
    <p>Your password reset code is:</p>
    <p style="font-size:28px;font-weight:600;letter-spacing:6px;margin:16px 0">${otp}</p>
    <p>It expires in ${expiresInMinutes} minutes and can only be used once.</p>
    <p style="color:#6b6375">If you did not ask to reset your password, you can ignore this email: your password has not changed.</p>`;

  return sendMail({ to, subject: 'Your password reset code', text, html });
}

// Req 13: advisors receive an email whenever a Coordinator changes their advising-system membership.
function sendAdvisorMembershipEmail({ to, fullName, added }) {
  const action = added ? 'added to' : 'removed from';
  const text = [
    `Hello ${fullName},`,
    '',
    `You have been ${action} the University Scheduling System advising system.`,
    added
      ? 'You are now available for Coordinator assignment to advising students.'
      : 'You are no longer available for new advising-student assignments.',
  ].join('\n');

  const html = `
    <p>Hello ${escapeHtml(fullName)},</p>
    <p>You have been <strong>${action}</strong> the University Scheduling System advising system.</p>
    <p>${added
      ? 'You are now available for Coordinator assignment to advising students.'
      : 'You are no longer available for new advising-student assignments.'}</p>`;

  return sendMail({
    to,
    subject: `You were ${action} the advising system`,
    text,
    html,
  });
}

// Req 118: an advising student who remains on probation for two consecutive semesters receives a warning
// email at their GUC email address warning that failure to leave probation in the following semester may
// expose the student to termination from the university.
function sendProbationWarningEmail({ to, fullName, studentId, consecutiveSemesters = 2 }) {
  const idLabel = studentId ? ` (${studentId})` : '';
  const text = [
    `Hello ${fullName}${idLabel},`,
    '',
    `You have remained on academic probation for ${consecutiveSemesters} consecutive semesters.`,
    'Please be advised that if you do not leave probation in the following semester, you may be exposed to termination from the university.',
    '',
    'Please meet with your assigned academic Advisor as soon as possible to review your academic standing and study plan.',
  ].join('\n');

  const html = `
    <p>Hello ${escapeHtml(fullName)}${studentId ? ` (${escapeHtml(studentId)})` : ''},</p>
    <p>You have remained on <strong>academic probation for ${escapeHtml(consecutiveSemesters)} consecutive semesters</strong>.</p>
    <p><strong>Warning:</strong> If you do not leave probation in the following semester, you may be exposed to termination from the university.</p>
    <p>Please meet with your assigned academic Advisor as soon as possible to review your academic standing and study plan.</p>`;

  return sendMail({
    to,
    subject: 'Academic probation warning — two consecutive semesters on probation',
    text,
    html,
  });
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// QA delivery check: arbitrary single recipients, using the same transport as Req 13.
// It never changes an account's role/membership or claims that such a change occurred.
function sendDeliveryTest(to) {
  if (typeof to !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to.trim())) {
    throw new Error('Provide one valid recipient email address.');
  }
  return sendMail({
    to: to.trim().toLowerCase(),
    subject: 'University Scheduling System — email delivery test',
    text: 'This is an authorized test of the University Scheduling System email service. No account role or advising-system membership was changed. The same email transport sends advisor addition and removal notifications.',
  });
}

module.exports = { sendPasswordResetOtp, sendAdvisorMembershipEmail, sendProbationWarningEmail, sendDeliveryTest };
