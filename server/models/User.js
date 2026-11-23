const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { ROLES } = require('../constants/roles');
const { isGucEmail, emailMatchesRole } = require('../utils/emailRules');

const BCRYPT_ROUNDS = 10;

const userSchema = new mongoose.Schema(
  {
    // --- Every role (Req 1, Req 4) ---
    fullName: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      validate: { validator: isGucEmail, message: 'Email must be a GUC email address.' },
    },
    // Stored as a bcrypt hash (see pre-save hook). Never returned unless asked for with select('+password').
    password: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(ROLES), required: true, index: true },
    isActive: { type: Boolean, default: true },
    // Req 3: copied into every JWT at login and compared by the auth middleware on every request.
    // Logout increments it, which invalidates every token issued before that point (all devices).
    tokenVersion: { type: Number, default: 0 },

    // --- Password reset (Req 2) ---
    // Only a bcrypt hash of the emailed OTP is stored, never the code itself. All three fields are
    // cleared once the OTP is used, expires, runs out of attempts, or is replaced by a new request.
    resetOtpHash: { type: String, select: false },
    resetOtpExpires: { type: Date, select: false },
    resetOtpAttempts: { type: Number, default: 0, select: false },

    // --- Students only (Req 4 profile + the "Evaluation DB" sheet) ---
    // The student type (normal vs advising) is the role itself, so it is not duplicated here.
    studentId: { type: String, trim: true, unique: true, sparse: true },
    gpa: { type: Number, min: 0 },
    faculty: { type: String, trim: true },
    major: { type: String, enum: ['CS', 'DMET'] },
    currentSemester: { type: Number, min: 1 },
    academicStanding: { type: String, trim: true },
    // Req 118: track consecutive semesters on probation and when the warning email was sent.
    consecutiveProbationSemesters: { type: Number, min: 0, default: 0 },
    probationWarningSentAt: { type: Date, default: null },
    studyGroup: { type: String, trim: true },
    enrollmentStatus: { type: String, trim: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Req 14: append assignment transitions; never replace prior Advisor history on reassignment.
    advisorHistory: {
      type: [new mongoose.Schema({
        previousAdvisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        changedAt: { type: Date, required: true },
      }, { _id: false })],
      default: [],
    },
    // Whether an Advisor account currently participates in the advising system. This is intentionally
    // separate from isActive: removing an advisor must preserve their account and history, not block
    // their GUC-platform login altogether (Req 11–13).
    isAdvisorInSystem: { type: Boolean, default: false },
    scheduleStatus: { type: String, trim: true },
    blockingStep: { type: String, trim: true },
    // Advising students only (Req 50-52): why the student is being advised, and the type of request
    // (e.g. slot change) currently waiting on an Advisor. Both are empty when not applicable.
    advisingReason: { type: String, trim: true },
    // Req 103: a credit-hour limit approved for this student that replaces the standard per-term limit in
    // their graduation plan. Empty when the standard limit applies.
    approvedCreditHourLimit: { type: Number, min: 1, default: null },
    pendingRequestType: { type: String, trim: true },
  },
  { timestamps: true },
);

// An account's email domain must fit its role (students vs advisor/coordinator/administrator).
userSchema.pre('validate', function () {
  if (this.email && this.role && !emailMatchesRole(this.email, this.role)) {
    this.invalidate('email', 'Email domain does not match the account role.');
  }
});

// Hash on any change to the password, so Req 2 (password reset) only has to assign a new plain value.
userSchema.pre('save', async function () {
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
  }
});

// Needs the document loaded with select('+password').
userSchema.methods.comparePassword = function (plainPassword) {
  return bcrypt.compare(plainPassword, this.password);
};

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.password;
    delete ret.resetOtpHash;
    delete ret.resetOtpExpires;
    delete ret.resetOtpAttempts;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.models.User || mongoose.model('User', userSchema);