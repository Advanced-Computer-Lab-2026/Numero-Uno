require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const app = require('./app');
const staffNotificationService = require('./services/staffNotificationService');

const PORT = process.env.PORT || 5000;
const DEADLINE_REMINDER_INTERVAL_MS = 60 * 60 * 1000; // check hourly for upcoming advising deadlines

async function start() {
  const missing = ['MONGO_URI', 'JWT_SECRET'].filter((name) => !process.env[name]);
  if (missing.length) {
    console.error(`Missing environment variable(s): ${missing.join(', ')}. See server/.env.example.`);
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to MongoDB');

  app.listen(PORT, (error) => {
    if (error) {
      console.error(`Failed to listen on port ${PORT}:`, error.message);
      process.exit(1);
    }
    console.log(`Server listening on http://localhost:${PORT}`);

    // Req 121: periodically dispatch deduplicated reminders for open assigned schedules before advising deadlines.
    setInterval(() => {
      staffNotificationService.runScheduledDeadlineReminders().catch((err) => {
        console.error('[reminders] Could not run scheduled advising deadline reminders:', err.message);
      });
    }, DEADLINE_REMINDER_INTERVAL_MS).unref();
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
