const nodemailer = require('nodemailer');

// The transporter is created lazily (and once) so importing this file never touches the network.
let transporterPromise;

// With SMTP_HOST set, uses that SMTP server (a real provider, or Ethereal credentials pasted into .env).
// Without it (local dev only), creates a throwaway Ethereal test account: emails are NOT delivered,
// but each one gets a preview URL that is printed in the server console.
async function createTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;

  if (SMTP_HOST) {
    return nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      secure: SMTP_SECURE === 'true', // true for port 465, false for 587 (STARTTLS)
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    });
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SMTP_HOST is not set. Configure an SMTP provider in the environment.');
  }

  const account = await nodemailer.createTestAccount();
  console.log(`[mail] SMTP_HOST not set: using a temporary Ethereal test account (${account.user}).`);
  console.log('[mail] Emails are not delivered; open the preview URL printed after each send.');
  return nodemailer.createTransport({
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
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
    from: process.env.MAIL_FROM || '"University Scheduling System" <no-reply@guc.edu.eg>',
    to,
    subject,
    text,
    html,
  });

  const previewUrl = nodemailer.getTestMessageUrl(info); // false unless the message went to Ethereal
  if (previewUrl) console.log(`[mail] Preview for ${to}: ${previewUrl}`);
  return info;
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

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

module.exports = { sendPasswordResetOtp, sendAdvisorMembershipEmail };
