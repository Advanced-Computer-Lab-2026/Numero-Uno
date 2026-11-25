const PDFDocument = require('pdfkit');
const { SEASONS } = require('../utils/termRules');

// Req 56: renders the transcript returned by advisingStudentService.getStudentTranscript (Req 55) as a PDF,
// with the same seasons, courses and exam-session columns the transcript page shows. Laid out like an official
// document (TA feedback, 17 Nov): a university header band, a student details box, the year at a glance, one
// striped table per season with its credit-hour total and a Final column, and a footer with page numbers.

const EXAM_SESSIONS = [
  ['regular', 'Regular'],
  ['first-makeup', 'First makeup'],
  ['second-makeup', 'Second makeup'],
];

const MARGIN = 48;
const ROW_PADDING = 6;
const COLORS = {
  navy: '#0f172a',
  blue: '#1d4ed8',
  text: '#111827',
  muted: '#6b7280',
  border: '#e5e7eb',
  stripe: '#f9fafb',
  headerFill: '#eff6ff',
  passed: '#15803d',
  failed: '#b91c1c',
  current: '#1d4ed8',
  unattended: '#4b5563',
};

// Column widths add up to the A4 content width (595 - 2 * 48 = 499).
const COLUMNS = [
  { label: 'Code', width: 62 },
  { label: 'Course', width: 142 },
  { label: 'Hours', width: 47, align: 'right' },
  ...EXAM_SESSIONS.map(([, label]) => ({ label, width: 62 })),
  { label: 'Final', width: 62 },
];
const TABLE_WIDTH = COLUMNS.reduce((total, column) => total + column.width, 0);

// "B+", "F", "Current" or "Unattended" for one exam session; a dash when there is no result.
const formatResult = (result) => {
  if (!result) return '—';
  if (result.grade) return result.grade;
  return result.status.charAt(0).toUpperCase() + result.status.slice(1);
};

// The result that counts: the latest exam session with a recorded result.
const finalResult = (results) =>
  [...EXAM_SESSIONS].reverse().map(([key]) => results?.[key]).find(Boolean) ?? null;

const resultTone = (result) => {
  if (!result) return null;
  if (result.status === 'failed' || result.grade === 'F') return 'failed';
  if (result.status === 'unattended') return 'unattended';
  if (result.status === 'current') return 'current';
  return 'passed';
};

function drawRow(doc, cells, { header = false, striped = false, finalTone = null } = {}) {
  doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(header ? 8.5 : 9);

  const height =
    Math.max(...cells.map((text, i) => doc.heightOfString(text, { width: COLUMNS[i].width - ROW_PADDING * 2 }))) +
    ROW_PADDING * 2;

  if (doc.y + height > doc.page.height - MARGIN - 24) {
    doc.addPage();
    // A table that runs onto a new page repeats its column headings there.
    if (!header) drawRow(doc, COLUMNS.map((column) => column.label), { header: true });
    doc.font('Helvetica').fontSize(9);
  }

  const top = doc.y;
  if (header || striped) {
    doc.rect(MARGIN, top, TABLE_WIDTH, height).fill(header ? COLORS.headerFill : COLORS.stripe);
  }

  let x = MARGIN;
  cells.forEach((text, i) => {
    const isFinal = i === cells.length - 1 && !header;
    doc
      .font(header || isFinal ? 'Helvetica-Bold' : 'Helvetica')
      .fillColor(header ? COLORS.navy : isFinal && finalTone ? COLORS[finalTone] : COLORS.text)
      .text(text, x + ROW_PADDING, top + ROW_PADDING, {
        width: COLUMNS[i].width - ROW_PADDING * 2,
        align: COLUMNS[i].align ?? 'left',
      });
    x += COLUMNS[i].width;
  });

  doc
    .moveTo(MARGIN, top + height)
    .lineTo(MARGIN + TABLE_WIDTH, top + height)
    .lineWidth(0.5)
    .strokeColor(COLORS.border)
    .stroke();
  doc.x = MARGIN;
  doc.y = top + height;
}

function drawHeader(doc, transcript) {
  const width = doc.page.width;
  doc.rect(0, 0, width, 86).fill(COLORS.navy);
  doc.rect(0, 86, width, 3).fill(COLORS.blue);

  doc.fillColor('#93c5fd').font('Helvetica-Bold').fontSize(8.5)
    .text('GERMAN UNIVERSITY IN CAIRO', MARGIN, 26, { characterSpacing: 1.2 });
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20)
    .text('Academic transcript', MARGIN, 40);
  doc.fillColor('#cbd5e1').font('Helvetica').fontSize(10)
    .text(`Academic year ${transcript.academicYear}`, MARGIN, 40, { width: width - MARGIN * 2, align: 'right' });
  doc.fillColor('#cbd5e1').fontSize(8.5)
    .text('University Scheduling System', MARGIN, 56, { width: width - MARGIN * 2, align: 'right' });

  doc.x = MARGIN;
  doc.y = 110;
}

