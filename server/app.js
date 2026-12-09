const express = require('express');
const cors = require('cors');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const termRoutes = require('./routes/termRoutes');
const courseRoutes = require('./routes/courseRoutes');
const advisorRoutes = require('./routes/advisorRoutes');
const courseofferingRoutes = require('./routes/courseofferingRoutes');
const scheduleTemplateRoutes = require('./routes/scheduleTemplateRoutes');
const advisingStudentRoutes = require('./routes/advisingStudentRoutes');
const schedulingPreferenceRoutes = require('./routes/schedulingPreferenceRoutes');
const walletRoutes = require('./routes/walletRoutes');
const advisingScheduleDraftRoutes = require('./routes/advisingScheduleDraftRoutes');
const scheduleActivityRoutes = require('./routes/scheduleActivityRoutes');
const exitExamRoutes = require('./routes/exitExamRoutes');
const graduationPlanRoutes = require('./routes/graduationPlanRoutes');
const calendarRoutes = require('./routes/calendarRoutes');
const { notFound, errorHandler } = require('./middleware/errorHandler');


// Built separately from index.js (which connects to MongoDB and listens) so tests can import it.
const app = express();

app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
// Req 128: a whole CSV file (up to 500 courses) is sent as JSON, so this one route gets a larger limit. It runs
// first; the general parser below then leaves the already-parsed body alone.
app.use('/api/courses/import', express.json({ limit: '1mb' }));
// Req 30 permits up to 500 student IDs (over 10kb); leave other endpoints at their normal limit.
app.use('/api/schedule-templates/:id/students', express.json({ limit: '32kb' }));
// The Workload Balancer sends every chosen move (up to 1000) at once.
app.use('/api/advisors/balance', express.json({ limit: '128kb' }));
app.use(express.json({ limit: '10kb' }));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/terms', termRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/advisors', advisorRoutes);
app.use('/api/course-offerings', courseofferingRoutes);
app.use('/api/schedule-templates', scheduleTemplateRoutes);
app.use('/api/advising-students', advisingStudentRoutes);
app.use('/api/scheduling-preferences', schedulingPreferenceRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/extra-hours', require('./routes/extraHoursRoutes'));
app.use('/api/advising-drafts', require('./routes/advisingDraftRoutes'));
app.use('/api/mandatory-course-removal-requests', require('./routes/mandatoryCourseRemovalRoutes'));
app.use('/api/extra-hours-finance', require('./routes/extraHoursFinanceRoutes'));
app.use('/api/advising-schedule-drafts', advisingScheduleDraftRoutes);
app.use('/api/schedule-activity', scheduleActivityRoutes);
app.use('/api/exit-exam-requests', exitExamRoutes);
app.use('/api/graduation-plans', graduationPlanRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/swap-requests', require('./routes/swapRequestRoutes')); // Req 35-39
app.use('/api/slot-change-requests', require('./routes/slotChangeRequestRoutes')); // Req 40-42
app.use('/api/offering-duplications', require('./routes/offeringDuplicationRoutes')); // Req 24
app.use('/api/pending-work', require('./routes/pendingWorkRoutes')); // Req 122
app.use('/api/policy-sandbox', require('./routes/policySandboxRoutes')); // Pitch feature: Policy Sandbox

app.use(notFound);
app.use(errorHandler);

module.exports = app;
