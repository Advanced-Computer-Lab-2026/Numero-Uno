const mongoose = require('mongoose');
const { DAYS } = require('../utils/offeringRules');

// Req 57: an Advising Student's scheduling preferences for one academic term. `items` is ranked: the first
// item is the highest priority. Preferences are wishes only; they never override academic or scheduling
// rules (Req 57, 58).
const PREFERENCE_TYPES = Object.freeze([
  'preferred-day',
  'avoided-day',
  'preferred-time',
  'avoided-time',
  'preferred-group',
  'day-off',
]);

const preferenceItemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: PREFERENCE_TYPES, required: true },
    priority: { type: Number, required: true, min: 1 },
    day: { type: String, enum: DAYS }, // preferred-day, avoided-day, day-off
    startTime: { type: String }, // preferred-time, avoided-time ("08:30")
    endTime: { type: String },
    groupNumber: { type: Number, min: 1 }, // preferred-group
  },
  { _id: false },
);

const schedulingPreferenceSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    items: { type: [preferenceItemSchema], default: [] },
    note: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true },
);

// One set of preferences per student per term; submitting again updates it.
schedulingPreferenceSchema.index({ student: 1, academicTerm: 1 }, { unique: true });

module.exports =
  mongoose.models.SchedulingPreference || mongoose.model('SchedulingPreference', schedulingPreferenceSchema);
module.exports.PREFERENCE_TYPES = PREFERENCE_TYPES;
