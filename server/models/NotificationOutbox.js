const mongoose = require('mongoose');

// A committed swap's notices survive temporary delivery failures. The same _id is used in
// Notification, so concurrent inbox reads or retries cannot deliver a notice twice.
const schema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, required: true },
  message: { type: String, required: true, maxlength: 500 },
  link: { type: String, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
schema.index({ recipient: 1, createdAt: 1 });
module.exports = mongoose.models.NotificationOutbox || mongoose.model('NotificationOutbox', schema);
