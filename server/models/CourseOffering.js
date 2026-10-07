const mongoose = require('mongoose');
const { MAJORS, MIN_SEMESTER, MAX_SEMESTER } = require('../utils/courseRules');
const { SLOT_TYPES, DAYS, isValidTime, toMinutes } = require('../utils/offeringRules');

// Which major and semester group may take the offering (Req 22), e.g. CS semester 3.
const eligibleGroupSchema = new mongoose.Schema(
  {
    major: { type: String, enum: MAJORS, required: true },
    semester: { type: Number, required: true, min: MIN_SEMESTER, max: MAX_SEMESTER },
  },
  { _id: false },
);

// One lecture, tutorial or lab group. The remaining capacity is never stored: it is always
// maxCapacity - assignedStudentCount, so it cannot drift out of date. assignedStudentCount is owned by the
// system (schedule creation and slot changes); an Administrator cannot set it.
const slotSchema = new mongoose.Schema({
  type: { type: String, enum: SLOT_TYPES, required: true },
  groupNumber: { type: Number, required: true, min: 1, validate: { validator: Number.isInteger } },
  day: { type: String, enum: DAYS, required: true },
  startTime: { type: String, required: true, validate: { validator: isValidTime, message: 'Use HH:MM.' } },
  endTime: { type: String, required: true, validate: { validator: isValidTime, message: 'Use HH:MM.' } },
  room: { type: String, required: true, trim: true },
  maxCapacity: { type: Number, required: true, min: 1, validate: { validator: Number.isInteger } },
  assignedStudentCount: { type: Number, default: 0, min: 0, validate: { validator: Number.isInteger } },
});

slotSchema.virtual('remainingCapacity').get(function () {
  return this.maxCapacity - this.assignedStudentCount;
});

slotSchema.pre('validate', function () {
  if (isValidTime(this.startTime) && isValidTime(this.endTime) && toMinutes(this.startTime) >= toMinutes(this.endTime)) {
    this.invalidate('endTime', 'End time must be after start time.');
  }
  if (this.assignedStudentCount > this.maxCapacity) {
    this.invalidate('maxCapacity', 'Capacity cannot be below the assigned-student count.');
  }
});

// A catalogue course delivered in one academic term (Req 22). A course has at most one offering per term.
const courseOfferingSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    instructors: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    eligibleGroups: {
      type: [eligibleGroupSchema],
      validate: { validator: (groups) => groups.length > 0, message: 'At least one eligible group is required.' },
    },
    // Only published offerings can be used for scheduling (Req 27).
    published: { type: Boolean, default: false },
    slots: { type: [slotSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

courseOfferingSchema.index({ course: 1, academicTerm: 1 }, { unique: true });
courseOfferingSchema.index({ academicTerm: 1, published: 1 });

module.exports = mongoose.models.CourseOffering || mongoose.model('CourseOffering', courseOfferingSchema);
