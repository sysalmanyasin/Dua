import { describe, expect, it } from 'vitest';
import {
  CELLS_PER_OPERATION,
  dateSerial,
  decodeBytes,
  describeSummary,
  detectDelimiter,
  exportFileName,
  exportTable,
  parseCsv,
  planImport,
  plainNumber,
  readField,
  readTable,
  suggestImportName,
  summarize,
} from '../../js/modules/workspace/domain/csv.js';
import { applyOps, buildOp, createWorkbook, findSheet, liveSheets } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';
import { toCsv } from '../../js/shared/csv.js';

const bytes = (...v) => new Uint8Array(v);
const enc = (s) => new TextEncoder().encode(s);

describe('bytes to text', () => {
  it('reads UTF-8, with and without a BOM', () => {
    expect(decodeBytes(enc('Item,Qty'))).toEqual({ ok: true, text: 'Item,Qty', encoding: 'utf-8' });
    expect(decodeBytes(bytes(0xef, 0xbb, 0xbf, 0x41, 0x42))).toEqual({ ok: true, text: 'AB', encoding: 'utf-8' });
  });
  it('two bytes that look like the start of a BOM are not one', () => {
    expect(decodeBytes(bytes(0xef, 0xbb, 0x41))).toEqual({ ok: true, text: 'ï»A', encoding: 'windows-1252' });
  });
  it('reads Urdu', () => {
    expect(decodeBytes(enc('دوا')).text).toBe('دوا');
  });
  it('reads UTF-16 with a BOM, both orders', () => {
    expect(decodeBytes(bytes(0xff, 0xfe, 0x41, 0x00, 0x42, 0x00))).toEqual({ ok: true, text: 'AB', encoding: 'utf-16le' });
    expect(decodeBytes(bytes(0xfe, 0xff, 0x00, 0x41, 0x00, 0x42))).toEqual({ ok: true, text: 'AB', encoding: 'utf-16be' });
  });
  it('falls back to Windows-1252 for bytes that are not UTF-8', () => {
    expect(decodeBytes(bytes(0x52, 0x73, 0x20, 0xe9, 0x80))).toEqual({ ok: true, text: 'Rs é€', encoding: 'windows-1252' });
  });
  it('refuses a binary file and a broken UTF-16 file', () => {
    expect(decodeBytes(bytes(0x50, 0x4b, 0x00, 0x03)).ok).toBe(false);
    expect(decodeBytes(bytes(0xff, 0xfe, 0x41)).ok).toBe(false);
  });
});

describe('parsing', () => {
  it('splits rows and fields', () => {
    expect(parseCsv('a,b,c\n1,2,3').rows).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
  });
  it('quotes hold the delimiter, line breaks and doubled quotes', () => {
    expect(parseCsv('"a,b","say ""hi""","line1\nline2"\nx,y,z').rows).toEqual([
      ['a,b', 'say "hi"', 'line1\nline2'],
      ['x', 'y', 'z'],
    ]);
  });
  it('CRLF, LF and CR all end a row, and a CRLF is one break', () => {
    expect(parseCsv('a\r\nb\rc\nd').rows).toEqual([['a'], ['b'], ['c'], ['d']]);
  });
  it('a quote in the middle of a field is just a character', () => {
    expect(parseCsv('5" pipe,ok').rows).toEqual([['5" pipe', 'ok']]);
  });
  it('empty fields, a trailing delimiter and an empty quoted field', () => {
    expect(parseCsv('a,,c,\n"",x').rows).toEqual([
      ['a', '', 'c', ''],
      ['', 'x'],
    ]);
  });
  it('drops empty lines at the end but keeps empty lines in the middle', () => {
    expect(parseCsv('a\n\nb\n\n\n').rows).toEqual([['a'], [''], ['b']]);
    expect(parseCsv('a,b\n,\n,\n').rows).toEqual([['a', 'b']]);
  });
  it('a quote that is never closed is an error naming the line it opened on', () => {
    expect(parseCsv('a,b\n1,"oops\n2,3')).toEqual({ error: 'A quote that opens on line 2 is never closed.' });
    expect(parseCsv('a,"x\ny', ',', { lenient: true }).rows).toEqual([['a', 'x\ny']]);
  });
  it('the line in the error counts the lines inside quoted fields too', () => {
    expect(parseCsv('a,"x\ny"\n1,"oops')).toEqual({ error: 'A quote that opens on line 3 is never closed.' });
    expect(parseCsv('a\r\nb\r\n"c')).toEqual({ error: 'A quote that opens on line 3 is never closed.' });
  });
  it('uses the delimiter it is given', () => {
    expect(parseCsv('a;b,c\n1;2', ';').rows).toEqual([
      ['a', 'b,c'],
      ['1', '2'],
    ]);
    expect(parseCsv('a\tb', '\t').rows).toEqual([['a', 'b']]);
  });
  it('an empty text has no rows', () => {
    expect(parseCsv('').rows).toEqual([]);
  });
});

