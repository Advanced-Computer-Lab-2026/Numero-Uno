const mongoose = require('mongoose');
const { Schema } = mongoose;
const installment = new Schema({
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  reference: { type: String, required: true, unique: true },
  dueDate: { type: Date, required: true },
  baseAmount: { type: Number, min: 0 },
  paid: { type: Boolean, default: false },
}, { timestamps: true });
const charge = new Schema({
  request: { type: Schema.Types.ObjectId, ref: 'ExtraHoursRequest', required: true, unique: true },
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true, min: 0.01 },
  method: { type: String, enum: ['Wallet', 'Gateway', 'Next Installment'], required: true },
  status: { type: String, enum: ['Paid', 'Outstanding', 'Refunded', 'Cancelled'], required: true },
  reversedAt: Date,
  reversedBy: { type: Schema.Types.ObjectId, ref: 'User' }, // Req 102: kept with the reason for audit
  reversalReason: { type: String, maxlength: 2000 },
  reference: { type: String, required: true, unique: true },
  installment: { type: Schema.Types.ObjectId, ref: 'UniversityInstallment' },
}, { timestamps: true });
// A separate activation record lets the advising builder consume settled hours/courses without
// silently editing an incomplete schedule or bypassing its validation and slot-assignment rules.
const entitlement = new Schema({
  request: { type: Schema.Types.ObjectId, ref: 'ExtraHoursRequest', required: true, unique: true },
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  academicTerm: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
  hours: { type: Number, required: true },
  courses: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
  active: { type: Boolean, default: true },
}, { timestamps: true });
module.exports = {
  UniversityInstallment: mongoose.models.UniversityInstallment || mongoose.model('UniversityInstallment', installment),
  ExtraHoursCharge: mongoose.models.ExtraHoursCharge || mongoose.model('ExtraHoursCharge', charge),
  ExtraHoursEntitlement: mongoose.models.ExtraHoursEntitlement || mongoose.model('ExtraHoursEntitlement', entitlement),
};
