const mongoose = require('mongoose');

// A message shown in one user's in-app inbox (Req 5).
// `type` is a free-form label ("general", and later things like "swap_request" or "approval_decision"),
// deliberately not an enum: later requirements create notifications with their own type without
// changing this schema. Nothing here depends on it.
const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, trim: true, default: 'general' },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    // Req 117: the app page the notification is about, as the client's page key ("swap-requests"), or null. Only
    // ever a key, never an address, so a stored link can't point outside the app.
    link: { type: String, trim: true, default: null, maxlength: 64, match: /^[a-z][a-z0-9-]*$/ },
    read: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Every query is "this user's notifications, newest first".
notificationSchema.index({ recipient: 1, createdAt: -1 });

module.exports = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
