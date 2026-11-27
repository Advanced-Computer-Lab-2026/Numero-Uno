// Read-only inventory. Does not seed, reset, pay, send emails or synchronize calendars.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  for (const [name, field] of [['User', 'role'], ['AdvisingDraft', 'status'], ['GraduationPlan', 'status'],
    ['ExitExamRequest', 'status'], ['MandatoryCourseRemovalRequest', 'status'], ['SwapRequest', 'status'],
    ['ExtraHoursRequest', 'decision'], ['ExtraHoursRequest', 'settlementStatus']]) {
    const Model = require(`../models/${name}`);
    console.log(`${name}.${field}:`, JSON.stringify(await Model.aggregate([
      { $group: { _id: `$${field}`, count: { $sum: 1 } } }, { $sort: { _id: 1 } },
    ])));
  }
  const User = require('../models/User');
  const Wallet = require('../models/Wallet');
  const Extra = require('../models/ExtraHoursRequest');
  const { ExtraHoursEntitlement } = require('../models/ExtraHoursSettlement');
  for (const email of ['ali.shady@student.guc.edu.eg', 'menna.tamer@student.guc.edu.eg']) {
    const user = await User.findOne({ email });
    const wallet = user && await Wallet.findOne({ student: user._id });
    console.log(email, wallet ? `wallet EGP ${wallet.balance}` : 'NOT PREPARED');
    const request = user && await Extra.findOne({ student: user._id }).sort({ createdAt: -1 });
    if (request) {
      const cost = request.courses.reduce((sum, c) => sum + c.hours * (c.repeated ? 1000 : 800), 0);
      console.log('Payment case:', request.decision, request.settlementStatus, 'EGP', cost,
        'wallet sufficient:', Boolean(wallet && wallet.balance >= cost),
        'active entitlements:', await ExtraHoursEntitlement.countDocuments({ request: request._id, active: true }));
    }
  }
  const Draft = require('../models/AdvisingDraft');
  const workflow = require('../services/advisingScheduleWorkflowService');
  for (const studentId of ['60-8104', '60-8105', '60-8106']) {
    const user = await User.findOne({ studentId });
    const draft = user && await Draft.findOne({ student: user._id }).sort({ createdAt: -1 });
    if (!draft) throw new Error(`Schedule missing: ${studentId}`);
    const issues = await workflow.blockingIssues(draft);
    console.log(studentId, draft.status, 'schedule issues:', JSON.stringify(issues));
    if (issues.length) throw new Error(`Invalid prepared schedule: ${studentId}`);
  }
  const offerings = await require('../models/CourseOffering').find();
  console.log('Full slots:', offerings.flatMap(o => o.slots).filter(s => s.assignedStudentCount >= s.maxCapacity).length);
  const Calendar = require('../models/CalendarConnection');
  console.log('Google connections:', await Calendar.countDocuments(), 'with completed sync:', await Calendar.countDocuments({ lastSyncedAt: { $ne: null } }));
  console.log('Gmail credentials configured:', Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD));
  console.log('Google OAuth variables configured:', Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI));
  console.log('Stripe test key configured:', Boolean(process.env.STRIPE_TEST_SECRET_KEY?.startsWith('sk_test_')));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
