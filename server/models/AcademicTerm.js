const mongoose = require('mongoose');
const { SEASONS, isValidAcademicYear, getDateOrderProblems } = require('../utils/termRules');

// One academic term (Req 16): a season of an academic year, plus the dates that drive registration and
// advising. Course offerings (Req 22+) belong to a term, and its deadlines block late actions
// (see termService.assertBeforeDeadline).
const academicTermSchema = new mongoose.Schema(
  {
    season: { type: String, enum: SEASONS, required: true },
    academicYear: {
      type: String,
      required: true,
      trim: true,
      validate: { validator: isValidAcademicYear, message: 'Academic year must look like 2026/2027.' },
    },

    // Calendar days, stored at midnight UTC.
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },

    // Exact moments: the matching actions are blocked once these have passed.
    advisingDeadline: { type: Date, required: true },
    swapDeadline: { type: Date, required: true }, // normal students' whole-schedule swaps (Req 35, 37)

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// At most one Winter, one Spring and one Summer per academic year.
academicTermSchema.index({ academicYear: 1, season: 1 }, { unique: true });

// termService checks all of this first with friendlier messages; this is the backstop for any code path
// that saves a term without going through it.
academicTermSchema.pre('validate', function () {
  const dates = {
    termStart: this.termStart,
    termEnd: this.termEnd,
    teachingStart: this.teachingStart,
    teachingEnd: this.teachingEnd,
    advisingDeadline: this.advisingDeadline,
    swapDeadline: this.swapDeadline,
  };
  if (Object.values(dates).some((date) => !date)) return; // `required` already reports the missing ones
  getDateOrderProblems(dates).forEach(({ field, message }) => this.invalidate(field, message));
});

module.exports = mongoose.models.AcademicTerm || mongoose.model('AcademicTerm', academicTermSchema);
