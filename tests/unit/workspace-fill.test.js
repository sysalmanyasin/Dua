import { describe, expect, it } from 'vitest';
import { autoFillCount, autoSumPlan, continueSeries, copyFillSpec, fillPlan } from '../../js/modules/workspace/domain/fill.js';
import { applyOps, buildOp, createWorkbook, findSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';

const SHEET = '0a000000-0000-4000-8000-0000000000d1';

function make(cells = [], styles = []) {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'One' })]);
  if (styles.length) applyOps(wb, [buildOp('set_styles', { sheet_id: SHEET, styles })]);
  if (cells.length) applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
  return wb;
}
const sheetOf = (wb) => findSheet(wb, SHEET);
const get = (wb, r, c) => sheetOf(wb).cells.get(`${r}:${c}`);
const val = (wb, r, c) => get(wb, r, c)?.value ?? null;
const cell = (r, c, extra) => ({ r, c, ...extra });
// positions (0-based) of a block given in 1-based sheet rows and columns
const block = (r1, c1, r2, c2) => ({ r1: r1 - 1, c1: c1 - 1, r2: r2 - 1, c2: c2 - 1 });
function run(wb, plan) {
  expect(plan.ok).toBe(true);
  if (plan.ops.length) for (const r of applyOps(wb, plan.ops).results) expect(r.status).toBe('applied');
}
const fill = (wb, src, dir, count, o = {}) => fillPlan(sheetOf(wb), src, dir, count, { baseSeq: wb.head_seq, ...o });

