import { describe, expect, it } from 'vitest';
import { createEngine } from '../../js/modules/workspace/domain/formulas/engine.js';
import { parseFormula } from '../../js/modules/workspace/domain/formulas/parser.js';
import { deleteAxis, insertAxis } from '../../js/modules/workspace/domain/toolbarOps.js';
import { deleteOps, renameOps } from '../../js/modules/workspace/domain/sheetManage.js';
import { createSheetCalc, linkSheets } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';
import {
  renameSheetRefs,
  rewriteForDelete,
  rewriteForInsert,
  translateFormula,
} from '../../js/modules/workspace/domain/formulas/rewrite.js';

const cell = (row, col, v) =>
  typeof v === 'string' && v.startsWith('=') ? { row, col, value: null, formula: v } : { row, col, value: v, formula: null };
const book = (one, two, name = 'Stock List') =>
  createEngine({
    sheets: [
      { name: 'Sheet1', rows: 20, cols: 10, cells: one },
      { name, rows: 5, cols: 5, cells: two },
    ],
  });

describe('parsing references to another sheet', () => {
  it('reads plain and quoted names', () => {
    expect(parseFormula('=Sheet2!A1').ast).toMatchObject({ t: 'ref', sheet: 'Sheet2', row: 0, col: 0 });
    expect(parseFormula("='Ali''s list'!A1:B2").ast).toMatchObject({ t: 'range', sheet: "Ali's list" });
  });
  it('refuses a sheet name with no cell after it', () => {
    for (const f of ['=Sheet2!', '=Sheet2!SUM(A1)', '=Sheet2!A1:Sheet2!B2', "='Open!A1"]) expect(parseFormula(f).ok).toBe(false);
  });
});

describe('calculating across sheets', () => {
  it('reads cells and ranges, ignoring capitals in the name', () => {
    const e = book([cell(0, 0, "='stock list'!A1+SUM('Stock List'!A1:A2)")], [cell(0, 0, 2), cell(1, 0, 3)]);
    expect(e.get(0, 0)).toBe(7);
  });
  it('gives #REF! #NAME? for a missing sheet and #REF! for a cell outside one', () => {
    const e = book([cell(0, 0, '=Nope!A1'), cell(1, 0, "='Stock List'!F1")], []);
    expect(e.get(0, 0)).toEqual({ error: '#NAME?' });
    expect(e.get(1, 0)).toEqual({ error: '#REF!' });
  });
  it('a plain reference means the sheet the formula is on', () => {
    const e = book([cell(0, 0, "='Stock List'!B1")], [cell(0, 0, 5), cell(0, 1, '=A1*2')]);
    expect(e.get(0, 0)).toBe(10);
  });
  it('recalculates and reports changes across sheets', () => {
    const e = book([cell(0, 0, "=SUM('Stock List'!A1:A3)")], [cell(0, 0, 1)]);
    const changed = e.update([{ sheet: 1, row: 1, col: 0, value: 4, formula: null }]);
    expect(e.get(0, 0)).toBe(5);
    expect(changed).toContainEqual({ sheet: 0, row: 0, col: 0 });
  });
  it('finds a circle that runs through two sheets', () => {
    const e = book([cell(0, 0, "='Stock List'!A1")], [cell(0, 0, '=Sheet1!A1')]);
    expect(e.get(0, 0)).toEqual({ error: '#CIRC!' });
    expect(e.get(0, 0, 1)).toEqual({ error: '#CIRC!' });
  });
  it('SUMIF takes its sum window from the sheet it names', () => {
    const e = book([cell(0, 0, "=SUMIF('Stock List'!A1:A2,\">0\",'Stock List'!B1)")], [cell(0, 0, 1), cell(1, 0, 1)]);
    e.update([{ sheet: 1, row: 1, col: 1, value: 9, formula: null }]);
    expect(e.get(0, 0)).toBe(9);
  });
});

