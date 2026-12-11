import { describe, expect, it } from 'vitest';
import {
  cellFacts,
  choiceOf,
  conditionFromInput,
  FILTER_CHOICES,
  parseTypedNumber,
  distinctValues,
  evaluateFilter,
  filterGuard,
  HIDDEN_BY_FILTER,
  hasConditions,
  loadFilter,
  matches,
  MAX_LIST_VALUES,
  newFilter,
  normalizeCondition,
  normalizeFilter,
  saveFilter,
  searchValues,
  storageKey,
  summaryText,
  withCondition,
} from '../../js/modules/workspace/domain/filter.js';
import { applyOps, buildOp, createWorkbook, findSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';

const SHEET = '0a000000-0000-4000-8000-0000000000f1';
// Rows 1 to 7, columns A (item), B (qty), C (price). Row 1 is the header.
//   2 Panadol        10   50
//   3 panadol Extra   3  120
//   4 Brufen          0   85.5
//   5 Augmentin      12  400
//   6 (empty)         5   20
//   7 Calpol        n/a   60
function make(extra = []) {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  const cell = (r, c, v) => ({ r, c, value: v });
  const cells = [
    cell(1, 1, 'Item'),
    cell(1, 2, 'Qty'),
    cell(1, 3, 'Price'),
    cell(2, 1, 'Panadol'),
    cell(2, 2, 10),
    cell(2, 3, 50),
    cell(3, 1, 'panadol Extra'),
    cell(3, 2, 3),
    cell(3, 3, 120),
    cell(4, 1, 'Brufen'),
    cell(4, 2, 0),
    cell(4, 3, 85.5),
    cell(5, 1, 'Augmentin'),
    cell(5, 2, 12),
    cell(5, 3, 400),
    cell(6, 2, 5),
    cell(6, 3, 20),
    cell(7, 1, 'Calpol'),
    cell(7, 2, 'n/a'),
    cell(7, 3, 60),
    ...extra,
  ];
  applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
  return wb;
}
const sheetOf = (wb) => findSheet(wb, SHEET);
const facts = (wb, r, c) => cellFacts(sheetOf(wb), createSheetCalc(sheetOf(wb)), r, c);
const base = (wb) => newFilter(sheetOf(wb), { r1: 0, r2: 6 }, true); // rows 1 to 7, header on
const hiddenOf = (wb, filter) => [...evaluateFilter(sheetOf(wb), filter, createSheetCalc(sheetOf(wb))).hidden].sort((a, b) => a - b);
const run = (condition, col = 1, extra = []) => {
  const wb = make(extra);
  return hiddenOf(wb, withCondition(base(wb), col, condition));
};
const text = (op, t) => ({ kind: 'text', op, text: t });
const num = (op, a, b) => ({ kind: 'number', op, a, b });

describe('what a cell counts as', () => {
  it('numbers, text and empty cells', () => {
    const wb = make();
    expect(facts(wb, 2, 2)).toEqual({ kind: 'number', num: 10, text: '10' });
    expect(facts(wb, 4, 3)).toEqual({ kind: 'number', num: 85.5, text: '85.5' });
    expect(facts(wb, 2, 1)).toEqual({ kind: 'text', num: null, text: 'Panadol' });
    expect(facts(wb, 6, 1).kind).toBe('empty');
    expect(facts(wb, 9, 9).kind).toBe('empty');
  });
  it('a formula counts by its result', () => {
    const wb = make([
      { r: 2, c: 4, formula: '=B2*C2' },
      { r: 3, c: 4, formula: '=1/0' },
      { r: 4, c: 4, formula: '=IF(B4=0,"","x")' },
      { r: 5, c: 4, formula: '=B5>3' },
    ]);
    expect(facts(wb, 2, 4)).toMatchObject({ kind: 'number', num: 500 });
    expect(facts(wb, 3, 4).kind).toBe('error');
    expect(facts(wb, 4, 4).kind).toBe('empty');
    expect(facts(wb, 5, 4)).toMatchObject({ kind: 'bool', text: 'TRUE' });
  });
  it('a stored empty text counts as empty', () => {
    const wb = make([{ r: 2, c: 5, value: '' }]);
    expect(facts(wb, 2, 5).kind).toBe('empty');
  });
});

describe('text conditions (capitals never matter)', () => {
  it('contains', () => expect(run(text('contains', 'PANA'))).toEqual([4, 5, 6, 7]));
  it('contains finds the text in the middle of a word', () => expect(run(text('contains', 'ufe'))).toEqual([2, 3, 5, 6, 7]));
  it('begins with', () => expect(run(text('begins', 'b'))).toEqual([2, 3, 5, 6, 7]));
  it('ends with', () => expect(run(text('ends', 'tra'))).toEqual([2, 4, 5, 6, 7]));
  it('equals', () => expect(run(text('equals', 'panadol'))).toEqual([3, 4, 5, 6, 7]));
  it('an empty cell never matches a text condition', () => expect(run(text('contains', ''))).toEqual([]));
  it('numbers match on the text they show', () => expect(run(text('begins', '1'), 2)).toEqual([3, 4, 6, 7]));
});

describe('number conditions', () => {
  it('greater than, at least, less than, at most', () => {
    expect(run(num('gt', 10), 2)).toEqual([2, 3, 4, 6, 7]);
    expect(run(num('gte', 10), 2)).toEqual([3, 4, 6, 7]);
    expect(run(num('lt', 5), 2)).toEqual([2, 5, 6, 7]);
    expect(run(num('lte', 5), 2)).toEqual([2, 5, 7]);
  });
  it('equals matches only numbers; zero is a number', () => {
    expect(run(num('eq', 0), 2)).toEqual([2, 3, 5, 6, 7]);
    expect(run(num('eq', 85.5), 3)).toEqual([2, 3, 5, 6, 7]);
  });
  it('does not equal keeps text and empty cells too', () => {
    expect(run(num('ne', 10), 2)).toEqual([2]);
    expect(run(num('ne', 3), 2)).toEqual([3]);
  });
  it('between includes both ends and accepts them in either order', () => {
    expect(run(num('between', 50, 120), 3)).toEqual([5, 6]);
    expect(run(num('between', 120, 50), 3)).toEqual([5, 6]);
  });
  it('text and empty cells never match a comparison', () => {
    const wb = make();
    const hidden = hiddenOf(wb, withCondition(base(wb), 2, num('gte', 0)));
    expect(hidden).toEqual([7]); // 'n/a' is not a number; row 6 holds 5 so it passes
  });
});

describe('empty, not empty and the value list', () => {
  it('empty and not empty', () => {
    expect(run({ kind: 'empty' })).toEqual([2, 3, 4, 5, 7]);
    expect(run({ kind: 'notEmpty' })).toEqual([6]);
  });
  it('values: keeps the listed texts, capitals do not matter, blanks only when asked', () => {
    expect(run({ kind: 'values', allow: ['BRUFEN', 'Calpol'], blanks: false })).toEqual([2, 3, 5, 6]);
    expect(run({ kind: 'values', allow: ['Brufen'], blanks: true })).toEqual([2, 3, 5, 7]);
  });
  it('an empty list with no blanks hides every row but never the header', () => {
    expect(run({ kind: 'values', allow: [], blanks: false })).toEqual([2, 3, 4, 5, 6, 7]);
  });
  it('a number is found by what the grid shows', () => {
    expect(run({ kind: 'values', allow: ['85.5', '0'], blanks: false }, 3)).toEqual([2, 3, 5, 6, 7]);
  });
});

describe('several columns (AND) and the header', () => {
  it('a row must pass every column', () => {
    const wb = make();
    let f = withCondition(base(wb), 1, text('contains', 'panadol'));
    f = withCondition(f, 3, num('gt', 100));
    expect(hiddenOf(wb, f)).toEqual([2, 4, 5, 6, 7]);
  });
  it('without a header the first row can be hidden too', () => {
    const wb = make();
    const f = withCondition(newFilter(sheetOf(wb), { r1: 0, r2: 6 }, false), 3, num('gt', 100));
    expect(hiddenOf(wb, f)).toEqual([1, 2, 4, 6, 7]);
  });
  it('rows outside the block are never touched', () => {
    const wb = make();
    const f = withCondition(newFilter(sheetOf(wb), { r1: 0, r2: 3 }, true), 3, num('gt', 1000)); // rows 1 to 4 only
    expect(hiddenOf(wb, f)).toEqual([2, 3, 4]);
  });
  it('a filter with no condition hides nothing', () => {
    const wb = make();
    const out = evaluateFilter(sheetOf(wb), base(wb));
    expect(out).toMatchObject({ active: true, shown: 6, total: 6 });
    expect(out.hidden.size).toBe(0);
  });
  it('counts shown and total, the header not counted', () => {
    const wb = make();
    const out = evaluateFilter(sheetOf(wb), withCondition(base(wb), 3, num('gte', 85.5)), null);
    expect(out).toMatchObject({ active: true, shown: 3, total: 6 }); // 120, 85.5 and 400
  });
});

describe('a filter that no longer fits the sheet', () => {
  it('is dropped when the top or bottom row is gone', () => {
    const wb = make();
    const f = withCondition(base(wb), 1, text('contains', 'a'));
    applyOps(wb, [buildOp('delete_rows', { sheet_id: SHEET, ids: [7] })]);
    expect(evaluateFilter(sheetOf(wb), f)).toEqual({ active: false, reason: 'rows' });
  });
  it('is dropped when a column with a condition is gone', () => {
    const wb = make();
    const f = withCondition(base(wb), 3, num('gt', 1));
    applyOps(wb, [buildOp('delete_cols', { sheet_id: SHEET, ids: [3] })]);
    expect(evaluateFilter(sheetOf(wb), f)).toEqual({ active: false, reason: 'column' });
  });
  it('keeps working when rows are inserted inside the block (ids, not positions)', () => {
    const wb = make();
    const f = withCondition(base(wb), 3, num('gt', 100));
    applyOps(wb, [buildOp('insert_rows', { sheet_id: SHEET, ids: [1000], after: 3 })]);
    const out = evaluateFilter(sheetOf(wb), f);
    expect(out.total).toBe(7);
    expect(out.hidden.has(1000)).toBe(true);
    expect(out.hidden.has(2)).toBe(true);
    expect(out.shown).toBe(2);
  });
});

describe('blocks of one row and blocks the wrong way round', () => {
  it('a block of one row works', () => {
    const wb = make();
    const f = withCondition(newFilter(sheetOf(wb), { r1: 1, r2: 1 }, false), 3, num('gt', 100));
    expect(evaluateFilter(sheetOf(wb), f)).toMatchObject({ active: true, shown: 0, total: 1 });
    expect([...evaluateFilter(sheetOf(wb), f).hidden]).toEqual([2]);
  });
  it('a block whose top row is below its bottom row is dropped', () => {
    const wb = make();
    const f = { v: 1, top: 5, bottom: 2, header: false, conditions: {} };
    expect(evaluateFilter(sheetOf(wb), f)).toEqual({ active: false, reason: 'rows' });
    expect(distinctValues(sheetOf(wb), f, 1, null)).toEqual({ values: [], blanks: 0, truncated: false });
  });
});

describe('validating what is stored', () => {
  it('accepts a good condition in canonical form', () => {
    expect(normalizeCondition({ kind: 'values', allow: ['a', 'a', 'b'], blanks: 1 })).toEqual({
      kind: 'values',
      allow: ['a', 'b'],
      blanks: false,
    });
    expect(normalizeCondition({ kind: 'number', op: 'between', a: 9, b: 2 })).toEqual({ kind: 'number', op: 'between', a: 2, b: 9 });
    expect(normalizeCondition({ kind: 'empty', junk: 1 })).toEqual({ kind: 'empty' });
  });
  it('refuses everything else', () => {
    for (const bad of [
      null,
      'x',
      [],
      {},
      { kind: 'regex' },
      { kind: 'values', allow: 'a' },
      { kind: 'values', allow: [1] },
      { kind: 'text', op: 'like', text: 'a' },
      { kind: 'text', op: 'contains', text: '' },
      { kind: 'text', op: 'contains', text: 5 },
      { kind: 'number', op: 'gt', a: '5' },
      { kind: 'number', op: 'gt', a: NaN },
      { kind: 'number', op: 'between', a: 1 },
      { kind: 'number', op: 'between', a: 1, b: Infinity },
    ])
      expect(normalizeCondition(bad)).toBeNull();
  });
  it('refuses a filter with a bad part', () => {
    const good = { v: 1, top: 1, bottom: 9, header: true, conditions: { 2: { kind: 'empty' } } };
    expect(normalizeFilter(good)).toEqual(good);
    for (const bad of [
      null,
      { ...good, v: 2 },
      { ...good, top: 0 },
      { ...good, bottom: 1.5 },
      { ...good, header: 'yes' },
      { ...good, conditions: [] },
      { ...good, conditions: { x: { kind: 'empty' } } },
      { ...good, conditions: { 0: { kind: 'empty' } } },
      { ...good, conditions: { 2: { kind: 'nope' } } },
    ])
      expect(normalizeFilter(bad)).toBeNull();
  });
  it('withCondition adds, replaces and removes, and ignores a bad condition', () => {
    const wb = make();
    const f = base(wb);
    const a = withCondition(f, 2, { kind: 'empty' });
    expect(a.conditions).toEqual({ 2: { kind: 'empty' } });
    expect(f.conditions).toEqual({});
    expect(withCondition(a, 2, { kind: 'notEmpty' }).conditions).toEqual({ 2: { kind: 'notEmpty' } });
    expect(withCondition(a, 2, null).conditions).toEqual({});
    expect(withCondition(a, 3, { kind: 'bogus' })).toBe(a);
    expect(hasConditions(a)).toBe(true);
    expect(hasConditions(f)).toBe(false);
    expect(hasConditions(null)).toBe(false);
  });
});

describe('matches, directly', () => {
  const t = (s) => ({ kind: 'text', num: null, text: s });
  const n = (v) => ({ kind: 'number', num: v, text: String(v) });
  const e = { kind: 'empty', num: null, text: '' };
  it('boundaries', () => {
    expect(matches(num('gt', 5), n(5))).toBe(false);
    expect(matches(num('gte', 5), n(5))).toBe(true);
    expect(matches(num('lt', 5), n(5))).toBe(false);
    expect(matches(num('lte', 5), n(5))).toBe(true);
    expect(matches(num('between', 1, 5), n(1))).toBe(true);
    expect(matches(num('between', 1, 5), n(5))).toBe(true);
    expect(matches(num('between', 1, 5), n(5.0001))).toBe(false);
    expect(matches(num('ne', 5), t('x'))).toBe(true);
    expect(matches(num('ne', 5), e)).toBe(true);
    expect(matches(num('eq', 5), t('5'))).toBe(false);
  });
  it('text boundaries', () => {
    expect(matches(text('equals', 'ab'), t('abc'))).toBe(false);
    expect(matches(text('begins', 'ab'), t('xab'))).toBe(false);
    expect(matches(text('ends', 'ab'), t('abx'))).toBe(false);
    expect(matches(text('contains', 'b'), e)).toBe(false);
    expect(matches({ kind: 'text', op: 'contains', text: '' }, e)).toBe(false); // an empty cell never matches, even a rule that was stored empty
  });
});

describe('the value list', () => {
  it('lists each shown text once with a count, numbers first, capitals merged', () => {
    const wb = make([
      { r: 8, c: 1, value: 'PANADOL' },
      { r: 8, c: 2, value: 10 },
    ]);
    const list = distinctValues(sheetOf(wb), { ...base(wb), bottom: 8 }, 1, createSheetCalc(sheetOf(wb)));
    expect(list.values).toEqual([
      { text: 'Augmentin', count: 1 },
      { text: 'Brufen', count: 1 },
      { text: 'Calpol', count: 1 },
      { text: 'Panadol', count: 2 },
      { text: 'panadol Extra', count: 1 },
    ]);
    expect(list.blanks).toBe(1);
    expect(list.truncated).toBe(false);
    const nums = distinctValues(sheetOf(wb), { ...base(wb), bottom: 8 }, 2, null);
    expect(nums.values.map((v) => v.text)).toEqual(['0', '3', '5', '10', '12', 'n/a']);
    expect(nums.values.find((v) => v.text === '10').count).toBe(2);
  });
  it("leaves out rows hidden by the other columns' conditions, not by its own", () => {
    const wb = make();
    let f = withCondition(base(wb), 3, num('gt', 100)); // rows 3 and 5 pass
    f = withCondition(f, 1, text('contains', 'zzz')); // its own condition must not narrow its own list
    const list = distinctValues(sheetOf(wb), f, 1, null);
    expect(list.values.map((v) => v.text)).toEqual(['Augmentin', 'panadol Extra']);
    expect(list.blanks).toBe(0);
  });
  it('puts numbers before text however they are mixed', () => {
    const wb = make([
      { r: 2, c: 5, value: 'b' },
      { r: 3, c: 5, value: 5 },
      { r: 4, c: 5, value: 'a' },
      { r: 5, c: 5, value: 1 },
      { r: 6, c: 5, value: 'C' },
      { r: 7, c: 5, value: 20 },
    ]);
    expect(distinctValues(sheetOf(wb), base(wb), 5, null).values.map((v) => v.text)).toEqual(['1', '5', '20', 'a', 'b', 'C']);
  });
  it('is cut at 500 entries and says so', () => {
    // a plain sheet-like object: the first grid has fewer rows than this needs
    const rows = Array.from({ length: MAX_LIST_VALUES + 6 }, (_, i) => i + 1);
    const cells = new Map(rows.slice(1).map((r) => [`${r}:1`, { r, c: 1, value: `v${r}`, formula: null, style_id: null }]));
    const sheet = { row_order: rows, col_order: [1], cells, styles: new Map() };
    const out = distinctValues(sheet, { v: 1, top: 1, bottom: rows.length, header: true, conditions: {} }, 1, null);
    expect(out.values).toHaveLength(MAX_LIST_VALUES);
    expect(out.truncated).toBe(true);
    const exact = { ...sheet, row_order: rows.slice(0, MAX_LIST_VALUES + 1) };
    const none = distinctValues(exact, { v: 1, top: 1, bottom: MAX_LIST_VALUES + 1, header: true, conditions: {} }, 1, null);
    expect(none.values).toHaveLength(MAX_LIST_VALUES);
    expect(none.truncated).toBe(false);
  });
  it('can be searched', () => {
    const list = [{ text: 'Panadol' }, { text: 'Brufen' }, { text: 'panadol Extra' }];
    expect(searchValues(list, ' PANA ')).toEqual([{ text: 'Panadol' }, { text: 'panadol Extra' }]);
    expect(searchValues(list, '')).toBe(list);
    expect(searchValues(list, undefined)).toBe(list);
    expect(searchValues(list, 'zzz')).toEqual([]);
  });
});

describe('nothing is written into a row you cannot see', () => {
  const setCells = (cells) => [buildOp('set_cells', { sheet_id: SHEET, base_seq: 1, cells })];
  function filtered() {
    const wb = make();
    const filter = withCondition(base(wb), 3, num('gt', 100)); // rows 3 and 5 stay; 2, 4, 6, 7 are hidden
    const sheet = sheetOf(wb);
    return { sheet, filter, hidden: evaluateFilter(sheet, filter, null).hidden };
  }
  it('refuses a change of value into a hidden row', () => {
    const { sheet, filter, hidden } = filtered();
    const out = filterGuard(
      sheet,
      filter,
      hidden,
      setCells([
        { r: 3, c: 2, value: 9 },
        { r: 4, c: 2, value: 9 },
      ]),
    );
    expect(out).toEqual({ ok: false, error: HIDDEN_BY_FILTER });
  });
  it('refuses a new formula and a cleared cell in a hidden row', () => {
    const { sheet, filter, hidden } = filtered();
    expect(filterGuard(sheet, filter, hidden, setCells([{ r: 2, c: 4, formula: '=1' }])).ok).toBe(false);
    expect(filterGuard(sheet, filter, hidden, setCells([{ r: 2, c: 2, value: null }])).ok).toBe(false);
  });
  it('allows a change of value in a visible row', () => {
    const { sheet, filter, hidden } = filtered();
    expect(filterGuard(sheet, filter, hidden, setCells([{ r: 3, c: 2, value: 9 }])).ok).toBe(true);
  });
  it('allows a write that only changes the format, even in a hidden row', () => {
    const { sheet, filter, hidden } = filtered();
    expect(
      filterGuard(
        sheet,
        filter,
        hidden,
        setCells([
          { r: 2, c: 2, value: 10, style_id: null },
          { r: 2, c: 1, value: 'Panadol' },
        ]),
      ).ok,
    ).toBe(true);
    expect(filterGuard(sheet, filter, hidden, setCells([{ r: 2, c: 9, value: null }])).ok).toBe(true); // an empty cell stays empty
  });
  it('refuses deleting or restoring hidden rows, allows visible ones', () => {
    const { sheet, filter, hidden } = filtered();
    expect(filterGuard(sheet, filter, hidden, [buildOp('delete_rows', { sheet_id: SHEET, ids: [3, 4] })]).ok).toBe(false);
    expect(filterGuard(sheet, filter, hidden, [buildOp('restore_rows', { sheet_id: SHEET, ids: [6] })]).ok).toBe(false);
    expect(filterGuard(sheet, filter, hidden, [buildOp('delete_rows', { sheet_id: SHEET, ids: [3, 5] })]).ok).toBe(true);
  });
  it('refuses inserting rows inside the block, allows them above and below it', () => {
    const { sheet, filter, hidden } = filtered();
    const ins = (after) => [buildOp('insert_rows', { sheet_id: SHEET, ids: [1000], after })];
    expect(filterGuard(sheet, filter, hidden, ins(3)).ok).toBe(false); // between rows 3 and 4
    expect(filterGuard(sheet, filter, hidden, ins(1)).ok).toBe(false); // right under the header, inside
    expect(filterGuard(sheet, filter, hidden, ins(7)).ok).toBe(true); // below the last row of the block
    expect(filterGuard(sheet, filter, hidden, ins(null)).ok).toBe(true); // above the block
    expect(filterGuard(sheet, filter, hidden, ins(8)).ok).toBe(true); // outside
  });
  it('refuses an insert inside the block even when nothing is hidden right now', () => {
    const wb = make();
    const filter = base(wb);
    const ops = [buildOp('insert_rows', { sheet_id: SHEET, ids: [1000], after: 3 })];
    expect(filterGuard(sheetOf(wb), filter, new Set(), ops).ok).toBe(false);
  });
  it('lets everything through when there is no filter or nothing is hidden', () => {
    const { sheet, filter } = filtered();
    expect(filterGuard(sheet, null, new Set([2]), setCells([{ r: 2, c: 2, value: 1 }])).ok).toBe(true);
    expect(filterGuard(sheet, filter, new Set(), setCells([{ r: 2, c: 2, value: 1 }])).ok).toBe(true);
    expect(filterGuard(sheet, filter, undefined, setCells([{ r: 2, c: 2, value: 1 }])).ok).toBe(true);
  });
  it('lets sorting, resizing and style tables through', () => {
    const { sheet, filter, hidden } = filtered();
    const ops = [
      buildOp('sort_range', { sheet_id: SHEET, cells: [{ r: 2, c: 2, value: 1 }] }),
      buildOp('resize', { sheet_id: SHEET, rows: { 2: 0 } }),
      buildOp('set_styles', { sheet_id: SHEET, styles: [] }),
    ];
    expect(filterGuard(sheet, filter, hidden, ops).ok).toBe(true);
  });
});

describe('session storage', () => {
  const fake = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
  };
  const filter = { v: 1, top: 1, bottom: 7, header: true, conditions: { 3: { kind: 'empty' } } };
  it('keeps a filter per workbook and sheet', () => {
    const s = fake();
    expect(saveFilter(s, 'wb1', 'sh1', filter)).toBe(true);
    expect(loadFilter(s, 'wb1', 'sh1')).toEqual(filter);
    expect(loadFilter(s, 'wb1', 'sh2')).toBeNull();
    expect(loadFilter(s, 'wb2', 'sh1')).toBeNull();
    expect(storageKey('wb1', 'sh1')).toBe('ws-filter:wb1:sh1');
  });
  it('removes it when saved as nothing', () => {
    const s = fake();
    saveFilter(s, 'a', 'b', filter);
    expect(saveFilter(s, 'a', 'b', null)).toBe(true);
    expect(s.m.size).toBe(0);
  });
  it('ignores nonsense, a missing store and a store that throws', () => {
    const s = fake();
    s.setItem(storageKey('a', 'b'), '{not json');
    expect(loadFilter(s, 'a', 'b')).toBeNull();
    s.setItem(storageKey('a', 'b'), JSON.stringify({ v: 1, top: 'x' }));
    expect(loadFilter(s, 'a', 'b')).toBeNull();
    s.setItem(storageKey('a', 'b'), '');
    expect(loadFilter(s, 'a', 'b')).toBeNull();
    expect(loadFilter(null, 'a', 'b')).toBeNull();
    expect(saveFilter(null, 'a', 'b', filter)).toBe(false);
    const full = {
      getItem() {
        throw new Error('no');
      },
      setItem() {
        throw new Error('full');
      },
      removeItem() {
        throw new Error('no');
      },
    };
    expect(loadFilter(full, 'a', 'b')).toBeNull();
    expect(saveFilter(full, 'a', 'b', filter)).toBe(false);
  });
});

