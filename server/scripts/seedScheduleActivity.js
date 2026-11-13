// Sample schedule activity entries (Req 123) for trying the history pages before schedule processing
// (Req 81) and reopening (Req 82) exist. Run with: node scripts/seedScheduleActivity.js
//
// Safe to re-run: it only adds entries when the history is empty, and it never deletes anything.
// Entries go through the same record helper the real processing and reopening code will call.
require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../models/User');
const ScheduleActivity = require('../models/ScheduleActivity');
const scheduleActivityService = require('../services/scheduleActivityService');

const { ACTIVITY_ACTIONS } = ScheduleActivity;
const { PROCESSED, REOPENED } = ACTIVITY_ACTIONS;

// [student email, action, schedule version, staff email, days ago, reopening reason]
const SAMPLES = [
  ['ahmed.hassan@student.guc.edu.eg', PROCESSED, 1, 'nadia.farouk@guc.edu.eg', 12],
  ['mariam.khaled@student.guc.edu.eg', PROCESSED, 1, 'heba.samir@guc.edu.eg', 11],
  ['ahmed.hassan@student.guc.edu.eg', REOPENED, 1, 'tarek.zaki@guc.edu.eg', 9, 'The student failed a prerequisite after the schedule was processed.'],
  ['youssef.nabil@student.guc.edu.eg', PROCESSED, 1, 'salma.adel@guc.edu.eg', 8],
  ['ahmed.hassan@student.guc.edu.eg', PROCESSED, 2, 'nadia.farouk@guc.edu.eg', 6],
  ['mariam.khaled@student.guc.edu.eg', REOPENED, 1, 'heba.samir@guc.edu.eg', 4, 'Lab group clashed with a retake tutorial.'],
  ['laila.mostafa@student.guc.edu.eg', PROCESSED, 1, 'tarek.zaki@guc.edu.eg', 2],
  ['mariam.khaled@student.guc.edu.eg', PROCESSED, 2, 'heba.samir@guc.edu.eg', 1],
];

const DAY_MS = 24 * 60 * 60 * 1000;

async function seedScheduleActivity() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL;
  if (!uri) throw new Error('Database URI not found. Check the variable used in server/.env.');
  await mongoose.connect(uri);

  const existing = await ScheduleActivity.countDocuments();
  if (existing > 0) {
    console.log(`Stopped safely: ${existing} schedule activity entries already exist.`);
    return;
  }

  const emails = [...new Set(SAMPLES.flatMap(([student, , , staff]) => [student, staff]))];
  const users = new Map((await User.find({ email: { $in: emails } })).map((user) => [user.email, user]));
  const missing = emails.filter((email) => !users.has(email));
  if (missing.length > 0) throw new Error(`Run "npm run seed" first. Accounts not found: ${missing.join(', ')}`);

  const now = Date.now();
  for (const [studentEmail, action, scheduleVersion, staffEmail, daysAgo, reason] of SAMPLES) {
    const entry = await scheduleActivityService.record({
      student: users.get(studentEmail),
      action,
      scheduleVersion,
      staff: users.get(staffEmail),
      reason,
    });
    // The helper stamps "now"; spread the samples over the last two weeks so the dates differ.
    await ScheduleActivity.collection.updateOne({ _id: entry._id }, { $set: { createdAt: new Date(now - daysAgo * DAY_MS) } });
  }

  console.log(`Inserted ${SAMPLES.length} sample schedule activity entries.`);
}

seedScheduleActivity()
  .catch((error) => {
    console.error('Seeding failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
