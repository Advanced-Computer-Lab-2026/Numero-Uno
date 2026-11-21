// A small CSV parser (Req 128), following RFC 4180: commas separate cells; a cell wrapped in double quotes may
// hold commas, quotes ("" is one ") and line breaks. Also accepts a UTF-8 byte-order mark, \r\n, \n or \r line
// endings, and quotes in the middle of an unquoted cell (taken literally). Rows whose cells are all blank are
// skipped, e.g. the ",,,," lines spreadsheets leave at the end of an export.
//
// Returns [{ row, cells }], where `row` is the line the record starts on (1 = the first line), so messages
// match what the user sees in a spreadsheet or text editor. Throws CsvError for a quote that is never closed.
class CsvError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CsvError';
  }
}

function parseCsv(text) {
  const input = text.startsWith('﻿') ? text.slice(1) : text;
  const rows = [];
  let cells = [];
  let cell = '';
  let quoted = false; // inside a quoted cell
  let line = 1;
  let rowStart = 1;

  const endCell = () => {
    cells.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (cells.some((value) => value.trim() !== '')) rows.push({ row: rowStart, cells });
    cells = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        if (ch === '\n' || (ch === '\r' && input[i + 1] !== '\n')) line += 1;
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === ',') {
      endCell();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      endRow();
      line += 1;
      rowStart = line;
    } else {
      cell += ch;
    }
  }

  if (quoted) throw new CsvError(`A quoted cell that starts in row ${rowStart} is never closed.`);
  if (cell !== '' || cells.length > 0) endRow();
  return rows;
}

// One CSV cell for an export (Req 127), using the same rules as the schedule-activity export (Req 126):
// RFC 4180 quoting, and a leading apostrophe on text that starts like a spreadsheet formula (= + - @, tab or
// carriage return), so a spreadsheet shows it as text instead of running it. Numbers are written as they are,
// so a negative amount would stay a number.
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// A whole file: a header row then the rows, with \r\n line endings and a UTF-8 byte-order mark so
// Excel keeps names and dashes intact.
const toCsv = (header, rows) => `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

module.exports = { parseCsv, CsvError, csvCell, toCsv };
