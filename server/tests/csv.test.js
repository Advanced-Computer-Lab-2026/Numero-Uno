const { parseCsv, CsvError } = require('../utils/csv');

// Pure parser tests (Req 128): no database needed.
const cellsOf = (text) => parseCsv(text).map((r) => r.cells);

describe('parseCsv', () => {
  it('splits rows and cells and numbers each row by its line in the file', () => {
    expect(parseCsv('code,name\nCSEN 102,Intro\nMATH 103,Maths')).toEqual([
      { row: 1, cells: ['code', 'name'] },
      { row: 2, cells: ['CSEN 102', 'Intro'] },
      { row: 3, cells: ['MATH 103', 'Maths'] },
    ]);
  });

  it('reads quoted cells holding commas, escaped quotes and line breaks', () => {
    expect(cellsOf('a,b\n"Drawing, Design","the ""best"" course"\n"two\nlines",x')).toEqual([
      ['a', 'b'],
      ['Drawing, Design', 'the "best" course'],
      ['two\nlines', 'x'],
    ]);
  });

  it('counts the line breaks inside a quoted cell when numbering the next rows', () => {
    const rows = parseCsv('a,b\n"one\ntwo\nthree",x\nlast,row');
    expect(rows.map((r) => r.row)).toEqual([1, 2, 5]);
  });

  it('accepts Windows and old Mac line endings and a UTF-8 byte-order mark', () => {
    expect(cellsOf('﻿a,b\r\n1,2\r3,4\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('skips blank lines and rows whose cells are all empty, keeping later row numbers right', () => {
    expect(parseCsv('a,b\n\n , \n,,,\n1,2').map(({ row, cells }) => [row, cells])).toEqual([
      [1, ['a', 'b']],
      [5, ['1', '2']],
    ]);
  });

  it('keeps empty cells, including a trailing one', () => {
    expect(cellsOf('a,b,c\n1,,\n,2,')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', ''],
      ['', '2', ''],
    ]);
  });

  it('takes a quote in the middle of an unquoted cell literally', () => {
    expect(cellsOf('a\n5" disk')).toEqual([['a'], ['5" disk']]);
  });

  it('returns no rows for an empty or blank file', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('\n\n')).toEqual([]);
  });

  it('throws a CsvError naming the row of a quote that is never closed', () => {
    expect(() => parseCsv('a,b\n1,2\n"never closed,3\n4,5')).toThrow(CsvError);
    expect(() => parseCsv('a,b\n1,2\n"never closed,3\n4,5')).toThrow('A quoted cell that starts in row 3 is never closed.');
  });
});

// Req 127: export cells and files.
describe('csvCell and toCsv (Req 127 export)', () => {
  const { csvCell, toCsv } = require('../utils/csv');
  it.each([
    [null, ''], [undefined, ''], ['plain', 'plain'], [1000, '1000'], ['1000.00', '1000.00'],
    ['a,b', '"a,b"'], ['say "hi"', '"say ""hi"""'], ['line\nbreak', '"line\nbreak"'],
    ['=HYPERLINK("x")', '"\'=HYPERLINK(""x"")"'], ['+1', "'+1"], ['-cmd', "'-cmd"], ['@SUM(A1)', "'@SUM(A1)"], ['\tx', "'\tx"],
  ])('writes %j as %j', (value, expected) => {
    expect(csvCell(value)).toBe(expected);
  });
  it('keeps a negative number as a number', () => { expect(csvCell(-5)).toBe('-5'); });
  it('builds a BOM-prefixed file with CRLF line endings and a trailing newline', () => {
    expect(toCsv(['A', 'B'], [['1', '=x'], ['2', 'y']])).toBe("﻿A,B\r\n1,'=x\r\n2,y\r\n");
    expect(toCsv(['A'], [])).toBe('﻿A\r\n');
  });
});
