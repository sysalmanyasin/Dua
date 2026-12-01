import { describe, expect, it } from 'vitest';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';
import { applyOps, buildOp, createWorkbook, findLiveSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import {
  applyPatch,
  bordersFor,
  canonicalStyle,
  clearAll,
  clearContents,
  clearFormats,
  deleteAxis,
  formatPatch,
  freezeAxes,
  insertAxis,
  MAX_FORMAT_CELLS,
  resizeAxis,
} from '../../js/modules/workspace/domain/toolbarOps.js';

const SHEET = '0a000000-0000-4000-8000-0000000000b1';
const sheetOf = (wb) => findLiveSheet(wb, SHEET);

// A1=1  A2=2  A3 =SUM(A1:A2)  B1 =A1*2  A4 =A3+A2  C5 =A3+1  D1 =SUM(A1:A4)  (row and column ids are 1-based: A1 is r1 c1)
function book() {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  applyOps(wb, [
    buildOp('set_cells', {
      sheet_id: SHEET,
      base_seq: wb.head_seq,
      cells: [
        { r: 1, c: 1, value: 1 },
        { r: 2, c: 1, value: 2 },
        { r: 3, c: 1, formula: '=SUM(A1:A2)' },
        { r: 1, c: 2, formula: '=A1*2' },
        { r: 4, c: 1, formula: '=A3+A2' },
        { r: 5, c: 3, formula: '=A3+1' },
        { r: 1, c: 4, formula: '=SUM(A1:A4)' },
      ],
    }),
  ]);
  return wb;
}

// Plans are applied the way the sender does: one batch, in order.
function run(wb, plan) {
  expect(plan.ok, plan.error).toBe(true);
  if (plan.ops.length === 0) return [];
  const res = applyOps(wb, plan.ops);
  return res.results;
}
const allApplied = (results) => results.every((r) => r.status === 'applied');
const values = (wb) => {
  const sheet = sheetOf(wb);
  const calc = createSheetCalc(sheet);
  const out = {};
  for (const c of sheet.cells.values()) if (c.formula !== null || c.value !== null) out[`${c.r}:${c.c}`] = calc.get(c.r, c.c);
  return out;
};
const formulas = (wb) =>
  Object.fromEntries([...sheetOf(wb).cells.values()].filter((c) => c.formula).map((c) => [`${c.r}:${c.c}`, c.formula]));
const SEED = 5000;

describe('inserting rows and columns', () => {
  it('keeps every formula pointing at the same cells: the value of every cell is unchanged', () => {
    const cases = [
      ['row', 0, 1, 'before'],
      ['row', 1, 1, 'before'],
      ['row', 1, 3, 'before'],
      ['row', 2, 1, 'after'],
      ['row', 3, 2, 'after'],
      ['row', 99, 1, 'after'],
      ['col', 0, 1, 'before'],
      ['col', 1, 2, 'after'],
      ['col', 3, 1, 'before'],
      ['col', 25, 1, 'after'],
    ];
    for (const [axis, index, count, where] of cases) {
      const wb = book();
      const before = values(wb);
      const results = run(wb, insertAxis(sheetOf(wb), axis, index, count, where, wb.head_seq, SEED));
      expect(allApplied(results), JSON.stringify([axis, index, count, where, results])).toBe(true);
      expect(values(wb), JSON.stringify([axis, index, count, where])).toEqual(before);
    }
  });

  it('puts the new rows where they were asked for, empty, and grows a range that spans the point', () => {
    const wb = book();
    run(wb, insertAxis(sheetOf(wb), 'row', 1, 2, 'before', wb.head_seq, SEED)); // two rows in front of row 2
    const sheet = sheetOf(wb);
    expect(sheet.row_order.slice(0, 5)).toEqual([1, SEED, SEED + 1, 2, 3]);
    expect(sheet.row_order).toHaveLength(102);
    expect(formulas(wb)['3:1']).toBe('=SUM(A1:A4)'); // A1:A2 spanned the insertion point and grew
    expect(formulas(wb)['1:4']).toBe('=SUM(A1:A6)');
  });

  it('after the last selected row means behind it', () => {
    const wb = book();
    run(wb, insertAxis(sheetOf(wb), 'row', 1, 1, 'after', wb.head_seq, SEED));
    expect(sheetOf(wb).row_order.slice(0, 4)).toEqual([1, 2, SEED, 3]);
  });

  it('inserting at the very top and the very end works', () => {
    const wb = book();
    run(wb, insertAxis(sheetOf(wb), 'col', 0, 1, 'before', wb.head_seq, SEED));
    expect(sheetOf(wb).col_order[0]).toBe(SEED);
    run(wb, insertAxis(sheetOf(wb), 'col', 26, 1, 'after', wb.head_seq, SEED)); // the 27th now exists
    expect(sheetOf(wb).col_order.at(-1)).toBeGreaterThan(SEED);
  });

  it('hands out ids above everything the browser knows, and above the seed', () => {
    const wb = book();
    const a = insertAxis(sheetOf(wb), 'row', 0, 3, 'before', wb.head_seq, 0);
    expect(a.ids).toEqual([1000, 1001, 1002]);
    run(wb, a);
    const b = insertAxis(sheetOf(wb), 'row', 0, 2, 'before', wb.head_seq, 0);
    expect(b.ids).toEqual([1003, 1004]);
    expect(insertAxis(sheetOf(wb), 'row', 0, 1, 'before', wb.head_seq, 900000).ids).toEqual([900000]);
  });

  it('says no early, in words', () => {
    const wb = book();
    const s = sheetOf(wb);
    expect(insertAxis(s, 'row', 0, 0, 'before', 3, SEED).error).toMatch(/how many/);
    expect(insertAxis(s, 'row', 0, 1001, 'before', 3, SEED).error).toMatch(/at most 1000/);
    expect(insertAxis(s, 'row', 500, 1, 'before', 3, SEED).error).toMatch(/not on the sheet/);
    expect(insertAxis(s, 'col', 0, 75, 'before', 3, SEED).error).toMatch(/at most 100 cols/);
    expect(insertAxis(s, 'row', 0, 1, 'before', 3, SEED).ok).toBe(true);
  });

  it('a plan built from a copy older than the last structure change is refused by the guard (and changes nothing)', () => {
    const wb = book();
    const oldBase = wb.head_seq;
    run(wb, insertAxis(sheetOf(wb), 'row', 0, 1, 'before', wb.head_seq, SEED));
    const stale = insertAxis(sheetOf(wb), 'row', 0, 1, 'before', oldBase, SEED + 10);
    const res = applyOps(wb, stale.ops).results;
    expect(res[0].status).toBe('conflict');
    expect(sheetOf(wb).row_order).toHaveLength(101);
  });
});

describe('deleting rows and columns', () => {
  it('formulas that point at a deleted row become #REF!, and everything else keeps its value', () => {
    const wb = book();
    const before = values(wb);
    run(wb, deleteAxis(sheetOf(wb), 'row', [1], wb.head_seq)); // row 2 (A2 = 2)
    const after = values(wb);
    expect(JSON.stringify(after['4:1'])).toContain('#REF!'); // =A3+A2: A2 is gone
    expect(after['3:1']).toBe(1); // =SUM(A1:A2) shrank to =SUM(A1:A1)
    expect(formulas(wb)['3:1']).toBe('=SUM(A1:A1)');
    expect(after['1:2']).toBe(before['1:2']); // =A1*2 does not touch it
    expect(after['1:1']).toBe(1);
    expect(sheetOf(wb).row_order).not.toContain(2);
  });

  it('a delete followed by an insert of the same size does not change formulas that did not point into it', () => {
    const wb = book();
    const keep = values(wb)['1:2'];
    run(wb, deleteAxis(sheetOf(wb), 'row', [10, 11], wb.head_seq));
    expect(values(wb)['1:2']).toBe(keep);
    expect(sheetOf(wb).row_order).toHaveLength(98);
  });

  it('inserting and then deleting the same new rows gives back the same formulas', () => {
    const wb = book();
    const original = formulas(wb);
    for (const axis of ['row', 'col']) {
      const ins = insertAxis(sheetOf(wb), axis, 1, 2, 'before', wb.head_seq, SEED);
      run(wb, ins);
      const order = axis === 'row' ? sheetOf(wb).row_order : sheetOf(wb).col_order;
      run(wb, deleteAxis(sheetOf(wb), axis, [order.indexOf(ins.ids[0]), order.indexOf(ins.ids[1])], wb.head_seq));
    }
    expect(formulas(wb)).toEqual(original);
  });

  it('a column delete shifts formulas to the left', () => {
    const wb = book();
    run(wb, deleteAxis(sheetOf(wb), 'col', [1], wb.head_seq)); // column B
    expect(formulas(wb)['1:4']).toBe('=SUM(A1:A4)');
    expect(sheetOf(wb).col_order).toHaveLength(25);
    expect(values(wb)['5:3']).toBe(4); // C5 =A3+1 is now B5 and still 4
  });

  it('refuses to delete every row or column, or nothing', () => {
    const wb = book();
    const s = sheetOf(wb);
    expect(
      deleteAxis(
        s,
        'row',
        s.row_order.map((_, i) => i),
        3,
      ).error,
    ).toMatch(/at least one row/);
    expect(
      deleteAxis(
        s,
        'col',
        s.col_order.map((_, i) => i),
        3,
      ).error,
    ).toMatch(/at least one col/);
    expect(deleteAxis(s, 'row', [], 3).error).toMatch(/Select the rows/);
    expect(deleteAxis(s, 'row', [500], 3).error).toMatch(/Select the rows/);
  });

  it('a duplicate or unordered list of positions is treated as a set', () => {
    const wb = book();
    run(wb, deleteAxis(sheetOf(wb), 'row', [5, 3, 3, 4], wb.head_seq));
    expect(sheetOf(wb).row_order).toHaveLength(97);
  });
});

describe('resizing', () => {
  it('sets row heights and column widths', () => {
    const wb = book();
    run(wb, resizeAxis(sheetOf(wb), 'col', { 1: 150, 2: 80 }));
    run(wb, resizeAxis(sheetOf(wb), 'row', { 1: 60 }));
    expect(sheetOf(wb).col_sizes).toMatchObject({ 1: 150, 2: 80 });
    expect(sheetOf(wb).row_sizes).toMatchObject({ 1: 60 });
  });
  it('refuses sizes the database would refuse', () => {
    const wb = book();
    for (const px of [9, 2001, 12.5, '40', null]) expect(resizeAxis(sheetOf(wb), 'col', { 1: px }).ok).toBe(false);
    expect(resizeAxis(sheetOf(wb), 'col', {}).ok).toBe(false);
  });
});

const range = (rows, cols) => ({ rowIds: rows, colIds: cols });

describe('formatting', () => {
  it('writes one style and the cells that use it, keeping every value and formula', () => {
    const wb = book();
    const plan = formatPatch(sheetOf(wb), range([1, 2, 3], [1, 2]), { weight: 'bold' }, wb.head_seq);
    expect(plan.ops.map((o) => o.operation_type)).toEqual(['set_styles', 'set_cells']);
    expect(plan.ops[0].payload.styles).toEqual([{ style_id: 1, style: { weight: 'bold' } }]);
    expect(allApplied(run(wb, plan))).toBe(true);
    const s = sheetOf(wb);
    for (const [r, c] of [
      [1, 1],
      [2, 1],
      [3, 1],
      [1, 2],
      [2, 2],
      [3, 2],
    ])
      expect(s.cells.get(`${r}:${c}`).style_id).toBe(1);
    expect(s.cells.get('3:1').formula).toBe('=SUM(A1:A2)');
    expect(s.cells.get('1:1').value).toBe(1);
  });

  it('does nothing when nothing would change, and reuses a style that already exists', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([1], [1]), { weight: 'bold' }, wb.head_seq));
    expect(formatPatch(sheetOf(wb), range([1], [1]), { weight: 'bold' }, wb.head_seq).ops).toEqual([]);
    const again = formatPatch(sheetOf(wb), range([2], [1]), { weight: 'bold' }, wb.head_seq);
    expect(again.ops.map((o) => o.operation_type)).toEqual(['set_cells']); // style 1 is reused, no new style
    expect(again.ops[0].payload.cells[0].style_id).toBe(1);
  });

  it('adds to what a cell already has (the patch is merged, not replaced)', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([1], [1]), { weight: 'bold' }, wb.head_seq));
    run(wb, formatPatch(sheetOf(wb), range([1, 2], [1]), { bg: '#ffeecc' }, wb.head_seq));
    const s = sheetOf(wb);
    expect(s.styles.get(s.cells.get('1:1').style_id)).toEqual({ bg: '#ffeecc', weight: 'bold' });
    expect(s.styles.get(s.cells.get('2:1').style_id)).toEqual({ bg: '#ffeecc' });
  });

  it('removes a key with null, and a cell left with no format goes back to no style', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([1], [1]), { weight: 'bold' }, wb.head_seq));
    run(wb, formatPatch(sheetOf(wb), range([1], [1]), { weight: null }, wb.head_seq));
    expect(sheetOf(wb).cells.get('1:1').style_id).toBeNull();
    expect(sheetOf(wb).cells.get('1:1').value).toBe(1);
  });

  it('formats empty cells too (they hold only the format)', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([40], [10]), { bg: '#ddeeff' }, wb.head_seq));
    const cell = sheetOf(wb).cells.get('40:10');
    expect(cell.value).toBeNull();
    expect(cell.formula).toBeNull();
    expect(sheetOf(wb).styles.get(cell.style_id)).toEqual({ bg: '#ddeeff' });
  });

  it('merges borders side by side and number formats whole', () => {
    expect(applyPatch({ borders: { top: 'thin' } }, { borders: { bottom: 'thick' } })).toEqual({
      borders: { top: 'thin', bottom: 'thick' },
    });
    expect(applyPatch({ borders: { top: 'thin', left: 'thin' } }, { borders: { top: null } })).toEqual({ borders: { left: 'thin' } });
    expect(applyPatch({ borders: { top: 'thin' } }, { borders: { top: null } })).toEqual({});
    expect(applyPatch({ numfmt: { type: 'number', decimals: 2 } }, { numfmt: { type: 'percent' } })).toEqual({
      numfmt: { type: 'percent' },
    });
    expect(applyPatch({ numfmt: { type: 'percent' } }, { numfmt: null })).toEqual({});
  });

  it('refuses a style the database would refuse, a full style table, and too many cells', () => {
    const wb = book();
    const s = sheetOf(wb);
    expect(formatPatch(s, range([1], [1]), { size: 3 }, 3).error).toMatch(/not allowed/);
    expect(formatPatch(s, range([1], [1]), { bg: 'red' }, 3).error).toMatch(/not allowed/);
    const big = range(
      Array.from({ length: 201 }, (_, i) => i + 1),
      Array.from({ length: 100 }, (_, i) => i + 1),
    );
    expect(big.rowIds.length * big.colIds.length).toBeGreaterThan(MAX_FORMAT_CELLS);
    expect(formatPatch(s, big, { weight: 'bold' }, 3).error).toMatch(/Select fewer cells/);
    for (let i = 1; i <= 500; i += 1) s.styles.set(i, { size: 8 + (i % 60), bg: `#${String(100000 + i)}` });
    expect(formatPatch(s, range([1], [1]), { color: '#abcdef' }, 3).error).toMatch(/at most 500 different formats/);
  });
});

