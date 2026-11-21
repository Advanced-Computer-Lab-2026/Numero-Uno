const mongoose = require('mongoose');
const { Schema } = mongoose;

// Req 83's schedule builder supplies this immutable request snapshot. No public create endpoint
// accepts self-reported allowances, prices or graduation eligibility from a browser.
const schema = new Schema({
  student: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  advisor: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  academicTerm: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
  // Req 60 distinguishes Bachelor Project companion courses from ordinary extra-hours requests.
  purpose: { type: String, enum: ['general', 'bachelor_project'], default: 'general' },
  courses: { type: [new Schema({
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    code: { type: String, required: true }, name: { type: String, required: true },
    hours: { type: Number, required: true, min: 1 }, repeated: { type: Boolean, required: true },
  }, { _id: false })], validate: { validator: (v) => v.length > 0, message: 'Requested courses are required.' } },
  allowance: { type: Number, required: true, min: 0 },
  baseHours: { type: Number, required: true, min: 0 },
  graduatingWithinYear: { type: Boolean, required: true },
  decision: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Withdrawn'], default: 'Pending' },
  responseNote: { type: String, default: '', maxlength: 2000 },
  decidedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  settlementOption: { type: String, enum: ['None', 'Pay Now', 'Next Installment'], default: 'None' },
  settlementStatus: { type: String, enum: ['Not Applicable', 'Awaiting Payment Choice', 'Awaiting Payment', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'], default: 'Not Applicable' },
  gatewaySession: { type: String, select: false },
  gatewayStartedAt: { type: Date, select: false },
  // Req 93: each closed gateway checkout is kept for audit when the student retries. The count also
  // gives every new checkout its own provider idempotency key.
  gatewayAttempts: { type: [new Schema({ session: String, outcome: { type: String, enum: ['Failed', 'Cancelled'] },
    closedAt: { type: Date, default: Date.now } }, { _id: false })], select: false, default: undefined },
  history: [{ _id: false, event: { type: String, required: true }, note: String,
    decision: String, settlementOption: String, settlementStatus: String,
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true }, at: { type: Date, default: Date.now } }],
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ createdAt: -1, _id: -1 });
module.exports = mongoose.models.ExtraHoursRequest || mongoose.model('ExtraHoursRequest', schema);
