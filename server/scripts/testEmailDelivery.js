require('dotenv').config({ quiet: true });
const { sendDeliveryTest } = require('../services/mailService');

async function main() {
  const recipients = [...new Set(process.argv.slice(2).map((value) => value.trim().toLowerCase()))];
  if (!recipients.length) throw new Error('Usage: node scripts/testEmailDelivery.js recipient@example.com [another@example.com]');
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    throw new Error('Real delivery requires GMAIL_USER and GMAIL_APP_PASSWORD in your local server/.env. This check will not substitute an Ethereal preview.');
  }
  for (const to of recipients) {
    const result = await sendDeliveryTest(to);
    console.log(JSON.stringify({ recipient: to, mode: result.delivery.mode, accepted: result.accepted, rejected: result.rejected, messageId: result.messageId }));
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
