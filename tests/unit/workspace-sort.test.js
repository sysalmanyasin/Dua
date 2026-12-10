import { describe, expect, it } from 'vitest';
import { currentRegion, looksLikeHeader, MAX_SORT_CELLS, sortPlan } from '../../js/modules/workspace/domain/sort.js';
import { applyOps, buildOp, createWorkbook, findSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';

const SHEET = '0a000000-0000-4000-8000-0000000000c1';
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
const col = (wb, c, rows) => rows.map((r) => val(wb, r, c));
const cell = (r, c, extra) => ({ r, c, ...extra });
const block = (r1, c1, r2, c2) => ({ r1: r1 - 1, c1: c1 - 1, r2: r2 - 1, c2: c2 - 1 });
const A = (dir = 'asc', c = 1) => [{ col: c - 1, dir }];
function sort(wb, b, keys, o = {}) {
  const plan = sortPlan(sheetOf(wb), b, keys, { baseSeq: wb.head_seq, calc: createSheetCalc(sheetOf(wb)), ...o });
  expect(plan.ok).toBe(true);
  const results = plan.ops.length ? applyOps(wb, plan.ops).results : [];
  for (const r of results) expect(r.status).toBe('applied');
  return plan;
}

describe('the order of values', () => {
  const list = (items) => items.map((v, i) => cell(i + 1, 1, { value: v }));
  it('ascending: numbers, then text without regard to capitals, then true/false; empty cells last', () => {
    const wb = make(list(['b', 3, 'A', true, null, -1, 'a', false, 10, 'B']));
    sort(wb, block(1, 1, 10, 1), A());
    expect(col(wb, 1, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([-1, 3, 10, 'A', 'a', 'b', 'B', false, true, null]);
  });
  it('descending reverses the order but empty cells are still last', () => {
    const wb = make(list(['b', 3, 'A', true, null, -1]));
    sort(wb, block(1, 1, 6, 1), A('desc'));
    expect(col(wb, 1, [1, 2, 3, 4, 5, 6])).toEqual([true, 'b', 'A', 3, -1, null]);
  });
  it('equal values keep the order they had (stable)', () => {
    const wb = make([
      cell(1, 1, { value: 'x' }),
      cell(1, 2, { value: 1 }),
      cell(2, 1, { value: 'x' }),
      cell(2, 2, { value: 2 }),
      cell(3, 1, { value: 'x' }),
      cell(3, 2, { value: 3 }),
    ]);
    const plan = sort(wb, block(1, 1, 3, 2), A());
    expect(plan.ops).toEqual([]);
    expect(col(wb, 2, [1, 2, 3])).toEqual([1, 2, 3]);
  });
  it('numbers sort as numbers, not as text (9 before 10)', () => {
    const wb = make(list([10, 9, 100, 2]));
    sort(wb, block(1, 1, 4, 1), A());
    expect(col(wb, 1, [1, 2, 3, 4])).toEqual([2, 9, 10, 100]);
  });
  it('Arabic and Urdu text sorts too, and accents do not matter', () => {
    const wb = make(list(['ب', 'ا', 'ت', 'é', 'e', 'f']));
    sort(wb, block(1, 1, 6, 1), A());
    expect(col(wb, 1, [1, 2, 3])).toEqual(['é', 'e', 'f']); // é and e count as equal, so they keep the order they had
    expect(col(wb, 1, [4, 5, 6])).toEqual(['ا', 'ب', 'ت']);
  });
  it('a formula sorts by what it shows, not by its text', () => {
    const wb = make([cell(1, 1, { formula: '=10*3' }), cell(2, 1, { value: 7 }), cell(3, 1, { formula: '=2+2' })]);
    sort(wb, block(1, 1, 3, 1), A());
    expect(col(wb, 1, [1, 2, 3])).toEqual([null, 7, null]);
    expect(get(wb, 1, 1).formula).toBe('=2+2');
    expect(get(wb, 3, 1).formula).toBe('=10*3'); // 4 then 7 then 30
  });
  it('errors sort after true and false; an error never stops the sort', () => {
    const wb = make([cell(1, 1, { formula: '=1/0' }), cell(2, 1, { value: 'z' }), cell(3, 1, { value: 5 })]);
    sort(wb, block(1, 1, 3, 1), A());
    expect([val(wb, 1, 1), val(wb, 2, 1)]).toEqual([5, 'z']);
    expect(get(wb, 3, 1).formula).toBe('=1/0');
  });
});

describe('a block of several columns', () => {
  const stock = () =>
    make(
      [
        cell(1, 1, { value: 'Name' }),
        cell(1, 2, { value: 'Qty' }),
        cell(2, 1, { value: 'Panadol' }),
        cell(2, 2, { value: 30, style_id: 1 }),
        cell(3, 1, { value: 'Brufen' }),
        cell(3, 2, { value: 12 }),
        cell(4, 1, { value: 'Aspirin' }),
        cell(4, 2, { value: 30 }),
      ],
      [{ style_id: 1, style: { weight: 'bold' } }],
    );
  it('whole rows move together; the header row stays where it is', () => {
    const wb = stock();
    sort(wb, block(1, 1, 4, 2), A(), { header: true });
    expect(col(wb, 1, [1, 2, 3, 4])).toEqual(['Name', 'Aspirin', 'Brufen', 'Panadol']);
    expect(col(wb, 2, [1, 2, 3, 4])).toEqual(['Qty', 30, 12, 30]);
  });
  it('the format moves with the cell', () => {
    const wb = stock();
    sort(wb, block(1, 1, 4, 2), A(), { header: true });
    expect(get(wb, 4, 2).style_id).toBe(1);
    expect(get(wb, 2, 2).style_id ?? null).toBeNull();
  });
  it('without the header option the first row is sorted like the rest', () => {
    const wb = stock();
    sort(wb, block(1, 1, 4, 2), A(), { header: false });
    expect(col(wb, 1, [1, 2, 3, 4])).toEqual(['Aspirin', 'Brufen', 'Name', 'Panadol']);
  });
  it('several keys: the second breaks ties of the first, each with its own direction', () => {
    const wb = stock();
    sort(
      wb,
      block(1, 1, 4, 2),
      [
        { col: 1, dir: 'desc' },
        { col: 0, dir: 'asc' },
      ],
      { header: true },
    );
    expect(col(wb, 1, [2, 3, 4])).toEqual(['Aspirin', 'Panadol', 'Brufen']);
    expect(col(wb, 2, [2, 3, 4])).toEqual([30, 30, 12]);
  });
  it('only the cells that change are sent, in one operation, with the ids of the rows and columns of the block', () => {
    const wb = stock();
    const plan = sortPlan(sheetOf(wb), block(1, 1, 4, 2), A(), { header: true, baseSeq: wb.head_seq });
    expect(plan.ops).toHaveLength(1);
    expect(plan.ops[0].operation_type).toBe('sort_range');
    expect(plan.ops[0].payload.rows).toEqual([2, 3, 4]);
    expect(plan.ops[0].payload.cols).toEqual([1, 2]);
    expect(plan.changed).toBe(plan.ops[0].payload.cells.length);
    expect(plan.changed).toBeLessThan(6); // the middle row stays where it is, and the ties keep their order
  });
  it('rows already in order send nothing', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 2 })]);
    const plan = sortPlan(sheetOf(wb), block(1, 1, 2, 1), A(), { baseSeq: wb.head_seq });
    expect(plan).toMatchObject({ ok: true, ops: [], changed: 0 });
  });
});