describe('clearing', () => {
  it('clearContents empties values and formulas but keeps the format; empty cells are not touched', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([1, 2, 3], [1]), { weight: 'bold' }, wb.head_seq));
    const plan = clearContents(sheetOf(wb), range([1, 2, 3, 30], [1, 2]), wb.head_seq);
    expect(plan.ops[0].payload.cells).toHaveLength(4); // A1 A2 A3 B1
    run(wb, plan);
    const s = sheetOf(wb);
    expect(s.cells.get('1:1').value).toBeNull();
    expect(s.cells.get('3:1').formula).toBeNull();
    expect(s.styles.get(s.cells.get('1:1').style_id)).toEqual({ weight: 'bold' });
    expect(clearContents(s, range([1, 2, 3], [1, 2]), wb.head_seq).ops).toEqual([]); // nothing left to clear
  });

  it('clearFormats removes the format and keeps the content', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([1, 3], [1]), { weight: 'bold', bg: '#ffeecc' }, wb.head_seq));
    run(wb, clearFormats(sheetOf(wb), range([1, 3], [1]), wb.head_seq));
    const s = sheetOf(wb);
    expect(s.cells.get('1:1').style_id).toBeNull();
    expect(s.cells.get('1:1').value).toBe(1);
    expect(s.cells.get('3:1').formula).toBe('=SUM(A1:A2)');
  });
});