describe('continueSeries', () => {
  it('numbers: any straight line carries on; one number is NOT a series', () => {
    expect(continueSeries([1, 2, 3], 3)).toEqual([4, 5, 6]);
    expect(continueSeries([10, 20], 2)).toEqual([30, 40]);
    expect(continueSeries([5, 3], 2)).toEqual([1, -1]);
    expect(continueSeries([0.1, 0.2], 2)).toEqual([0.3, 0.4]);
    expect(continueSeries([7, 7, 7], 2)).toEqual([7, 7]);
    expect(continueSeries([1, 2, 4], 1)[0]).toBeCloseTo(5.3333, 3); // a straight-line trend through them, as Excel does
    expect(continueSeries([5], 3)).toBeNull();
  });
  it('days of the week and months, short or long, in the capitals the first one has, round and round', () => {
    expect(continueSeries(['Mon'], 3)).toEqual(['Tue', 'Wed', 'Thu']);
    expect(continueSeries(['sat'], 3)).toEqual(['sun', 'mon', 'tue']);
    expect(continueSeries(['FRIDAY'], 3)).toEqual(['SATURDAY', 'SUNDAY', 'MONDAY']);
    expect(continueSeries(['Nov', 'Dec'], 3)).toEqual(['Jan', 'Feb', 'Mar']);
    expect(continueSeries(['jan', 'mar'], 3)).toEqual(['may', 'jul', 'sep']);
    expect(continueSeries(['January'], 2)).toEqual(['February', 'March']);
    expect(continueSeries(['Mon', 'Wed', 'Thu'], 2)).toBeNull(); // not an even step
    expect(continueSeries(['Mon', 'Jan'], 2)).toBeNull(); // two different lists
  });
  it('text that ends in a number counts up, keeping leading zeros', () => {
    expect(continueSeries(['Item 1'], 3)).toEqual(['Item 2', 'Item 3', 'Item 4']);
    expect(continueSeries(['A007', 'A008'], 2)).toEqual(['A009', 'A010']);
    expect(continueSeries(['Row 10', 'Row 8'], 2)).toEqual(['Row 6', 'Row 4']);
    expect(continueSeries(['Item 1', 'Other 2'], 2)).toBeNull();
    expect(continueSeries(['Item 2', 'Item 5', 'Item 6'], 2)).toBeNull();
    expect(continueSeries(['A1'], 1)).toEqual(['A2']);
    expect(continueSeries(['Item 5'], 2, true)).toEqual(['Item 4', 'Item 3']);
    expect(continueSeries(['Mon'], 2, true)).toEqual(['Sun', 'Sat']);
    expect(continueSeries(['2026-01-01'], 2, true)).toEqual(['2025-12-31', '2025-12-30']);
  });
  it('dates written yyyy-mm-dd carry on by the same number of days, across months and years', () => {
    expect(continueSeries(['2026-12-30'], 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
    expect(continueSeries(['2026-01-01', '2026-01-08'], 2)).toEqual(['2026-01-15', '2026-01-22']);
    expect(continueSeries(['2028-02-28'], 2)).toEqual(['2028-02-29', '2028-03-01']);
    expect(continueSeries(['2026-02-30'], 2)).toEqual(['2026-02-31', '2026-02-32']); // not a real day: it is just text that ends in a number
  });
  it('anything else is repeated (null), and mixes of kinds too', () => {
    expect(continueSeries(['x', 'y'], 2)).toBeNull();
    expect(continueSeries([true, false], 2)).toBeNull();
    expect(continueSeries([1, 'a'], 2)).toBeNull();
    expect(continueSeries([null, null], 2)).toBeNull();
    expect(continueSeries([], 2)).toBeNull();
    expect(continueSeries([1, 2], 0)).toBeNull();
  });
});

describe('fill down, up, right, left', () => {
  it('down: a column of numbers continues; every column of the pattern on its own', () => {
    const wb = make([
      cell(1, 1, { value: 1 }),
      cell(2, 1, { value: 2 }),
      cell(1, 2, { value: 'Mon' }),
      cell(2, 2, { value: 'Tue' }),
      cell(1, 3, { value: 'a' }),
      cell(2, 3, { value: 'b' }),
    ]);
    run(wb, fill(wb, block(1, 1, 2, 3), 'down', 4));
    expect([3, 4, 5, 6].map((r) => val(wb, r, 1))).toEqual([3, 4, 5, 6]);
    expect([3, 4, 5, 6].map((r) => val(wb, r, 2))).toEqual(['Wed', 'Thu', 'Fri', 'Sat']);
    expect([3, 4, 5, 6].map((r) => val(wb, r, 3))).toEqual(['a', 'b', 'a', 'b']); // repeated in turn
    expect(val(wb, 7, 1)).toBeNull();
  });
  it('up continues backwards', () => {
    const wb = make([cell(5, 1, { value: 3 }), cell(6, 1, { value: 4 }), cell(5, 2, { value: 'Wed' })]);
    run(wb, fill(wb, block(5, 1, 6, 2), 'up', 3));
    expect([4, 3, 2].map((r) => val(wb, r, 1))).toEqual([2, 1, 0]);
    expect([4, 3, 2].map((r) => val(wb, r, 2))).toEqual([null, 'Wed', null]); // a pattern of [Wed, blank] repeats going up as blank, Wed, blank
  });
  it('up with a day name', () => {
    const wb = make([cell(5, 1, { value: 'Wed' })]);
    run(wb, fill(wb, block(5, 1, 5, 1), 'up', 3));
    expect([4, 3, 2].map((r) => val(wb, r, 1))).toEqual(['Tue', 'Mon', 'Sun']);
  });
  it('right and left', () => {
    const wb = make([cell(1, 5, { value: 'Item 1' }), cell(2, 5, { value: 10 }), cell(2, 6, { value: 20 })]);
    run(wb, fill(wb, block(1, 5, 1, 5), 'right', 2));
    run(wb, fill(wb, block(2, 5, 2, 6), 'right', 2));
    expect([6, 7].map((c) => val(wb, 1, c))).toEqual(['Item 2', 'Item 3']);
    expect([7, 8].map((c) => val(wb, 2, c))).toEqual([30, 40]);
    const wb2 = make([cell(1, 5, { value: 'Item 5' })]);
    run(wb2, fill(wb2, block(1, 5, 1, 5), 'left', 2));
    expect([4, 3].map((c) => val(wb2, 1, c))).toEqual(['Item 4', 'Item 3']);
  });
  it('a single number is copied, a single formula is moved along', () => {
    const wb = make([cell(1, 1, { value: 5 }), cell(1, 2, { formula: '=A1*2+$A$1' })]);
    run(wb, fill(wb, block(1, 1, 1, 2), 'down', 2));
    expect([2, 3].map((r) => val(wb, r, 1))).toEqual([5, 5]);
    expect([2, 3].map((r) => get(wb, r, 2).formula)).toEqual(['=A2*2+$A$1', '=A3*2+$A$1']);
  });
  it('a formula in a pattern of several cells repeats in turn, each moved by its own distance', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(1, 2, { formula: '=A1+10' }), cell(2, 2, { formula: '=A2+20' })]);
    run(wb, fill(wb, block(1, 2, 2, 2), 'down', 3));
    expect([3, 4, 5].map((r) => get(wb, r, 2).formula)).toEqual(['=A3+10', '=A4+20', '=A5+10']);
  });
  it('a column that mixes formulas and values copies (no series) and moves the formulas', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 2 }), cell(3, 1, { formula: '=A1+A2' })]);
    run(wb, fill(wb, block(1, 1, 3, 1), 'down', 3));
    expect([4, 5, 6].map((r) => val(wb, r, 1))).toEqual([1, 2, null]);
    expect(get(wb, 6, 1).formula).toBe('=A4+A5');
  });
  it('the formats of the pattern come along, each new cell taking the format of the one it repeats', () => {
    const wb = make([cell(1, 1, { value: 1, style_id: 1 }), cell(2, 1, { value: 2 })], [{ style_id: 1, style: { weight: 'bold' } }]);
    run(wb, fill(wb, block(1, 1, 2, 1), 'down', 3));
    const bold = (r) => sheetOf(wb).styles.get(get(wb, r, 1).style_id ?? -1)?.weight ?? null;
    expect([3, 4, 5].map(bold)).toEqual(['bold', null, 'bold']);
    expect(val(wb, 3, 1)).toBe(3);
  });
  it('copyOnly never makes a series', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 2 })]);
    run(wb, fill(wb, block(1, 1, 2, 1), 'down', 3, { copyOnly: true }));
    expect([3, 4, 5].map((r) => val(wb, r, 1))).toEqual([1, 2, 1]);
  });
  it('writes over what was there, and sends nothing for cells that would not change', () => {
    const wb = make([cell(1, 1, { value: 'x' }), cell(2, 1, { value: 'old' }), cell(3, 1, { value: 'x' })]);
    const plan = fill(wb, block(1, 1, 1, 1), 'down', 2);
    run(wb, plan);
    expect(plan.written).toBe(1);
    expect([2, 3].map((r) => val(wb, r, 1))).toEqual(['x', 'x']);
  });
  it('a blank pattern clears what was there', () => {
    const wb = make([cell(2, 1, { value: 'old' }), cell(3, 1, { value: 'older' })]);
    run(wb, fill(wb, block(1, 1, 1, 1), 'down', 2));
    expect([2, 3].map((r) => val(wb, r, 1))).toEqual([null, null]);
  });
});

