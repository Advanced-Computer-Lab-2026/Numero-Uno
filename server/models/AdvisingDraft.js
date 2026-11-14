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
  history: [{ actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, event: String, note: String, at: { type: Date, default: Date.now } }],
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ student: 1, academicTerm: 1 }, { unique: true });
module.exports = mongoose.models.AdvisingDraft || mongoose.model('AdvisingDraft', schema);