describe('clear all', () => {
  it('empties the cells and removes their format, and leaves untouched cells alone', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([1, 2], [1]), { weight: 'bold' }, wb.head_seq));
    run(wb, formatPatch(sheetOf(wb), range([40], [10]), { bg: '#ddeeff' }, wb.head_seq));
    const plan = clearAll(sheetOf(wb), range([1, 2, 40, 41], [1, 10]), wb.head_seq);
    expect(plan.ops[0].payload.cells).toHaveLength(3); // A1, A2 and the coloured empty cell; the rest was already empty
    run(wb, plan);
    const s = sheetOf(wb);
    for (const k of ['1:1', '2:1', '40:10']) {
      expect(s.cells.get(k)).toMatchObject({ value: null, formula: null, style_id: null });
    }
    expect(s.cells.get('3:1').formula).toBe('=SUM(A1:A2)'); // outside the range
    expect(clearAll(s, range([1, 2], [1]), wb.head_seq).ops).toEqual([]);
  });
});

describe('borders', () => {
  const sideOf = (wb, r, c) => {
    const s = sheetOf(wb);
    const cell = s.cells.get(`${r}:${c}`);
    return cell && cell.style_id !== null ? (s.styles.get(cell.style_id).borders ?? {}) : {};
  };
  const R = range([10, 11, 12], [5, 6, 7]);

  it('outer draws only the edge of the range', () => {
    const wb = book();
    run(wb, bordersFor(sheetOf(wb), R, 'outer', 'thin', wb.head_seq));
    expect(sideOf(wb, 10, 5)).toEqual({ top: 'thin', left: 'thin' });
    expect(sideOf(wb, 10, 6)).toEqual({ top: 'thin' });
    expect(sideOf(wb, 11, 6)).toEqual({}); // the middle has none
    expect(sideOf(wb, 12, 7)).toEqual({ bottom: 'thin', right: 'thin' });
    expect(sideOf(wb, 11, 7)).toEqual({ right: 'thin' });
  });

  it('all draws every line, none removes them all, one side draws only that side of the range', () => {
    const wb = book();
    run(wb, bordersFor(sheetOf(wb), R, 'all', 'medium', wb.head_seq));
    expect(sideOf(wb, 11, 6)).toEqual({ top: 'medium', right: 'medium', bottom: 'medium', left: 'medium' });
    run(wb, bordersFor(sheetOf(wb), R, 'none', 'thin', wb.head_seq));
    expect(sideOf(wb, 11, 6)).toEqual({});
    run(wb, bordersFor(sheetOf(wb), R, 'bottom', 'thick', wb.head_seq));
    expect(sideOf(wb, 12, 5)).toEqual({ bottom: 'thick' });
    expect(sideOf(wb, 11, 5)).toEqual({});
    expect(bordersFor(sheetOf(wb), R, 'none', 'thin', wb.head_seq).ok).toBe(true);
  });

  it("keeps the cell's other formatting", () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), R, { weight: 'bold' }, wb.head_seq));
    run(wb, bordersFor(sheetOf(wb), R, 'outer', 'thin', wb.head_seq));
    const s = sheetOf(wb);
    expect(s.styles.get(s.cells.get('10:5').style_id)).toEqual({ weight: 'bold', borders: { top: 'thin', left: 'thin' } });
  });
});