describe('rewriting', () => {
  const f = '=A1+Data!A1+Other!A1';
  it('insert changes only references to the changed sheet', () => {
    expect(rewriteForInsert(f, 'row', 0, 1)).toBe('=A2+Data!A1+Other!A1');
    expect(rewriteForInsert(f, 'row', 0, 1, { sheet: 'data', own: false })).toBe('=A1+Data!A2+Other!A1');
    expect(rewriteForInsert(f, 'row', 0, 1, { sheet: 'Data', own: true })).toBe('=A2+Data!A2+Other!A1');
  });
  it('a deleted cell leaves a formula that still parses', () => {
    const out = rewriteForDelete('=Data!A1+Data!B2:B3', 'row', [0, 1, 2], { sheet: 'Data', own: false });
    expect(out).toBe('=#REF!+#REF!');
    expect(parseFormula(out).ok).toBe(true);
  });
  it('copying keeps the sheet name and moves the cell', () => {
    expect(translateFormula("='My list'!A1+B$1", 1, 1)).toBe("='My list'!B2+C$1");
  });
  it('rename follows the sheet and quotes when needed; delete gives #REF!', () => {
    expect(renameSheetRefs('=Data!A1&"Data!A1"', 'data', 'New data')).toBe('=\'New data\'!A1&"Data!A1"');
    expect(renameSheetRefs("='New data'!A1:B2", 'New data', 'Stock')).toBe('=Stock!A1:B2');
    expect(renameSheetRefs('=Data!A1+1', 'Data', null)).toBe('=#REF!+1');
  });
});

describe('the screen calculates with the other sheets', () => {
  const sheet = (id, name, value, formula = null) => ({
    id,
    name,
    row_order: ['r1'],
    col_order: ['c1'],
    cells: new Map([['k', { r: 'r1', c: 'c1', value, formula }]]),
  });
  it('reads a value from another sheet of the workbook', () => {
    const data = sheet('b', 'Data', 4);
    const main = sheet('a', 'Main', null, '=Data!A1*2');
    expect(createSheetCalc(main, { sheets: [data, main] }).get('r1', 'c1')).toBe(8);
  });
  it('gives #NAME? when the sheet is not there', () => {
    const main = sheet('a', 'Main', null, '=Gone!A1');
    expect(createSheetCalc(main).get('r1', 'c1')).toEqual({ error: '#NAME?' });
  });
});

describe('changes on one sheet follow into the others', () => {
  const sheet = (id, name, formula) => ({
    id,
    name,
    row_order: [1, 2, 3],
    col_order: [1, 2],
    cells: new Map(formula ? [['1:1', { r: 1, c: 1, value: null, formula }]] : [['1:1', { r: 1, c: 1, value: 1, formula: null }]]),
  });
  const setup = () => {
    const data = sheet('d', 'Data');
    const main = sheet('m', 'Main', '=Data!A2');
    linkSheets([data, main]);
    return { data, main };
  };
  const written = (ops) => ops.filter((o) => o.operation_type === 'set_cells').map((o) => [o.payload.sheet_id, o.payload.cells[0].formula]);

  it('insert, delete and cut', () => {
    const { data } = setup();
    expect(written(insertAxis(data, 'row', 0, 1, 'before', 5, 2000).ops)).toEqual([['m', '=Data!A3']]);
    expect(written(deleteAxis(data, 'row', [1], 5).ops)).toEqual([['m', '=#REF!']]);
  });
  it('rename and delete of a sheet', () => {
    const { data, main } = setup();
    const renamed = renameOps([data, main], 'd', 'Stock', 5);
    expect(renamed[0].operation_type).toBe('rename_sheet');
    expect(written(renamed)).toEqual([['m', '=Stock!A2']]);
    expect(written(deleteOps([data, main], 'd', 5))).toEqual([['m', '=#REF!']]);
  });
  it('the other tools see the workbook without being told', () => {
    const { main } = setup();
    expect(createSheetCalc(main).get(1, 1)).toBe(0); // Data!A2 is empty: 0, not #NAME?
  });
});
