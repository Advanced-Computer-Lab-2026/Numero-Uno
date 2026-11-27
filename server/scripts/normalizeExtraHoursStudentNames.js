require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');

// The Req 83/86/91/93/96 fixtures are real records used by the acceptance flow,
// so only their display names are normalised. Student IDs, email addresses and
// request history remain unchanged and continue to identify each fixture.
const namesByStudentId = {
  '58-1099': 'Omar Khaled',
  'TEST-R83-P7': 'Hany Farouk',
  'TEST-R83-PLUS3': 'Mazen Adel',
  'TEST-R83-PLUS4': 'Lina Samir',
  'TEST-R83-CAP34': 'Dina Hatem',
  'TEST-R83-CAP35': 'Karim Nasser',
  'TEST-R86-01': 'Rania Adel',
  'TEST-R86-02': 'Khaled Mostafa',
  'TEST-R86-03': 'Karim Fathy',
  'TEST-R86-04': 'Nour Hassan',
  'TEST-R86-05': 'Sherif Amin',
  'TEST-R86-06': 'Mona Khalil',
  'TEST-R86-07': 'Yara Samir',
  'TEST-R86-08': 'Ola Nasser',
  'TEST-R86-09': 'Tarek Mahmoud',
  'TEST-R86-10': 'Dalia Hatem',
  'TEST-R91-GW-01': 'Yassin Adel',
  'TEST-R93-GW-01': 'Nadim Hassan',
  'TEST-R96-01': 'Sami Hassan',
};

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  await mongoose.connect(process.env.MONGO_URI);
  let changed = 0;
  for (const [studentId, fullName] of Object.entries(namesByStudentId)) {
    const result = await User.updateOne({ studentId }, { $set: { fullName } });
    changed += result.modifiedCount;
  }
  console.log(`Normalised ${changed} student display names.`);
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