describe('canonical styles', () => {
  it('are the same however the keys were written, with nothing empty', () => {
    expect(canonicalStyle({ weight: 'bold', bg: '#ffffff' })).toEqual(canonicalStyle({ bg: '#ffffff', weight: 'bold' }));
    expect(JSON.stringify(canonicalStyle({ weight: 'bold', bg: '#ffffff' }))).toBe(
      JSON.stringify(canonicalStyle({ bg: '#ffffff', weight: 'bold' })),
    );
    expect(canonicalStyle({ weight: null, borders: {}, numfmt: { type: 'general' } })).toEqual({});
    expect(canonicalStyle(undefined)).toEqual({});
  });
});

describe('the formatting keys of 1113', () => {
  it('italic, underline, strike, wrap and the library fonts are formats the database accepts', () => {
    const wb = book();
    const plan = formatPatch(
      sheetOf(wb),
      range([1], [1]),
      { italic: true, underline: true, strike: true, wrap: true, font: 'carlito' },
      wb.head_seq,
    );
    expect(plan.ok, plan.error).toBe(true);
    expect(allApplied(run(wb, plan))).toBe(true);
    const s = sheetOf(wb);
    expect(s.styles.get(s.cells.get('1:1').style_id)).toEqual({ font: 'carlito', italic: true, strike: true, underline: true, wrap: true });
  });
  it('turning one off leaves the others (a key that is false is not stored)', () => {
    const wb = book();
    run(wb, formatPatch(sheetOf(wb), range([1], [1]), { italic: true, wrap: true }, wb.head_seq));
    run(wb, formatPatch(sheetOf(wb), range([1], [1]), { italic: null }, wb.head_seq));
    const s = sheetOf(wb);
    expect(s.styles.get(s.cells.get('1:1').style_id)).toEqual({ wrap: true });
    // switching off something that is not on changes nothing, so nothing is sent
    expect(formatPatch(sheetOf(wb), range([1], [1]), { italic: false }, wb.head_seq).ops).toEqual([]);
    expect(sheetOf(wb).styles.get(sheetOf(wb).cells.get('1:1').style_id)).toEqual({ wrap: true });
  });
  it('a font outside the library is refused before anything is sent', () => {
    const wb = book();
    expect(formatPatch(sheetOf(wb), range([1], [1]), { font: 'arial' }, wb.head_seq).error).toMatch(/not allowed/);
  });
});

