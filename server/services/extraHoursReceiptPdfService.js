const PDFDocument = require('pdfkit');

// Req 94: renders the receipt returned by extraHoursService.receipt as a PDF. A deferred-payment
// confirmation keeps its own title and an "unpaid" notice, so it can never read as a paid receipt.

const MARGIN = 50;
const money = (amount) => `EGP ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '—');

function rows(doc, entries) {
  doc.fontSize(10);
  entries.forEach(([label, value]) => {
    doc.font('Helvetica-Bold').text(`${label}: `, MARGIN, doc.y, { continued: true }).font('Helvetica').text(String(value ?? '—'));
  });
}

function receiptRows(receipt) {
  const student = [['Student', receipt.student.fullName ?? '—'], ['Student ID', receipt.student.studentId ?? '—'],
    ['Extra-hours request', receipt.request]];
  if (receipt.kind === 'deferred_payment_confirmation') {
    return [...student,
      ['Status', receipt.status === 'Outstanding' ? 'Outstanding (not paid)' : receipt.status],
      ['Confirmation reference', receipt.confirmationReference],
      ['Confirmation date', day(receipt.confirmationDate)],
      ['Related installment', receipt.installment?.reference ?? 'Not linked'],
      ['Installment due date', day(receipt.installment?.dueDate)],
      ['Deferred amount', money(receipt.deferredAmount)],
      ['Amount due', money(receipt.amountDue)],
      ...(receipt.reversedAt ? [['Cancelled on', day(receipt.reversedAt)]] : [])];
  }
  return [...student,
    ['Status', receipt.status],
    ['Payment method', receipt.paymentMethod],
    ['Transaction reference', receipt.transactionReference],
    ['Payment date', day(receipt.paidAt)],
    ['Amount paid', money(receipt.amountPaid)],
    ...(receipt.reversedAt ? [['Refunded on', day(receipt.reversedAt)]] : [])];
}

// Resolves with the PDF as a Buffer.
function buildReceiptPdf(receipt) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, info: { Title: receipt.title } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(18).text('German University in Cairo');
    doc.font('Helvetica').fontSize(14).text(receipt.title);
    if (receipt.notice) {
      doc.moveDown(0.5).font('Helvetica-Bold').fontSize(10).fillColor('#8a4b00').text(receipt.notice).fillColor('#000000');
    }
    doc.moveDown(0.8);
    rows(doc, receiptRows(receipt));

    doc.moveDown(1.2).font('Helvetica-Bold').fontSize(12).text('Extra-hours courses', MARGIN);
    doc.moveDown(0.3);
    rows(doc, receipt.courses.map((c) => [c.code, `${c.name} (${c.hours} credit hour${c.hours === 1 ? '' : 's'})`]));

    doc.moveDown(1.5).font('Helvetica').fontSize(9).fillColor('#555555')
      .text(`Generated on ${day(receipt.issuedAt)}.`, MARGIN);
    doc.end();
  });
}

module.exports = { buildReceiptPdf };
