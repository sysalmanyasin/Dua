// Files made by a program that is NOT ours (Python's openpyxl 3.1.5), kept in tests/fixtures: the reader is checked against someone else's
// writer, not only against our own. Made with: Stock (text, numbers, dates, booleans, formulas, a merged cell, bold and a fill),
// Hidden (a hidden sheet) and Times (a time-only format, a plain fraction, an ISO date format). The 1904 file has one date.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readXlsx } from '../../js/modules/workspace/domain/xlsxRead.js';

const file = (name) => new Uint8Array(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));

describe('a workbook written by another program', () => {
  it('lists the worksheets, hidden ones marked, and offers the first visible one with data', async () => {
    const out = await readXlsx(file('workspace-openpyxl.xlsx'));
    expect(out.ok).toBe(true);
    expect(out.sheets.map((s) => [s.name, s.hidden])).toEqual([
      ['Stock', false],
      ['Hidden', true],
      ['Times', false],
    ]);
    expect(out.first).toBe(0);
  });

  it('reads text, numbers, dates, booleans and entities as they are', async () => {
    const { sheets } = await readXlsx(file('workspace-openpyxl.xlsx'));
    const rows = sheets[0].rows;
    expect(rows[0].map((f) => f.value)).toEqual(['Item', 'Qty', 'Received', 'Total', 'Active', 'Note']);
    expect(rows[1][0]).toEqual({ value: 'Panadol', kind: 'text' });
    expect(rows[1][1]).toEqual({ value: 10, kind: 'number' });
    expect(rows[1][2]).toEqual({ value: 46086, kind: 'date' }); // 5 March 2026
    expect(rows[1][4]).toEqual({ value: 'TRUE', kind: 'text' });
    expect(rows[1][5]).toEqual({ value: 'rich & <ok>', kind: 'text' });
    expect(rows[2][0]).toEqual({ value: '007', kind: 'text' }); // text in the file stays text
    expect(rows[2][1]).toEqual({ value: '6281001234567', kind: 'text' }); // a barcode stored as text
    expect(rows[2][2].kind).toBe('date');
    expect(rows[2][2].value).toBeCloseTo(46087 + 14.5 / 24, 6); // the time of day is kept in the number
    expect(rows[2][4]).toEqual({ value: 'FALSE', kind: 'text' });
    expect(rows[3][1]).toEqual({ value: 1234.5, kind: 'number' });
    expect(rows[3][2]).toEqual({ value: 36525, kind: 'date' }); // 31 December 1999
    expect(rows[3][5]).toEqual({ value: 'دوا', kind: 'text' });
    expect(rows[5][0]).toEqual({ value: 'merged', kind: 'text' }); // the value of a merged cell is kept; the merge is not
  });

  it('turns formulas into nothing when the file stored no result, and counts them', async () => {
    const { sheets } = await readXlsx(file('workspace-openpyxl.xlsx'));
    expect(sheets[0]).toMatchObject({ formulas: 3, noResult: 3 }); // =B2*5, =SUM(B2:B3) and =1+1 (openpyxl stores no results)
    expect(sheets[0].rows[1][3].kind).toBe('empty');
    expect(sheets[0].rows[3][0].kind).toBe('empty'); // the text "=1+1" was written as a formula by openpyxl, so there is no value
  });

  it('a time-only format stays a number; a plain fraction too; an ISO date format is a date', async () => {
    const { sheets } = await readXlsx(file('workspace-openpyxl.xlsx'));
    const times = sheets[2].rows;
    expect(times[0][0].kind).toBe('number');
    expect(times[0][0].value).toBeCloseTo(13.75 / 24, 8);
    expect(times[1][0]).toEqual({ value: 0.5, kind: 'number' });
    expect(times[2][0]).toEqual({ value: 46023, kind: 'date' }); // 1 January 2026
  });

  it('a file in the 1904 date system gives the same dates', async () => {
    const out = await readXlsx(file('workspace-openpyxl-1904.xlsx'));
    expect(out.sheets[0].rows[0][0]).toEqual({ value: 46086, kind: 'date' });
  });
});

// The same workbook after LibreOffice opened and saved it (another writer again; it stores the result of every formula).
describe('a workbook saved by LibreOffice', () => {
  it('gives the stored results of formulas, and the same dates and text', async () => {
    const out = await readXlsx(file('workspace-libreoffice.xlsx'));
    expect(out.ok).toBe(true);
    const stock = out.sheets[0];
    expect(stock).toMatchObject({ name: 'Stock', formulas: 5, noResult: 0 }); // LibreOffice also writes the two booleans as =TRUE() and =FALSE()
    expect(stock.rows[1].map((f) => [f.kind, f.value])).toEqual([
      ['text', 'Panadol'],
      ['number', 10],
      ['date', 46086],
      ['number', 50],
      ['text', 'TRUE'],
      ['text', 'rich & <ok>'],
    ]);
    expect(stock.rows[2][3]).toEqual({ value: 10, kind: 'number' }); // =SUM(B2:B3): only the number counts
    expect(stock.rows[3][0]).toEqual({ value: 2, kind: 'number' }); // =1+1
    expect(stock.rows[2][0]).toEqual({ value: '007', kind: 'text' });
    expect(out.sheets[1]).toMatchObject({ name: 'Hidden', hidden: true });
    expect(out.sheets[2].rows[2][0]).toEqual({ value: 46023, kind: 'date' });
  });
});
