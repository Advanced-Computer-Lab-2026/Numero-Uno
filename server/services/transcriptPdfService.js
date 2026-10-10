const PDFDocument = require('pdfkit');
const { SEASONS } = require('../utils/termRules');

// Req 56: renders the transcript returned by advisingStudentService.getStudentTranscript (Req 55) as a PDF,
// with the same seasons, courses and exam-session columns the transcript page shows.

const EXAM_SESSIONS = [
  ['regular', 'Regular'],
  ['first-makeup', 'First makeup'],
  ['second-makeup', 'Second makeup'],
];

const COLUMNS = [
  { label: 'Code', width: 70 },
  { label: 'Course', width: 175 },
  { label: 'Credit hours', width: 55 },
  ...EXAM_SESSIONS.map(([, label]) => ({ label, width: 65 })),
];

const MARGIN = 50;
const ROW_PADDING = 5;

// "B+", "F", "Current" or "Unattended" for one exam session; a dash when there is no result.
const formatResult = (result) => {
  if (!result) return '—';
  if (result.grade) return result.grade;
  return result.status.charAt(0).toUpperCase() + result.status.slice(1);
};

function drawRow(doc, cells, { bold = false } = {}) {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);

  const height =
    Math.max(...cells.map((text, i) => doc.heightOfString(text, { width: COLUMNS[i].width - ROW_PADDING }))) +
    ROW_PADDING * 2;

  if (doc.y + height > doc.page.height - MARGIN) doc.addPage();

  const top = doc.y;
  let x = MARGIN;
  cells.forEach((text, i) => {
    doc.text(text, x, top + ROW_PADDING, { width: COLUMNS[i].width - ROW_PADDING });
    x += COLUMNS[i].width;
  });

  doc
    .moveTo(MARGIN, top + height)
    .lineTo(x, top + height)
    .lineWidth(0.5)
    .strokeColor('#cccccc')
    .stroke();
  doc.x = MARGIN;
  doc.y = top + height;
}

// Resolves with the PDF as a Buffer.
function buildTranscriptPdf(transcript) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, info: { Title: `Transcript ${transcript.academicYear}` } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { student } = transcript;

    doc.font('Helvetica-Bold').fontSize(18).text('German University in Cairo');
    doc.font('Helvetica').fontSize(13).text(`Academic transcript ${transcript.academicYear}`);
    doc.moveDown(0.8);

    doc.fontSize(10);
    [
      ['Student', student.fullName],
      ['Student ID', student.studentId ?? '—'],
      ['Major', student.major ?? '—'],
    ].forEach(([label, value]) => {
      doc.font('Helvetica-Bold').text(`${label}: `, { continued: true }).font('Helvetica').text(value);
    });

    let hasRecords = false;

    for (const season of SEASONS) {
      const courses = Object.values(transcript.groupedRecords[season] ?? {});
      if (courses.length === 0) continue;
      hasRecords = true;

      doc.moveDown(1.2);
      if (doc.y + 60 > doc.page.height - MARGIN) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(13).text(season, MARGIN);
      doc.moveDown(0.3);

      drawRow(doc, COLUMNS.map((column) => column.label), { bold: true });
      courses.forEach((entry) =>
        drawRow(doc, [
          entry.course.code ?? '—',
          entry.course.name ?? '—',
          String(entry.course.creditHours ?? '—'),
          ...EXAM_SESSIONS.map(([key]) => formatResult(entry.results?.[key])),
        ]),
      );
    }

    doc.moveDown(1.5);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#555555')
      .text(
        hasRecords
          ? 'A dash means no result is recorded for that exam session.'
          : 'No course results are available for this academic year.',
        MARGIN,
      );
    doc.text(`Generated on ${new Date().toISOString().slice(0, 10)}.`);

    doc.end();
  });
}

module.exports = { buildTranscriptPdf };
