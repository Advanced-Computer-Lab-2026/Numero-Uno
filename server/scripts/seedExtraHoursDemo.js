// Add isolated, clearly named demo fixtures; never reset or reseed the existing project database.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const Request = require('../models/ExtraHoursRequest');
const Wallet = require('../models/Wallet');
const Ledger = require('../models/WalletTransaction');
const { UniversityInstallment } = require('../models/ExtraHoursSettlement');
async function user(email, fullName, role, studentId) {
  let account = await User.findOne({ email });
  if (!account) account = await User.create({ email, fullName, role, studentId, password: 'Password123!',
    academicStanding: 'Good Standing', faculty: 'MET', major: 'CS', currentSemester: 3, isActive: true });
  if (account.role !== role || !account.isActive) throw new Error(`Demo account ${email} already exists with incompatible access. Nothing was overwritten.`);
  return account;
}
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo fixtures cannot be created in production.');
  await mongoose.connect(process.env.MONGO_URI);
  const term = await AcademicTerm.findOne().sort({ termStart: -1 });
  const course = await Course.findOne({ creditHours: { $lte: 3 } }).sort({ code: 1 });
  if (!term || !course) throw new Error('Create an academic term and a catalogue course of at most 3 credit hours first.');
  const student = await user('extra.hours.demo@student.guc.edu.eg', 'Extra Hours Demo Student', 'advising_student', 'TEST-EH-001');
  const deferStudent = await user('extra.hours.defer@student.guc.edu.eg', 'Extra Hours Deferral Demo Student', 'advising_student', 'TEST-EH-002');
  const advisor = await user('extra.hours.advisor@guc.edu.eg', 'Extra Hours Demo Advisor', 'advisor');
  const coordinator = await user('extra.hours.coordinator@guc.edu.eg', 'Extra Hours Demo Coordinator', 'coordinator');
  for (let i = 1; i <= 8; i += 1) {
    const id = new mongoose.Types.ObjectId(`ee000000000000000000000${i}`);
    if (await Request.exists({ _id: id })) continue;
    await Request.create({ _id: id, student: i % 4 === 3 ? deferStudent._id : student._id, advisor: advisor._id, academicTerm: term._id,
      courses: [{ course: course._id, code: course.code, name: course.name, hours: course.creditHours, repeated: i === 2 }],
      allowance: 28, baseHours: 28, graduatingWithinYear: false,
      history: [{ actor: advisor._id, event: 'Submitted', note: `Demo fixture ${i}: ${['review and wallet payment', 'withdrawal', 'next installment', 'rejection'][(i - 1) % 4]}` }] });
  }
  const wallet = await Wallet.findOneAndUpdate({ student: student._id }, { $setOnInsert: { balance: 10000 } }, { upsert: true, returnDocument: 'after', includeResultMetadata: true });
  if (wallet.lastErrorObject?.updatedExisting === false) await Ledger.create({ student: student._id, type: 'refund_credit', amount: 10000, balanceAfter: 10000,
    reference: { kind: 'extra_hours_request', id: 'DEMO-OPENING-CREDIT' }, description: 'Demo fixture opening credit; no real money.' });
  await UniversityInstallment.updateOne({ reference: 'DEMO-NEXT-INSTALLMENT' }, { $setOnInsert: { student: student._id, dueDate: new Date(Date.now() + 30 * 86400000), paid: false } }, { upsert: true });
  await UniversityInstallment.updateOne({ reference: 'DEMO-DEFERRAL-INSTALLMENT' }, { $setOnInsert: { student: deferStudent._id, dueDate: new Date(Date.now() + 30 * 86400000), paid: false } }, { upsert: true });
  console.log(JSON.stringify({ fixtures: 'ee0000000000000000000001 through ee0000000000000000000008',
    accounts: [student.email, deferStudent.email, advisor.email, coordinator.email], password: 'Password123!',
    note: 'Clearly labelled demo fixtures only. No existing account, schedule or wallet was reset.' }));
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