describe('formulas move like a copy would', () => {
  it('a formula in the block follows its row: its references shift by the distance moved', () => {
    const wb = make([
      cell(1, 1, { value: 'b' }),
      cell(1, 2, { value: 5 }),
      cell(1, 3, { formula: '=B1*2' }),
      cell(2, 1, { value: 'a' }),
      cell(2, 2, { value: 7 }),
      cell(2, 3, { formula: '=B2*2' }),
    ]);
    sort(wb, block(1, 1, 2, 3), A());
    expect(col(wb, 1, [1, 2])).toEqual(['a', 'b']);
    expect(get(wb, 1, 3).formula).toBe('=B1*2'); // now sits in row 1 and reads its own row's B
    expect(get(wb, 2, 3).formula).toBe('=B2*2');
    const calc = createSheetCalc(sheetOf(wb));
    expect([
      calc.get(sheetOf(wb).row_order[0], sheetOf(wb).col_order[2]),
      calc.get(sheetOf(wb).row_order[1], sheetOf(wb).col_order[2]),
    ]).toEqual([14, 10]);
  });
  it('a formula outside the block is not changed (it points at the same places, which now hold other rows)', () => {
    const wb = make([cell(1, 1, { value: 'b' }), cell(2, 1, { value: 'a' }), cell(4, 1, { formula: '=A1' })]);
    sort(wb, block(1, 1, 2, 1), A());
    expect(get(wb, 4, 1).formula).toBe('=A1');
    expect(val(wb, 1, 1)).toBe('a');
  });
});