describe('the line above the grid', () => {
  it('says how many rows are shown', () => {
    expect(summaryText(12, 40)).toBe('12 of 40 rows shown');
    expect(summaryText(1234, 10000)).toBe('1,234 of 10,000 rows shown');
    expect(summaryText(0, 6)).toBe('0 of 6 rows shown');
  });
});

describe('what the dialog collects', () => {
  it('reads a typed number the way people write it', () => {
    expect(parseTypedNumber('1,200')).toBe(1200);
    expect(parseTypedNumber(' 85.5 ')).toBe(85.5);
    expect(parseTypedNumber('-3')).toBe(-3);
    expect(parseTypedNumber('.5')).toBe(0.5);
    expect(parseTypedNumber('7.')).toBe(7);
    for (const bad of ['', ' ', 'abc', '1e3', '1.2.3', '--1', '12abc', null, undefined, '0x10', 'Infinity'])
      expect(parseTypedNumber(bad)).toBeNull();
  });
  it('builds each kind of condition', () => {
    expect(conditionFromInput('text:begins', { text: 'Pan' })).toEqual({
      ok: true,
      condition: { kind: 'text', op: 'begins', text: 'Pan' },
    });
    expect(conditionFromInput('number:gt', { a: '1,000' })).toEqual({ ok: true, condition: { kind: 'number', op: 'gt', a: 1000 } });
    expect(conditionFromInput('number:between', { a: '9', b: '2' })).toEqual({
      ok: true,
      condition: { kind: 'number', op: 'between', a: 2, b: 9 },
    });
    expect(conditionFromInput('empty')).toEqual({ ok: true, condition: { kind: 'empty' } });
    expect(conditionFromInput('notEmpty')).toEqual({ ok: true, condition: { kind: 'notEmpty' } });
    expect(conditionFromInput('values', { allow: ['a'], blanks: true })).toEqual({
      ok: true,
      condition: { kind: 'values', allow: ['a'], blanks: true },
    });
  });
  it('everything ticked means nothing to filter by; nothing ticked is still a filter', () => {
    expect(conditionFromInput('values', { allow: ['a', 'b'], blanks: true, everything: true })).toEqual({ ok: true, condition: null });
    expect(conditionFromInput('values', { allow: [], blanks: false })).toEqual({
      ok: true,
      condition: { kind: 'values', allow: [], blanks: false },
    });
  });
  it('says what is missing', () => {
    expect(conditionFromInput('text:contains', { text: '' }).error).toBe('Type the text to look for.');
    expect(conditionFromInput('number:lt', { a: 'x' }).error).toBe('Type a number.');
    expect(conditionFromInput('number:between', { a: '1', b: '' }).error).toBe('Type the second number too.');
    expect(conditionFromInput('bogus').error).toBe('Choose how to filter.');
    expect(conditionFromInput('text:regex', { text: 'a' }).ok).toBe(false);
    expect(conditionFromInput('number:near', { a: '1' }).ok).toBe(false);
  });
  it('every choice builds something and maps back to itself', () => {
    for (const [choice] of FILTER_CHOICES) {
      const r = conditionFromInput(choice, { text: 'x', a: '1', b: '2', allow: ['x'], blanks: false });
      expect(r.ok).toBe(true);
      expect(choiceOf(r.condition)).toBe(choice);
    }
    expect(choiceOf(null)).toBe('values');
  });
});
