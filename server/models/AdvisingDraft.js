const mongoose = require('mongoose');
const entry = new mongoose.Schema({
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
  slots: [{ type: mongoose.Schema.Types.ObjectId }],
  extraRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'ExtraHoursRequest', default: null },
}, { _id: false });
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  academicTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
  status: { type: String, enum: ['Draft', 'Ready for Student Review', 'Processed'], default: 'Draft' },
  courses: { type: [entry], default: [] },
  // Req 60: the bachelor project is a schedule item, not a catalogue course/offering.
  bachelorProject: {
    season: { type: String, enum: ['Winter', 'Spring'] },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    addedAt: { type: Date },
  },
  // Req 81 & 123: how many times the schedule has been processed (1 = the first processed version).
  version: { type: Number, default: 0, min: 0 },
  history: [{ actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, event: String, note: String, at: { type: Date, default: Date.now } }],
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ student: 1, academicTerm: 1 }, { unique: true });
module.exports = mongoose.models.AdvisingDraft || mongoose.model('AdvisingDraft', schema);
