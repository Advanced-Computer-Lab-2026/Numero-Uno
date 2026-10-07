const mongoose = require('mongoose');

// Which standard schedule group a normal student follows in a term (Req 30). The student's processed schedule
// is the assigned template's slots, and each of those slots counts the student in its assignedStudentCount.
const scheduleAssignmentSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    template: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleTemplate', required: true, index: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// A student follows one group per term; reassigning moves this record to another template.
scheduleAssignmentSchema.index({ student: 1, academicTerm: 1 }, { unique: true });

module.exports = mongoose.models.ScheduleAssignment || mongoose.model('ScheduleAssignment', scheduleAssignmentSchema);