describe('what a sort refuses', () => {
  const wb = make([cell(1, 1, { value: 'b' }), cell(2, 1, { value: 'a' })]);
  const plan = (b, keys, o = {}) => sortPlan(sheetOf(wb), b, keys, { baseSeq: 1, ...o });
  it('no column, a column outside the selection, a bad direction, too many columns', () => {
    expect(plan(block(1, 1, 2, 1), []).error).toContain('Choose a column');
    expect(plan(block(1, 1, 2, 1), A('asc', 3)).error).toContain('inside the selection');
    expect(plan(block(1, 1, 2, 1), [{ col: 0, dir: 'up' }]).error).toContain('A to Z or Z to A');
    expect(
      plan(
        block(1, 1, 2, 3),
        [0, 1, 2, 0].map((c) => ({ col: c, dir: 'asc' })),
      ).error,
    ).toContain('at most 3');
  });
  it('fewer than two rows to sort (a header alone does not count)', () => {
    expect(plan(block(1, 1, 1, 1), A()).error).toContain('not enough rows');
    expect(plan(block(1, 1, 2, 1), A(), { header: true }).error).toContain('not enough rows');
  });
  it('more than 5,000 changing cells is refused whole, with the number', () => {
    const rows = 100;
    const cells = [];
    for (let r = 1; r <= rows; r += 1) for (let c = 1; c <= 26; c += 1) cells.push(cell(r, c, { value: rows - r + (c === 1 ? 0 : c) }));
    const big = make(cells);
    const big5000 = sortPlan(sheetOf(big), block(1, 1, 100, 26), A(), { baseSeq: big.head_seq });
    expect(big5000.ok).toBe(true); // 2,600 cells at most here
    expect(MAX_SORT_CELLS).toBe(5000);
    const fake = {
      id: SHEET,
      row_order: Array.from({ length: 6000 }, (_, i) => i + 1),
      col_order: [1, 2],
      cells: new Map(
        Array.from({ length: 6000 }, (_, i) => [`${i + 1}:1`, { r: i + 1, c: 1, value: 6000 - i, formula: null, style_id: null }]),
      ),
      styles: new Map(),
    };
    const refused = sortPlan(fake, block(1, 1, 6000, 2), A(), { baseSeq: 1 });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain('6,000 cells');
    expect(refused.error).toContain('at most 5,000');
  });
});

describe('all or nothing, against somebody else', () => {
  it('a cell somebody changed since the view the sort was based on stops the whole sort: nothing is written', () => {
    const wb = make([cell(1, 1, { value: 'c' }), cell(2, 1, { value: 'b' }), cell(3, 1, { value: 'a' })]);
    const view = wb.head_seq;
    applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: view, cells: [{ r: 2, c: 1, value: 'theirs' }] })]);
    const plan = sortPlan(sheetOf(wb), block(1, 1, 3, 1), A(), { baseSeq: view });
    const out = applyOps(wb, plan.ops).results[0];
    expect(out.status).toBe('conflict');
    expect(out.applied_cells).toBe(0);
    expect(col(wb, 1, [1, 2, 3])).toEqual(['c', 'theirs', 'a']);
  });
});

describe('finding the block', () => {
  it('currentRegion grows over neighbouring data, and stops at empty rows and columns', () => {
    const wb = make([
      cell(2, 2, { value: 1 }),
      cell(2, 3, { value: 1 }),
      cell(3, 2, { value: 1 }),
      cell(3, 4, { value: 1 }),
      cell(6, 2, { value: 1 }),
    ]);
    expect(currentRegion(sheetOf(wb), 1, 1)).toEqual({ r1: 1, c1: 1, r2: 2, c2: 3 });
    expect(currentRegion(sheetOf(wb), 20, 20)).toEqual({ r1: 20, c1: 20, r2: 20, c2: 20 });
  });
  it('looksLikeHeader: a row of text over a column that holds numbers', () => {
    const wb = make([cell(1, 1, { value: 'Name' }), cell(1, 2, { value: 'Qty' }), cell(2, 1, { value: 'x' }), cell(2, 2, { value: 3 })]);
    expect(looksLikeHeader(sheetOf(wb), block(1, 1, 2, 2))).toBe(true);
    const plain = make([cell(1, 1, { value: 'a' }), cell(2, 1, { value: 'b' })]);
    expect(looksLikeHeader(sheetOf(plain), block(1, 1, 2, 1))).toBe(false);
    const nums = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 2 })]);
    expect(looksLikeHeader(sheetOf(nums), block(1, 1, 2, 1))).toBe(false);
  });
});