describe('freezing panes', () => {
  it('freezes rows and columns, and unfreezes with zeros', () => {
    const wb = book();
    run(wb, freezeAxes(sheetOf(wb), 2, 1));
    expect(sheetOf(wb)).toMatchObject({ frozen_rows: 2, frozen_cols: 1 });
    run(wb, freezeAxes(sheetOf(wb), 0, 0));
    expect(sheetOf(wb)).toMatchObject({ frozen_rows: 0, frozen_cols: 0 });
  });
  it('sends nothing when nothing changes', () => {
    const wb = book();
    expect(freezeAxes(sheetOf(wb), 0, 0).ops).toEqual([]);
    run(wb, freezeAxes(sheetOf(wb), 1, 1));
    expect(freezeAxes(sheetOf(wb), 1, 1).ops).toEqual([]);
  });
  it('says no early for what the database would refuse', () => {
    const wb = book();
    const s = sheetOf(wb);
    expect(freezeAxes(s, 21, 0).error).toMatch(/At most 20 rows/);
    expect(freezeAxes(s, 0, 11).error).toMatch(/At most 10 columns/);
    expect(freezeAxes(s, -1, 0).error).toMatch(/Choose/);
    expect(freezeAxes(s, 1.5, 0).error).toMatch(/Choose/);
    run(
      wb,
      deleteAxis(
        s,
        'row',
        s.row_order.slice(3).map((_, i) => i + 3),
        wb.head_seq,
      ),
    ); // three rows left
    expect(freezeAxes(sheetOf(wb), 3, 0).error).toMatch(/At least one row/);
    expect(freezeAxes(sheetOf(wb), 2, 0).ok).toBe(true);
  });
});