describe('limits and refusals', () => {
  it('refuses a fill that would run past the last row, column, or the top or left, saying how far, and writes nothing', () => {
    const wb = make([cell(99, 1, { value: 1 }), cell(100, 1, { value: 2 }), cell(1, 1, { value: 9 })]);
    const down = fill(wb, block(99, 1, 100, 1), 'down', 2);
    expect(down.ok).toBe(false);
    expect(down.error).toContain('2 rows more');
    expect(down.error).toContain('Nothing was filled');
    expect(fill(wb, block(1, 1, 1, 1), 'up', 1).error).toContain('1 row more');
    expect(fill(wb, block(1, 1, 1, 1), 'left', 1).error).toContain('1 column more');
    expect(fill(wb, block(1, 26, 1, 26), 'right', 3).error).toContain('3 columns more');
  });
  it('refuses nothing to fill', () => {
    const wb = make();
    expect(fill(wb, block(1, 1, 1, 1), 'down', 0).ok).toBe(false);
    expect(fill(wb, block(1, 1, 1, 1), 'sideways', 1).ok).toBe(false);
  });
  it('refuses a fill over 20,000 cells, and one that would pass 50,000 filled cells', () => {
    const big = {
      id: SHEET,
      row_order: Array.from({ length: 30000 }, (_, i) => i + 1),
      col_order: [1, 2],
      cells: new Map([['1:1', { r: 1, c: 1, value: 'x', formula: null, style_id: null }]]),
      styles: new Map(),
    };
    expect(fillPlan(big, block(1, 1, 1, 2), 'down', 10001, { baseSeq: 1 }).error).toContain('too big');
    expect(fillPlan(big, block(1, 1, 1, 1), 'down', 20000, { baseSeq: 1 }).ok).toBe(true);
    const full = {
      ...big,
      cells: new Map(
        Array.from({ length: 49999 }, (_, i) => [`${100000 + i}:1`, { r: 100000 + i, c: 1, value: 1, formula: null, style_id: null }]),
      ),
    };
    full.cells.set('1:1', { r: 1, c: 1, value: 'x', formula: null, style_id: null });
    expect(fillPlan(full, block(1, 1, 1, 1), 'down', 5, { baseSeq: 1 }).error).toContain('50,000 filled cells');
  });
  it('splits a big fill into operations of at most 2,000 cells', () => {
    const big = {
      id: SHEET,
      row_order: Array.from({ length: 10000 }, (_, i) => i + 1),
      col_order: [1],
      cells: new Map([['1:1', { r: 1, c: 1, value: 'x', formula: null, style_id: null }]]),
      styles: new Map(),
    };
    const plan = fillPlan(big, block(1, 1, 1, 1), 'down', 4500, { baseSeq: 1 });
    expect(plan.ops.map((o) => o.payload.cells.length)).toEqual([2000, 2000, 500]);
  });
});