function drawStudentBox(doc, student, academicYear) {
  const top = doc.y;
  const height = 50;
  doc.roundedRect(MARGIN, top, TABLE_WIDTH, height, 6).lineWidth(0.8).strokeColor(COLORS.border).stroke();

  const fields = [
    ['STUDENT', student.fullName],
    ['STUDENT ID', student.studentId ?? '—'],
    ['MAJOR', student.major ?? '—'],
    ['ACADEMIC YEAR', academicYear],
  ];
  const colWidth = TABLE_WIDTH / fields.length;
  fields.forEach(([label, value], i) => {
    const x = MARGIN + 14 + i * colWidth;
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7).text(label, x, top + 12, { width: colWidth - 20, characterSpacing: 0.6 });
    doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(10.5).text(String(value), x, top + 25, { width: colWidth - 20, ellipsis: true, lineBreak: false });
  });

  doc.x = MARGIN;
  doc.y = top + height + 14;
}

function drawSummary(doc, summary) {
  const items = [
    ['Courses', summary.courses, COLORS.text],
    ['Credit hours', summary.creditHours, COLORS.text],
    ['Passed', summary.passed, COLORS.passed],
    ['Failed or unattended', summary.retake, summary.retake > 0 ? COLORS.failed : COLORS.text],
  ];
  const top = doc.y;
  const gap = 8;
  const width = (TABLE_WIDTH - gap * (items.length - 1)) / items.length;
  items.forEach(([label, value, color], i) => {
    const x = MARGIN + i * (width + gap);
    doc.roundedRect(x, top, width, 42, 5).fill(COLORS.stripe);
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5).text(label, x + 10, top + 8, { width: width - 20 });
    doc.fillColor(color).font('Helvetica-Bold').fontSize(15).text(String(value), x + 10, top + 20, { width: width - 20 });
  });
  doc.x = MARGIN;
  doc.y = top + 42 + 6;
}

function drawFooters(doc) {
  const range = doc.bufferedPageRange();
  const generated = new Date().toISOString().slice(0, 10);
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    // The footer sits inside the bottom margin; without this, pdfkit would think the page is full and add one.
    const { bottom } = doc.page.margins;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - MARGIN + 10;
    doc.moveTo(MARGIN, y - 8).lineTo(doc.page.width - MARGIN, y - 8).lineWidth(0.5).strokeColor(COLORS.border).stroke();
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(`Generated on ${generated} by the University Scheduling System. A dash means no result is recorded for that exam session; Final is the latest recorded result.`,
        MARGIN, y, { width: TABLE_WIDTH - 70 })
      .text(`Page ${i - range.start + 1} of ${range.count}`, MARGIN, y, { width: TABLE_WIDTH, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
}

// Resolves with the PDF as a Buffer.
function buildTranscriptPdf(transcript) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: MARGIN,
      bufferPages: true, // footers ("Page 1 of 2") are written once every page exists
      info: { Title: `Transcript ${transcript.academicYear}`, Author: 'German University in Cairo' },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { student } = transcript;
    const seasons = SEASONS
      .map((season) => [season, Object.values(transcript.groupedRecords[season] ?? {})])
      .filter(([, courses]) => courses.length > 0);
    const allCourses = seasons.flatMap(([, courses]) => courses);
    const summary = allCourses.reduce(
      (totals, entry) => {
        const tone = resultTone(finalResult(entry.results));
        totals.courses += 1;
        totals.creditHours += Number(entry.course.creditHours) || 0;
        if (tone === 'passed') totals.passed += 1;
        if (tone === 'failed' || tone === 'unattended') totals.retake += 1;
        return totals;
      },
      { courses: 0, creditHours: 0, passed: 0, retake: 0 },
    );

    drawHeader(doc, transcript);
    drawStudentBox(doc, student, transcript.academicYear);

    if (seasons.length === 0) {
      doc.moveDown(1).fillColor(COLORS.muted).font('Helvetica').fontSize(11)
        .text('No course results are available for this academic year.', MARGIN);
    } else {
      drawSummary(doc, summary);
    }

    for (const [season, courses] of seasons) {
      const hours = courses.reduce((total, entry) => total + (Number(entry.course.creditHours) || 0), 0);
      doc.moveDown(1.1);
      if (doc.y + 70 > doc.page.height - MARGIN - 24) doc.addPage();
      const top = doc.y;
      doc.fillColor(COLORS.navy).font('Helvetica-Bold').fontSize(12.5).text(season, MARGIN, top);
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8.5)
        .text(`${courses.length} course${courses.length === 1 ? '' : 's'} · ${hours} credit hours`, MARGIN, top + 3, { width: TABLE_WIDTH, align: 'right' });
      doc.x = MARGIN;
      doc.y = top + 20;

      drawRow(doc, COLUMNS.map((column) => column.label), { header: true });
      courses.forEach((entry, index) => {
        const final = finalResult(entry.results);
        drawRow(doc, [
          entry.course.code ?? '—',
          entry.course.name ?? '—',
          String(entry.course.creditHours ?? '—'),
          ...EXAM_SESSIONS.map(([key]) => formatResult(entry.results?.[key])),
          formatResult(final),
        ], { striped: index % 2 === 1, finalTone: resultTone(final) });
      });
    }

    drawFooters(doc);
    doc.end();
  });
}

module.exports = { buildTranscriptPdf };
