// Typed and pasted dates become date numbers (docs/superpowers/plans/2026-12-23-workspace-typed-dates.md).
import { describe, expect, it } from 'vitest';
import { buildCellEdit, editState, parseCellInput } from '../../js/modules/workspace/domain/cellInput.js';
import { readDateText } from '../../js/modules/workspace/domain/formulas/serial.js';

describe('readDateText', () => {
  it('reads day-first and yyyy-mm-dd dates, spaces around ignored', () => {
    for (const t of ['05/03/2026', '5/3/2026', '05-03-2026', '5.3.2026', '2026-03-05', '2026-3-5', ' 05/03/2026 '])
      expect(readDateText(t), t).toBe(46086);
    expect(readDateText('01/01/1901')).toBe(367);
    expect(readDateText('31/12/2199')).toBe(109574);
  });
  it('gives null for everything else', () => {
    for (const t of [
      '31/02/2026',
      '29/02/2027',
      '5/3/26',
      '31/12',
      '05/03-2026',
      '2026/03/05',
      '05/03/2026 10:00',
      '31/12/1900',
      '01/01/2200',
      '46086',
      '00123',
      '',
      'abc',
    ])
      expect(readDateText(t), t).toBeNull();
  });
});

const DMY = { numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } };
const sheetWith = (cell, styles = []) => ({
  id: '0a000000-0000-4000-8000-0000000000e1',
  cells: new Map(cell ? [['1:1', { r: 1, c: 1, formula: null, style_id: null, value: null, ...cell }]] : []),
  styles: new Map(styles),
});
const edit = (sheet, text) => [buildCellEdit(sheet, 1, 1, parseCellInput(text), 0)].flat();
const written = (ops) => ops.find((o) => o.operation_type === 'set_cells').payload.cells[0];
const newStyles = (ops) => ops.filter((o) => o.operation_type === 'set_styles').flatMap((o) => o.payload.styles);

describe('typing a date', () => {
  it('is a date number', () => {
    expect(parseCellInput('05/03/2026')).toEqual({ kind: 'value', value: 46086, date: true });
    expect(parseCellInput('2026-03-05')).toEqual({ kind: 'value', value: 46086, date: true });
  });
  it('everything else stays text', () => {
    for (const t of ['31/02/2026', '5/3/26', '31/12', '05/03/2026 10:00', '00123'])
      expect(parseCellInput(t), t).toEqual({ kind: 'value', value: t });
    expect(parseCellInput("'05/03/2026")).toEqual({ kind: 'value', value: '05/03/2026' });
  });

  it('gives a plain cell the date format, adding the style first', () => {
    const ops = edit(sheetWith(null), '05/03/2026');
    expect(ops.map((o) => o.operation_type)).toEqual(['set_styles', 'set_cells']);
    expect(newStyles(ops)).toEqual([{ style_id: 1, style: DMY }]);
    expect(written(ops)).toMatchObject({ value: 46086, style_id: 1 });
  });
  it('keeps the other formatting of the cell', () => {
    const ops = edit(sheetWith({ style_id: 3 }, [[3, { bold: true }]]), '05/03/2026');
    expect(newStyles(ops)).toEqual([{ style_id: 4, style: { bold: true, ...DMY } }]);
    expect(written(ops).style_id).toBe(4);
  });
  it('keeps a date format already there', () => {
    const iso = { numfmt: { type: 'date', pattern: 'yyyy-mm-dd' } };
    const ops = edit(sheetWith({ style_id: 2 }, [[2, iso]]), '05/03/2026');
    expect(ops).toHaveLength(1);
    expect(written(ops).style_id).toBe(2);
  });
  it('replaces another number format, and reuses a matching style', () => {
    const money = { numfmt: { type: 'currency', currency: 'PKR' } };
    const ops = edit(
      sheetWith({ style_id: 2 }, [
        [2, money],
        [5, DMY],
      ]),
      '05/03/2026',
    );
    expect(ops).toHaveLength(1);
    expect(written(ops).style_id).toBe(5);
  });
  it('refuses, and says why, when the sheet cannot take another format', () => {
    const full = Array.from({ length: 500 }, (_, i) => [i + 1, { size: 8, color: `#${String(i).padStart(6, '0')}` }]);
    expect(() => edit(sheetWith(null, full), '05/03/2026')).toThrow(/500 different formats/);
  });
});

describe('editing a date cell', () => {
  it('shows dd/mm/yyyy, whatever the date format shows', () => {
    for (const pattern of ['dd/mm/yyyy', 'yyyy-mm-dd', 'dd mmm yyyy'])
      expect(editState({ value: 46086 }, { numfmt: { type: 'date', pattern } })).toEqual({ text: '05/03/2026', editable: true });
  });
  it('shows a number with a time of day, outside the date range, or without a date format, as a number', () => {
    expect(editState({ value: 46086.5 }, DMY).text).toBe('46086.5');
    expect(editState({ value: 5 }, DMY).text).toBe('5');
    expect(editState({ value: 46086 }, {}).text).toBe('46086');
    expect(editState({ value: 46086 }).text).toBe('46086');
  });
  it('an old text date keeps an apostrophe, so saving it unchanged leaves it text', () => {
    const { text } = editState({ value: '05/03/2026' }, {});
    expect(text).toBe("'05/03/2026");
    expect(parseCellInput(text)).toEqual({ kind: 'value', value: '05/03/2026' });
  });
  it('saving unchanged writes the same cell', () => {
    const sheet = sheetWith({ value: 46086, style_id: 2 }, [[2, DMY]]);
    const ops = edit(sheet, editState(sheet.cells.get('1:1'), DMY).text);
    expect(ops).toHaveLength(1);
    expect(written(ops)).toEqual({ r: 1, c: 1, value: 46086, style_id: 2 });
  });
});