describe('Ctrl+D, Ctrl+R and the double-click', () => {
  it('a block of rows: the first row is copied over the others; a single row takes the row above', () => {
    expect(copyFillSpec(block(2, 1, 4, 3), 'down')).toEqual({ src: block(2, 1, 2, 3), dir: 'down', count: 2 });
    expect(copyFillSpec(block(3, 2, 3, 2), 'down')).toEqual({ src: block(2, 2, 2, 2), dir: 'down', count: 1 });
    expect(copyFillSpec(block(1, 1, 1, 1), 'down').error).toContain('above');
    expect(copyFillSpec(block(1, 2, 2, 4), 'right')).toEqual({ src: block(1, 2, 2, 2), dir: 'right', count: 2 });
    expect(copyFillSpec(block(2, 3, 2, 3), 'right')).toEqual({ src: block(2, 2, 2, 2), dir: 'right', count: 1 });
    expect(copyFillSpec(block(2, 1, 2, 1), 'right').error).toContain('to the left');
  });
  it('through fillPlan with copyOnly, formulas move and values repeat', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 2 }), cell(1, 2, { formula: '=A1*2' })]);
    const spec = copyFillSpec(block(1, 1, 4, 2), 'down');
    run(wb, fill(wb, spec.src, spec.dir, spec.count, { copyOnly: true }));
    expect([2, 3, 4].map((r) => val(wb, r, 1))).toEqual([1, 1, 1]);
    expect(get(wb, 4, 2).formula).toBe('=A4*2');
  });
  it('autoFillCount follows the column to the left to its last filled cell, else the one to the right', () => {
    const wb = make([
      cell(1, 1, { value: 'a' }),
      cell(2, 1, { value: 'b' }),
      cell(3, 1, { value: 'c' }),
      cell(5, 1, { value: 'far' }),
      cell(1, 2, { value: 1 }),
    ]);
    expect(autoFillCount(sheetOf(wb), block(1, 2, 1, 2), 'down')).toBe(2); // stops at the empty row 4
    const wb2 = make([cell(1, 3, { value: 'a' }), cell(2, 3, { formula: '=1' }), cell(1, 2, { value: 1 })]);
    expect(autoFillCount(sheetOf(wb2), block(1, 2, 1, 2), 'down')).toBe(1); // none on the left, one on the right
    expect(autoFillCount(sheetOf(make()), block(1, 1, 1, 1), 'down')).toBe(0);
  });
  it('autoFillCount to the right follows the row above, else below', () => {
    const wb = make([cell(1, 2, { value: 'a' }), cell(1, 3, { value: 'b' }), cell(2, 1, { value: 1 })]);
    expect(autoFillCount(sheetOf(wb), block(2, 1, 2, 1), 'right')).toBe(2);
    expect(autoFillCount(sheetOf(make()), block(2, 1, 2, 1), 'right')).toBe(0);
  });
});

