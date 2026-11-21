const mongoose = require('mongoose');
const Request = require('../models/ExtraHoursRequest');
const User = require('../models/User');
const Draft = require('../models/AdvisingDraft');
const Ledger = require('../models/WalletTransaction');
const { ExtraHoursCharge } = require('../models/ExtraHoursSettlement');
const AppError = require('../utils/AppError');
const { ROLES } = require('../constants/roles');

// Req 97-101: extra-hours financial records. Each ExtraHoursCharge is one record: a wallet or gateway
// payment (Pay Now) or a deferred charge on the next installment (Next Installment). A record is
// never deleted. Refunds and cancellations (Req 102) only change its status and keep reversal details.

const STATUSES = ['Paid', 'Outstanding', 'Refunded', 'Cancelled'];
const OPTIONS = ['Pay Now', 'Next Installment'];
const METHOD_LABELS = { Wallet: 'Wallet', Gateway: 'Third-party payment gateway (sandbox)', 'Next Installment': 'Next university installment' };
const MAX_SEARCH_LENGTH = 100;
const LIST_LIMIT = 200;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const deferred = (charge) => charge.method === 'Next Installment';

function assertFinanceStaff(user) {
  if (![ROLES.COORDINATOR, ROLES.ADMINISTRATOR].includes(user.role)) {
    throw new AppError(403, 'Only the Coordinator or Administrator may view extra-hours financial records.');
  }
}

// The same date rules as the schedule-activity filters (Req 124): a full timestamp, or a plain
// YYYY-MM-DD read as the start (`from`) or end (`to`) of that UTC day.
function parseDate(value, label, { endOfDay = false } = {}) {
  if (typeof value !== 'string') throw new AppError(400, `The "${label}" date is not a valid date.`);
  const date = new Date(DAY_ONLY.test(value) && endOfDay ? `${value}T23:59:59.999Z` : value);
  if (Number.isNaN(date.getTime())) throw new AppError(400, `The "${label}" date is not a valid date.`);
  return date;
}

// Req 99 & 100: ?search=&settlementOption=&status=&from=&to=. A missing or empty value is ignored.
// Any other value the server does not understand is refused rather than quietly widening the results.
async function parseFilters(query = {}) {
  const given = (value) => value !== undefined && value !== '';
  const filter = {};
  if (given(query.settlementOption)) {
    if (!OPTIONS.includes(query.settlementOption)) throw new AppError(400, 'Settlement option must be "Pay Now" or "Next Installment".');
    filter.method = query.settlementOption === 'Pay Now' ? { $in: ['Wallet', 'Gateway'] } : 'Next Installment';
  }
  if (given(query.status)) {
    if (!STATUSES.includes(query.status)) throw new AppError(400, `Status must be one of ${STATUSES.join(', ')}.`);
    filter.status = query.status;
  }
  const from = given(query.from) ? parseDate(query.from, 'from') : null;
  const to = given(query.to) ? parseDate(query.to, 'to', { endOfDay: true }) : null;
  if (from && to && from > to) throw new AppError(400, 'The "from" date must not be after the "to" date.');
  if (from || to) filter.createdAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  if (given(query.search)) {
    if (typeof query.search !== 'string') throw new AppError(400, 'Search text is not valid.');
    const text = query.search.trim();
    if (text.length > MAX_SEARCH_LENGTH) throw new AppError(400, `Search text must be ${MAX_SEARCH_LENGTH} characters or fewer.`);
    if (text) {
      // Part of a student ID or of a transaction/deferred-charge reference, in any letter case, or an
      // exact request ID.
      const pattern = new RegExp(escapeRegex(text), 'i');
      const students = await User.find({ studentId: pattern }).select('_id');
      filter.$or = [{ reference: pattern }, { student: { $in: students.map((s) => s._id) } },
        ...(mongoose.isObjectIdOrHexString(text) && text.length === 24 ? [{ request: text }] : [])];
    }
  }
  return filter;
}

// One record in the shape every finance view uses (Req 97 for the student, Req 98 for staff).
function toRecord(charge, { student, request } = {}) {
  const installment = charge.installment && typeof charge.installment === 'object' && charge.installment.reference
    ? { reference: charge.installment.reference, dueDate: charge.installment.dueDate, paid: !!charge.installment.paid } : null;
  return {
    id: charge.id,
    student: student ? { id: String(student._id), fullName: student.fullName, studentId: student.studentId ?? null } : { id: String(charge.student) },
    request: { id: String(charge.request), courses: request ? request.courses.map((c) => c.code).join(', ') : '' },
    amount: charge.amount,
    settlementOption: deferred(charge) ? 'Next Installment' : 'Pay Now',
    method: charge.method,
    methodLabel: METHOD_LABELS[charge.method],
    referenceType: deferred(charge) ? 'Deferred-charge reference' : 'Transaction reference',
    reference: charge.reference,
    date: charge.createdAt,
    status: charge.status,
    reversedAt: charge.reversedAt ?? null,
    installment,
  };
}

async function withRelations(charges) {
  const [students, requests] = await Promise.all([
    User.find({ _id: { $in: charges.map((c) => c.student) } }).select('fullName studentId'),
    Request.find({ _id: { $in: charges.map((c) => c.request) } }).select('courses'),
  ]);
  const byId = (rows) => new Map(rows.map((row) => [String(row._id), row]));
  const studentMap = byId(students); const requestMap = byId(requests);
  return charges.map((charge) => toRecord(charge, { student: studentMap.get(String(charge.student)), request: requestMap.get(String(charge.request)) }));
}