describe('guessing the delimiter', () => {
  it('finds semicolons, tabs, bars and commas', () => {
    expect(detectDelimiter('a;b;c\n1;2;3\n4;5;6')).toBe(';');
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
    expect(detectDelimiter('a|b\n1|2')).toBe('|');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
  });
  it('ignores a delimiter inside quotes', () => {
    expect(detectDelimiter('name,note\n"x;y;z",ok\n"p;q;r",fine')).toBe(',');
  });
  it('a decimal comma in a semicolon file does not fool it', () => {
    expect(detectDelimiter('item;price\npen;1,5\ncap;2,5')).toBe(';');
  });
  it('when two delimiters both split, the one that gives more columns wins', () => {
    expect(detectDelimiter('a\tb\tc,d\n1\t2\t3,4\n5\t6\t7,8')).toBe('\t');
  });
  it('rows of the same width count for more than one row that is wider', () => {
    expect(detectDelimiter('a,b,c\tp\tq\tr\n1,2\n3,4')).toBe(',');
  });
  it('one column, or nothing, means comma', () => {
    expect(detectDelimiter('alone\nlines')).toBe(',');
    expect(detectDelimiter('')).toBe(',');
  });
  it('obeys an Excel sep= line, and readTable drops it', () => {
    expect(detectDelimiter('sep=|\na,b\n1,2')).toBe('|');
    expect(readTable('sep=;\na;b\n1;2').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('reading a whole table', () => {
  it('pads short rows to one width', () => {
    expect(readTable('a,b,c\n1\n1,2,3,4')).toMatchObject({
      cols: 4,
      rows: [
        ['a', 'b', 'c', ''],
        ['1', '', '', ''],
        ['1', '2', '3', '4'],
      ],
    });
  });
  it('says so when there is nothing', () => {
    expect(readTable('').error).toBe('That file has nothing in it.');
    expect(readTable('\n\n').error).toBe('That file has nothing in it.');
  });
  it('refuses more than 10,000 rows or 100 columns, and says by how much', () => {
    expect(readTable('a\n'.repeat(10001)).error).toBe(
      'That file has 10,001 rows. A sheet can hold at most 10,000, so nothing was imported.',
    );
    expect(readTable('a\n'.repeat(10000)).error).toBeUndefined();
    expect(readTable(new Array(101).fill('x').join(',')).error).toBe(
      'That file has 101 columns. A sheet can hold at most 100, so nothing was imported.',
    );
    expect(readTable(new Array(100).fill('x').join(',')).error).toBeUndefined();
  });
  it('refuses a cell over 32,767 characters, and names it', () => {
    expect(readTable(`a,b\nc,${'x'.repeat(32768)}`).error).toBe(
      'The cell in row 2, column 2 has more than 32,767 characters, so nothing was imported.',
    );
    expect(readTable(`${'x'.repeat(32767)}`).error).toBeUndefined();
  });
  it('passes on an unclosed quote', () => {
    expect(readTable('a,"b').error).toBe('A quote that opens on line 1 is never closed.');
  });
});

describe('what a field becomes', () => {
  const v = (raw, opts) => readField(raw, opts);
  it('empty and text', () => {
    expect(v('')).toEqual({ value: null, kind: 'empty' });
    expect(v('Panadol')).toEqual({ value: 'Panadol', kind: 'text' });
    expect(v('  padded ')).toEqual({ value: '  padded ', kind: 'text' });
    expect(v(' ')).toEqual({ value: ' ', kind: 'text' });
  });
  it('a field starting with = is text, never a formula', () => {
    expect(v('=1+1')).toEqual({ value: '=1+1', kind: 'text' });
    expect(v('=SUM(A1:A3)', { dates: 'text' }).kind).toBe('text');
  });
  it('plain numbers', () => {
    expect(v('12')).toEqual({ value: 12, kind: 'number' });
    expect(v('-3.5')).toEqual({ value: -3.5, kind: 'number' });
    expect(v('+7')).toEqual({ value: 7, kind: 'number' });
    expect(v('.5')).toEqual({ value: 0.5, kind: 'number' });
    expect(v('7.')).toEqual({ value: 7, kind: 'number' });
    expect(v('0')).toEqual({ value: 0, kind: 'number' });
    expect(v('0.25')).toEqual({ value: 0.25, kind: 'number' });
    expect(v(' 42 ')).toEqual({ value: 42, kind: 'number' });
    expect(Object.is(v('-0').value, 0)).toBe(true);
  });
  it('thousands commas only in the right places', () => {
    expect(v('1,234')).toEqual({ value: 1234, kind: 'number' });
    expect(v('1,234.50')).toEqual({ value: 1234.5, kind: 'number' });
    expect(v('-12,345,678')).toEqual({ value: -12345678, kind: 'number' });
    expect(v('1,23').kind).toBe('text');
    expect(v('12,34,567').kind).toBe('text');
    expect(v('1,2345').kind).toBe('text');
    expect(v('3,5').kind).toBe('text'); // a decimal comma stays text
  });
  it('leading zeros stay text', () => {
    expect(v('007')).toEqual({ value: '007', kind: 'keptZero' });
    expect(v('03001234567')).toEqual({ value: '03001234567', kind: 'keptZero' });
    expect(v('00.5').kind).toBe('keptZero');
    expect(v('0.5').kind).toBe('number');
    expect(v('-007').kind).toBe('keptZero');
  });
  it('12 or more digits in a row stay text (barcodes), 11 do not', () => {
    expect(v('6281001234567')).toEqual({ value: '6281001234567', kind: 'keptLong' });
    expect(v('123456789012')).toEqual({ value: '123456789012', kind: 'keptLong' });
    expect(v('12345678901')).toEqual({ value: 12345678901, kind: 'number' });
    expect(v('1,234,567,890,123').kind).toBe('number'); // written with commas it is plainly a number
  });
  it('more than 15 significant digits stay text', () => {
    expect(v('1234567.89012345').kind).toBe('number'); // 15 digits
    expect(v('1234567.890123456').kind).toBe('keptLong'); // 16 digits
    expect(v('0.1234567890123456').kind).toBe('keptLong');
  });
  it('exponents, percents, currency and brackets stay text', () => {
    for (const raw of ['1E5', '1e-3', '12%', 'Rs 1,200', '$5', '(3)', '1/2', '5kg', 'NaN', 'Infinity', '0x10', '1 2'])
      expect(v(raw, { dates: 'text' }).kind).toBe('text');
  });
  it('true and false are text', () => {
    expect(v('TRUE').kind).toBe('text');
  });
});

describe('dates', () => {
  it('knows the numbers, hand-checked', () => {
    expect(dateSerial(2000, 1, 1)).toBe(36526);
    expect(dateSerial(2026, 1, 1)).toBe(46023);
    expect(dateSerial(2026, 3, 5)).toBe(46086);
    expect(dateSerial(2026, 5, 3)).toBe(46145);
    expect(dateSerial(1901, 1, 1)).toBe(367);
    expect(dateSerial(2024, 2, 29)).toBe(45351);
    expect(dateSerial(2199, 12, 31)).toBe(dateSerial(2199, 12, 30) + 1);
  });
  it('refuses what is not a real date or is out of range', () => {
    expect(dateSerial(2026, 2, 29)).toBeNull();
    expect(dateSerial(2026, 4, 31)).toBeNull();
    expect(dateSerial(2026, 13, 1)).toBeNull();
    expect(dateSerial(2026, 0, 1)).toBeNull();
    expect(dateSerial(2026, 1, 0)).toBeNull();
    expect(dateSerial(1900, 12, 31)).toBeNull();
    expect(dateSerial(2200, 1, 1)).toBeNull();
    expect(dateSerial(2026.5, 1, 1)).toBeNull();
    expect(dateSerial('2026', 1, 1)).toBeNull();
  });
  it('yyyy-mm-dd is read whatever the day/month order', () => {
    expect(readField('2026-03-05', { dates: 'dmy' })).toEqual({ value: 46086, kind: 'date' });
    expect(readField('2026-03-05', { dates: 'mdy' })).toEqual({ value: 46086, kind: 'date' });
    expect(readField('2026-3-5').value).toBe(46086);
  });
  it('day first: 5/3/2026 is the 5th of March, 03/05/2026 is the 3rd of May', () => {
    expect(readField('5/3/2026', { dates: 'dmy' }).value).toBe(46086);
    expect(readField('03/05/2026', { dates: 'dmy' }).value).toBe(46145);
    expect(readField('05-03-2026', { dates: 'dmy' }).value).toBe(46086);
    expect(readField('05.03.2026', { dates: 'dmy' }).value).toBe(46086);
  });
  it('month first: 03/05/2026 is the 5th of March', () => {
    expect(readField('03/05/2026', { dates: 'mdy' }).value).toBe(46086);
    expect(readField('13/01/2026', { dates: 'mdy' }).kind).toBe('text'); // no 13th month
    expect(readField('13/01/2026', { dates: 'dmy' }).value).toBe(46035);
  });
  it('leave as text keeps every date as it was written', () => {
    expect(readField('2026-03-05', { dates: 'text' })).toEqual({ value: '2026-03-05', kind: 'text' });
    expect(readField('5/3/2026', { dates: 'text' }).kind).toBe('text');
  });
  it('a time of day, a two-digit year, mixed separators or a bad date stay text', () => {
    for (const raw of ['2026-03-05 14:30', '5/3/26', '5/3-2026', '31/02/2026', '2026-02-30', '2026/03/05', '5 Mar 2026'])
      expect(readField(raw, { dates: 'dmy' }).kind).toBe('text');
  });
});

describe('what the dialog says it will do', () => {
  const rows = [
    ['Item', 'Qty', 'Barcode', 'Received'],
    ['Panadol', '10', '6281001234567', '05/03/2026'],
    ['Brufen', '1,250', '007', ''],
  ];
  it('counts each kind', () => {
    expect(summarize(rows)).toEqual({ rows: 3, cols: 4, cells: 11, numbers: 2, dates: 1, text: 6, keptZero: 1, keptLong: 1 });
    expect(summarize(rows, { dates: 'text' })).toMatchObject({ dates: 0, text: 7 });
  });
  it('says it in a sentence', () => {
    expect(describeSummary(summarize(rows))).toBe(
      '3 rows × 4 columns; 11 filled cells; 1 date read as dates; 2 numbers kept as text (leading zero or 12+ digits)',
    );
    expect(describeSummary({ rows: 1, cols: 1, cells: 1, numbers: 1, dates: 0, text: 0, keptZero: 0, keptLong: 0 })).toBe(
      '1 row × 1 column; 1 filled cell',
    );
  });
});

describe('names for the new sheet', () => {
  const sheets = [{ name: 'Stock' }, { name: 'Stock 2' }];
  it('comes from the file name', () => {
    expect(suggestImportName([], 'January sales.csv')).toBe('January sales');
    expect(suggestImportName([], 'a.b.csv')).toBe('a.b');
    expect(suggestImportName([], '')).toBe('Imported');
    expect(suggestImportName([], '.csv')).toBe('Imported');
    expect(suggestImportName([], undefined)).toBe('Imported');
  });
  it('takes the next free number, ignoring capitals', () => {
    expect(suggestImportName(sheets, 'stock.csv')).toBe('stock 3');
    expect(suggestImportName([{ name: 'january sales' }], 'January sales.csv')).toBe('January sales 2');
  });
  it('is kept to 31 characters, numbers included', () => {
    const long = `${'x'.repeat(40)}.csv`;
    expect(suggestImportName([], long)).toBe('x'.repeat(31));
    expect(suggestImportName([{ name: 'x'.repeat(31) }], long)).toBe(`${'x'.repeat(29)} 2`);
  });
});

// A workbook with one sheet; the plan is applied to it so the real rules judge the plan.
const SHEET = '0a000000-0000-4000-8000-0000000000c1';
function base() {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  return wb;
}
const cellOf = (wb, sheetId, r, c) => findSheet(wb, sheetId).cells.get(`${r}:${c}`);

describe('the import plan', () => {
  it('makes a new sheet with the cells in it', () => {
    const wb = base();
    const rows = [
      ['Item', 'Qty', 'Received'],
      ['Panadol', '10', '05/03/2026'],
      ['Brufen', '007', ''],
    ];
    const plan = planImport(wb, rows, { name: 'January', dates: 'dmy', baseSeq: wb.head_seq });
    expect(plan.ok).toBe(true);
    expect(plan.ops.map((o) => o.operation_type)).toEqual(['add_sheet', 'set_styles', 'set_cells']);
    applyOps(wb, plan.ops);
    const sh = findSheet(wb, plan.sheetId);
    expect(sh.name).toBe('January');
    expect(liveSheets(wb)).toHaveLength(2);
    expect(cellOf(wb, plan.sheetId, 1, 1).value).toBe('Item');
    expect(cellOf(wb, plan.sheetId, 2, 2).value).toBe(10);
    expect(cellOf(wb, plan.sheetId, 3, 2).value).toBe('007');
    expect(cellOf(wb, plan.sheetId, 2, 3)).toMatchObject({ value: 46086, style_id: 1 });
    expect(cellOf(wb, plan.sheetId, 3, 3)).toBeUndefined(); // an empty field makes no cell
    expect(sh.styles.get(1)).toEqual({ numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } });
    expect(plan.summary).toMatchObject({ rows: 3, cols: 3, cells: 8, dates: 1, keptZero: 1 });
  });
  it('adds no date format when no date is read', () => {
    const wb = base();
    const plan = planImport(wb, [['5/3/2026']], { name: 'x', dates: 'text', baseSeq: wb.head_seq });
    expect(plan.ops.map((o) => o.operation_type)).toEqual(['add_sheet', 'set_cells']);
    applyOps(wb, plan.ops);
    expect(cellOf(wb, plan.sheetId, 1, 1).value).toBe('5/3/2026');
  });
  it('adds rows and columns beyond the first 100 × 26, with ids from 1000', () => {
    const wb = base();
    const rows = Array.from({ length: 1205 }, (_, r) =>
      Array.from({ length: 30 }, (__, c) => (r === 1204 || c === 29 ? `r${r + 1}c${c + 1}` : '')),
    );
    const plan = planImport(wb, rows, { name: 'Big', dates: 'dmy', baseSeq: wb.head_seq });
    expect(plan.ok).toBe(true);
    const types = plan.ops.map((o) => o.operation_type);
    expect(types.filter((t) => t === 'insert_rows')).toHaveLength(2); // 1,105 more rows: 1,000 then 105
    expect(types.filter((t) => t === 'insert_cols')).toHaveLength(1);
    expect(plan.ops.find((o) => o.operation_type === 'insert_rows').payload).toMatchObject({ after: 100 });
    applyOps(wb, plan.ops);
    const sh = findSheet(wb, plan.sheetId);
    expect(sh.row_order).toHaveLength(1205);
    expect(sh.col_order).toHaveLength(30);
    // positions 0 to 99 are ids 1 to 100, then 1000 and up; columns 0 to 25 are ids 1 to 26, then 1000 and up
    expect(sh.row_order.slice(98, 102)).toEqual([99, 100, 1000, 1001]);
    expect(sh.col_order.slice(24, 29)).toEqual([25, 26, 1000, 1001, 1002]);
    expect(cellOf(wb, plan.sheetId, 2104, 1003).value).toBe('r1205c30'); // last row, last column
    expect(cellOf(wb, plan.sheetId, 2104, 1).value).toBe('r1205c1');
    expect(cellOf(wb, plan.sheetId, 100, 1003).value).toBe('r100c30'); // the last row of the first grid
    expect(cellOf(wb, plan.sheetId, 1000, 1003).value).toBe('r101c30'); // the first added row
    expect(cellOf(wb, plan.sheetId, 100, 1000)).toBeUndefined();
    expect(sh.filled).toBe(1234); // the last column in 1,205 rows, and the other 29 cells of the last row
  });
  it('splits the cells into operations of 2,000', () => {
    const wb = base();
    const rows = Array.from({ length: 100 }, (_, r) => Array.from({ length: 45 }, (__, c) => `v${r}_${c}`)); // 4,500 cells
    const plan = planImport(wb, rows, { name: 'Wide', baseSeq: wb.head_seq });
    const sizes = plan.ops.filter((o) => o.operation_type === 'set_cells').map((o) => o.payload.cells.length);
    expect(sizes).toEqual([CELLS_PER_OPERATION, CELLS_PER_OPERATION, 500]);
    applyOps(wb, plan.ops);
    expect(findSheet(wb, plan.sheetId).filled).toBe(4500);
  });
  it('refuses a bad name with the reason, and makes no operation', () => {
    const wb = base();
    expect(planImport(wb, [['a']], { name: '', baseSeq: 1 })).toEqual({ ok: false, error: 'A sheet needs a name.' });
    expect(planImport(wb, [['a']], { name: 'stock', baseSeq: 1 })).toEqual({ ok: false, error: 'Another sheet already has that name.' });
    expect(planImport(wb, [['a']], { name: 'x'.repeat(32), baseSeq: 1 }).ok).toBe(false);
    expect(planImport(wb, [['a']], { name: ' Trimmed ', baseSeq: 1 })).toMatchObject({ ok: true, name: 'Trimmed' });
  });
  it('refuses a 21st sheet', () => {
    const wb = createWorkbook();
    for (let i = 0; i < 20; i += 1)
      applyOps(wb, [buildOp('add_sheet', { sheet_id: `0a000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `S${i}` })]);
    expect(planImport(wb, [['a']], { name: 'More', baseSeq: wb.head_seq })).toEqual({
      ok: false,
      error: 'A workbook can have at most 20 sheets. Delete one first.',
    });
  });
  it('refuses when the workbook would pass 50,000 filled cells, and says how much room is left', () => {
    const wb = base();
    const sh = findSheet(wb, SHEET);
    sh.filled = 49990;
    const rows = [Array.from({ length: 11 }, (_, i) => `v${i}`)];
    expect(planImport(wb, rows, { name: 'More', baseSeq: 1 })).toEqual({
      ok: false,
      error:
        'This would put 50,001 filled cells in the workbook. The most it can hold is 50,000 (room for 10 more), so nothing was imported.',
    });
    expect(planImport(wb, [rows[0].slice(0, 10)], { name: 'More', baseSeq: 1 }).ok).toBe(true);
  });
});

describe('plain numbers in a file', () => {
  it('are written in full', () => {
    expect(plainNumber(12)).toBe('12');
    expect(plainNumber(85.5)).toBe('85.5');
    expect(plainNumber(-3)).toBe('-3');
    expect(plainNumber(1e-7)).toBe('0.0000001');
    expect(plainNumber(1.5e21)).toBe('1500000000000000000000');
    expect(plainNumber(NaN)).toBe('');
    expect(plainNumber(Infinity)).toBe('');
  });
});

describe('export', () => {
  function sheetWith(cells, styles = []) {
    const wb = base();
    if (styles.length) applyOps(wb, [buildOp('set_styles', { sheet_id: SHEET, styles })]);
    applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
    return findSheet(wb, SHEET);
  }
  const calcOf = (s) => createSheetCalc(s);
  it('writes the used part of the sheet, from A1', () => {
    const s = sheetWith([
      { r: 1, c: 1, value: 'Item' },
      { r: 1, c: 2, value: 'Qty' },
      { r: 3, c: 2, value: 12 },
    ]);
    expect(exportTable(s, calcOf(s))).toMatchObject({
      ok: true,
      rows: 3,
      cols: 2,
      table: [
        ['Item', 'Qty'],
        ['', ''],
        ['', '12'],
      ],
    });
  });
  it('an empty sheet says so', () => {
    const empty = findSheet(base(), SHEET);
    expect(exportTable(empty, null)).toEqual({ ok: false, error: 'This sheet has nothing in it to export.' });
  });
  it('a formula is written as its result, an error as its text', () => {
    const s = sheetWith([
      { r: 1, c: 1, value: 10 },
      { r: 1, c: 2, value: 4 },
      { r: 1, c: 3, formula: '=A1*B1' },
      { r: 1, c: 4, formula: '=A1/0' },
      { r: 1, c: 5, formula: '=A1>B1' },
      { r: 1, c: 6, formula: '=IF(A1>99,1,"")' },
    ]);
    expect(exportTable(s, calcOf(s)).table).toEqual([['10', '4', '40', '#DIV/0!', 'TRUE', '']]);
  });
  it('a formatted number is written as it is shown, an unformatted one in full', () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 46086, style_id: 1 },
        { r: 1, c: 2, value: 1200, style_id: 2 },
        { r: 1, c: 3, value: 0.0000001 },
        { r: 1, c: 4, value: 6281001234567 },
        { r: 1, c: 5, value: 85.5, style_id: 3 },
      ],
      [
        { style_id: 1, style: { numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } } },
        { style_id: 2, style: { numfmt: { type: 'currency', currency: 'PKR', decimals: 2 } } },
        { style_id: 3, style: { weight: 'bold' } },
      ],
    );
    expect(exportTable(s, calcOf(s)).table).toEqual([['05/03/2026', 'PKR 1,200.00', '0.0000001', '6281001234567', '85.5']]);
  });
  it('text and barcodes come out exactly; the shared writer guards formulas and quotes', () => {
    const s = sheetWith([
      { r: 1, c: 1, value: '007' },
      { r: 1, c: 2, value: '=1+1' },
      { r: 1, c: 3, value: 'a "b", c' },
      { r: 1, c: 4, value: -5 },
      { r: 1, c: 5, value: 'دوا' },
      { r: 1, c: 6, value: true },
    ]);
    const out = exportTable(s, calcOf(s));
    expect(out.table).toEqual([['007', '=1+1', 'a "b", c', '-5', 'دوا', 'TRUE']]);
    expect(toCsv(out.table)).toBe('\ufeff007,\'=1+1,"a ""b"", c",-5,دوا,TRUE\r\n');
  });
  it('writes just the selection when there is one', () => {
    const s = sheetWith([
      { r: 1, c: 1, value: 'a' },
      { r: 1, c: 2, value: 'b' },
      { r: 2, c: 1, value: 'c' },
      { r: 2, c: 2, value: 'd' },
    ]);
    const range = { rowIds: [2], colIds: [2, 1] };
    expect(exportTable(s, null, { range })).toMatchObject({ ok: true, rows: 1, cols: 2, table: [['d', 'c']] });
  });
  it('leaves out the rows a filter hides, and says how many', () => {
    const s = sheetWith([
      { r: 1, c: 1, value: 'h' },
      { r: 2, c: 1, value: 'x' },
      { r: 3, c: 1, value: 'y' },
    ]);
    const out = exportTable(s, null, { hidden: new Set([2]) });
    expect(out).toMatchObject({ ok: true, rows: 2, left: 1, table: [['h'], ['y']] });
    expect(exportTable(s, null, { range: { rowIds: [2], colIds: [1] }, hidden: new Set([2]) })).toEqual({
      ok: false,
      error: 'Every row there is hidden by the filter.',
    });
  });
  it('ignores cells that are only a format or a cleared marker', () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 'a' },
        { r: 5, c: 5, value: null, style_id: 1 },
      ],
      [{ style_id: 1, style: { weight: 'bold' } }],
    );
    expect(exportTable(s, null)).toMatchObject({ rows: 1, cols: 1 });
  });
});

describe('the file name', () => {
  it('joins workbook and sheet and removes what a file system dislikes', () => {
    expect(exportFileName('Stock take', 'January')).toBe('Stock take - January.csv');
    expect(exportFileName('A/B: "x"', 'C*D?')).toBe('A B x - C D.csv');
    expect(exportFileName('', '')).toBe('Sheet.csv');
    expect(exportFileName('Only', '')).toBe('Only.csv');
    expect(exportFileName(null, 'Tab')).toBe('Tab.csv');
    expect(exportFileName('x'.repeat(150), '').length).toBe(104);
  });
});
