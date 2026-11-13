const mongoose = require('mongoose');
const { ROLES } = require('../constants/roles');

// Req 123: the two actions that are recorded. Processing is Req 81, reopening is Req 82.
const ACTIVITY_ACTIONS = Object.freeze({
  PROCESSED: 'processed',
  REOPENED: 'reopened',
});

// Only an Advisor or a Coordinator can process or reopen an advising schedule (Req 81 & 82).
const STAFF_ROLES = Object.freeze([ROLES.ADVISOR, ROLES.COORDINATOR]);

// One entry of the schedule activity history (Req 123). Entries are written by the system when a schedule
// is processed or reopened and are never edited afterwards, so there are no update or delete paths.
//
// The student ID and the staff member's name, email and role are copied into the entry on purpose: the
// history must keep saying who did what at the time, even if an account is renamed or changes role later.
const scheduleActivitySchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
    studentId: { type: String, required: true, trim: true, immutable: true },
    studentName: { type: String, required: true, trim: true, immutable: true },
    action: { type: String, enum: Object.values(ACTIVITY_ACTIONS), required: true, immutable: true },
    // Which version of the student's schedule the action was taken on (1 = the first one).
    scheduleVersion: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: { validator: Number.isInteger, message: 'Schedule version must be a whole number.' },
    },
    staff: {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
      fullName: { type: String, required: true, trim: true, immutable: true },
      email: { type: String, required: true, trim: true, lowercase: true, immutable: true },
      role: { type: String, enum: STAFF_ROLES, required: true, immutable: true },
    },
    // Req 82: a reason is required when reopening; a processing entry has none.
    reason: { type: String, trim: true, maxlength: 500, immutable: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// The global page reads everything newest first; a student's details read that student's, newest first.
scheduleActivitySchema.index({ createdAt: -1 });
scheduleActivitySchema.index({ student: 1, createdAt: -1 });

const ScheduleActivity =
  mongoose.models.ScheduleActivity || mongoose.model('ScheduleActivity', scheduleActivitySchema);

module.exports = ScheduleActivity;
module.exports.ACTIVITY_ACTIONS = ACTIVITY_ACTIONS;
module.exports.STAFF_ROLES = STAFF_ROLES;