// Req 98-100: every student's records, newest first, after any search and filters.
async function list(user, query) {
  assertFinanceStaff(user);
  const filter = await parseFilters(query);
  const [charges, total] = await Promise.all([
    ExtraHoursCharge.find(filter).populate('installment').sort({ createdAt: -1, _id: -1 }).limit(LIST_LIMIT),
    ExtraHoursCharge.countDocuments(filter),
  ]);
  return { records: await withRelations(charges), total, limit: LIST_LIMIT };
}

// Req 127: every record matching the same search and filters as the list (one shared parseFilters), in the
// same order, with no 200-row limit, as a CSV file. Dates are in UTC (the header says so) because the
// server cannot know the viewer's time zone. Amounts are plain numbers with two decimals so spreadsheets
// can add them up.
const EXPORT_HEADER = ['Student ID', 'Student name', 'Request ID', 'Courses', 'Amount (EGP)', 'Settlement option',
  'Payment method', 'Reference type', 'Reference', 'Date (UTC)', 'Status', 'Installment', 'Reversed at (UTC)'];
const utc = (value) => (value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '');
async function exportCsv(user, query, now = new Date()) {
  assertFinanceStaff(user);
  const filter = await parseFilters(query);
  const charges = await ExtraHoursCharge.find(filter).populate('installment').sort({ createdAt: -1, _id: -1 });
  const rows = (await withRelations(charges)).map((r) => [r.student.studentId, r.student.fullName, r.request.id, r.request.courses,
    r.amount.toFixed(2), r.settlementOption, r.methodLabel, r.referenceType, r.reference, utc(r.date), r.status,
    r.installment?.reference, utc(r.reversedAt)]);
  return { csv: require('../utils/csv').toCsv(EXPORT_HEADER, rows), count: rows.length,
    fileName: `extra-hours-financial-records-${now.toISOString().slice(0, 10)}.csv` };
}

// Req 102 eligibility, worked out the same way the reversal itself checks it, so the page only offers
// an action the server will accept (the server still re-checks it inside the reversal transaction).
async function reversalFor(charge, request) {
  if (charge.status === 'Refunded' || charge.status === 'Cancelled') return { action: null, blockedReason: `This charge was already ${charge.status.toLowerCase()}.` };
  if (request?.decision !== 'Approved' || !['Paid', 'Deferred to Next Installment'].includes(request?.settlementStatus)) {
    return { action: null, blockedReason: 'The request is not in a settled state that can be reversed.' };
  }
  if (deferred(charge) && charge.installment?.paid) {
    return { action: null, blockedReason: 'The installment carrying this charge has already been paid, so it is no longer an unpaid deferred charge.' };
  }
  const draft = await Draft.findOne({ student: request.student, academicTerm: request.academicTerm }).select('status');
  if (draft && draft.status !== 'Draft') return { action: null, blockedReason: 'Reopen the processed schedule before cancelling its extra courses.' };
  return { action: charge.status === 'Paid' ? 'refund' : 'cancel', blockedReason: null };
}

// Req 101: one record with its request, reversal details and what can still be done with it.
async function get(user, id) {
  assertFinanceStaff(user);
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(404, 'Financial record not found.');
  const charge = await ExtraHoursCharge.findById(id).populate('installment');
  if (!charge) throw new AppError(404, 'Financial record not found.');
  const [request, student, refund, reversedBy] = await Promise.all([
    Request.findById(charge.request).populate('history.actor', 'fullName role'),
    User.findById(charge.student).select('fullName studentId email'),
    Ledger.findOne({ student: charge.student, type: 'refund_credit', 'reference.kind': 'extra_hours_request', 'reference.id': String(charge.request) }),
    charge.reversedBy ? User.findById(charge.reversedBy).select('fullName role') : null,
  ]);
  const reversal = await reversalFor(charge, request);
  return {
    ...toRecord(charge, { student, request }),
    request: request && {
      id: request.id, courses: request.courses.map((c) => ({ code: c.code, name: c.name, hours: c.hours })),
      decision: request.decision, settlementOption: request.settlementOption, settlementStatus: request.settlementStatus,
      history: request.history.map((h) => ({ event: h.event, note: h.note, settlementStatus: h.settlementStatus, at: h.at,
        actor: h.actor?.fullName ? { fullName: h.actor.fullName, role: h.actor.role } : null })),
    },
    reversal: charge.reversedAt ? {
      reversedAt: charge.reversedAt, reason: charge.reversalReason,
      by: reversedBy ? { fullName: reversedBy.fullName, role: reversedBy.role } : null,
      walletCredit: refund ? { amount: refund.amount, balanceAfter: refund.balanceAfter, at: refund.createdAt } : null,
    } : null,
    reverseAction: reversal.action,
    reverseBlockedReason: reversal.blockedReason,
  };
}

// Req 97: the signed-in Advising Student's own payments and deferred charges, newest first.
async function studentHistory(user) {
  if (user.role !== ROLES.ADVISING_STUDENT) throw new AppError(403, 'Only advising students may view their own payment history here.');
  const charges = await ExtraHoursCharge.find({ student: user._id }).populate('installment').sort({ createdAt: -1, _id: -1 });
  const requests = await Request.find({ _id: { $in: charges.map((c) => c.request) }, student: user._id }).select('courses');
  const byId = new Map(requests.map((r) => [r.id, r]));
  // The student's own name and ID are left out: every record is theirs.
  return charges.map((charge) => {
    const { student, ...record } = toRecord(charge, { request: byId.get(String(charge.request)) });
    return record;
  });
}

module.exports = { list, get, exportCsv, studentHistory, parseFilters, EXPORT_HEADER, STATUSES, OPTIONS };