describe('AutoSum', () => {
  const sum = (wb, range) => autoSumPlan(sheetOf(wb), range, createSheetCalc(sheetOf(wb)), { baseSeq: wb.head_seq });
  it('one cell sums the numbers just above it', () => {
    const wb = make([cell(1, 1, { value: 'Total' }), cell(2, 1, { value: 5 }), cell(3, 1, { value: 7 }), cell(4, 1, { value: 8 })]);
    const plan = sum(wb, block(5, 1, 5, 1));
    run(wb, plan);
    expect(get(wb, 5, 1).formula).toBe('=SUM(A2:A4)'); // stops at the text
    expect(createSheetCalc(sheetOf(wb)).get(sheetOf(wb).row_order[4], sheetOf(wb).col_order[0])).toBe(20);
  });
  it('a single number above gives =SUM(A1); a formula that gives a number counts', () => {
    const wb = make([cell(1, 1, { value: 4 }), cell(2, 1, { formula: '=A1*2' })]);
    run(wb, sum(wb, block(3, 1, 3, 1)));
    expect(get(wb, 3, 1).formula).toBe('=SUM(A1:A2)');
    const wb2 = make([cell(1, 1, { value: 4 })]);
    run(wb2, sum(wb2, block(2, 1, 2, 1)));
    expect(get(wb2, 2, 1).formula).toBe('=SUM(A1)');
  });
  it('with nothing above, it sums to the left', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(1, 2, { value: 2 }), cell(1, 3, { value: 3 })]);
    run(wb, sum(wb, block(1, 4, 1, 4)));
    expect(get(wb, 1, 4).formula).toBe('=SUM(A1:C1)');
  });
  it('says so when there is nothing to add', () => {
    const wb = make([cell(1, 1, { value: 'text' }), cell(2, 1, { formula: '="x"' })]);
    expect(sum(wb, block(3, 1, 3, 1)).error).toContain('no numbers above or to the left');
  });
  it('a block gets a total under each column; one row gets its total on the right', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 2 }), cell(1, 2, { value: 10 }), cell(2, 2, { value: 20 })]);
    const plan = sum(wb, block(1, 1, 2, 2));
    run(wb, plan);
    expect([get(wb, 3, 1).formula, get(wb, 3, 2).formula]).toEqual(['=SUM(A1:A2)', '=SUM(B1:B2)']);
    expect(plan.written).toBe(2);
    const wb2 = make([cell(1, 1, { value: 1 }), cell(1, 2, { value: 2 })]);
    run(wb2, sum(wb2, block(1, 1, 1, 2)));
    expect(get(wb2, 1, 3).formula).toBe('=SUM(A1:B1)');
  });
  it('refuses when there is no room for the total', () => {
    const wb = make([cell(99, 1, { value: 1 }), cell(100, 1, { value: 2 })]);
    expect(sum(wb, block(99, 1, 100, 1)).error).toContain('no room below');
    const wb2 = make([cell(1, 25, { value: 1 }), cell(1, 26, { value: 2 })]);
    expect(sum(wb2, block(1, 25, 1, 26)).error).toContain('no room to the right');
  });
  it('keeps the format of the cell it writes into', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 'x', style_id: 1 })], [{ style_id: 1, style: { weight: 'bold' } }]);
    run(wb, sum(wb, block(2, 1, 2, 1)));
    expect(get(wb, 2, 1)).toMatchObject({ formula: '=SUM(A1)', style_id: 1 });
  });
});
