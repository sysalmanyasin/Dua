import { describe, expect, it } from 'vitest';
import { copyBlock, formatTable, MAX_PASTE_CELLS, parseTable, pasteClip, pasteTable } from '../../js/modules/workspace/domain/clipboard.js';
import { applyOps, buildOp, createWorkbook, findSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';
import { moveRefs } from '../../js/modules/workspace/domain/formulas/rewrite.js';

const SHEET = '0a000000-0000-4000-8000-0000000000e1';
const OTHER = '0a000000-0000-4000-8000-0000000000e2';

function make(cells = [], styles = []) {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'One' }), buildOp('add_sheet', { sheet_id: OTHER, name: 'Two' })]);
  if (styles.length) applyOps(wb, [buildOp('set_styles', { sheet_id: SHEET, styles })]);
  if (cells.length) applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
  return wb;
}
// cell at 1-based row r and column c; the first 100 rows and 26 columns have ids 1.. in order
const cell = (r, c, extra) => ({ r, c, ...extra });
const sheetOf = (wb, id = SHEET) => findSheet(wb, id);
const get = (wb, r, c, id = SHEET) => sheetOf(wb, id).cells.get(`${r}:${c}`);
const block = (sheet, r1, c1, r2, c2) => ({
  r1: r1 - 1,
  c1: c1 - 1,
  rowIds: sheet.row_order.slice(r1 - 1, r2),
  colIds: sheet.col_order.slice(c1 - 1, c2),
});
function run(wb, result) {
  expect(result.ok).toBe(true);
  if (result.ops.length) {
    const { results } = applyOps(wb, result.ops);
    for (const r of results) expect(r.status).toBe('applied');
  }
}

describe('parseTable / formatTable', () => {
  it('reads tabs and line breaks, any style of line end, ignoring one final break', () => {
    expect(parseTable('a\tb\nc\td')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseTable('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseTable('a\rb')).toEqual([['a'], ['b']]);
    expect(parseTable('x')).toEqual([['x']]);
    expect(parseTable('')).toEqual([]);
  });
  it('keeps empty cells and empty rows', () => {
    expect(parseTable('a\t\tc\n\nd')).toEqual([['a', '', 'c'], [''], ['d']]);
    expect(parseTable('\t')).toEqual([['', '']]);
  });
  it('reads quoted cells: tabs, line breaks and doubled quotes stay inside', () => {
    expect(parseTable('"a\tb"\t"line1\nline2"\t"say ""hi"""')).toEqual([['a\tb', 'line1\nline2', 'say "hi"']]);
  });
  it('a quote in the middle of a cell is just a quote', () => {
    expect(parseTable('5" pipe\tb')).toEqual([['5" pipe', 'b']]);
  });
  it('round trips what it writes', () => {
    const rows = [
      ['a', 'b\tc', 'd"e'],
      ['', 'x\ny', '00123'],
    ];
    expect(parseTable(formatTable(rows))).toEqual(rows);
    expect(formatTable([['a b', 'c']])).toBe('a b\tc');
  });
});

describe('copyBlock', () => {
  it('records formulas, results, text and formats, and builds the plain text', () => {
    const wb = make(
      [cell(1, 1, { value: 5, style_id: 1 }), cell(1, 2, { formula: '=A1*2' }), cell(2, 1, { value: 'x\ty' })],
      [{ style_id: 1, style: { weight: 'bold' } }],
    );
    const s = sheetOf(wb);
    const out = copyBlock(s, block(s, 1, 1, 2, 2), createSheetCalc(s));
    expect(out.ok).toBe(true);
    expect(out.clip.cells[0][0]).toMatchObject({ value: 5, formula: null, style: { weight: 'bold' } });
    expect(out.clip.cells[0][1]).toMatchObject({ formula: '=A1*2', result: 10 });
    expect(out.clip.cells[1][1]).toBeNull();
    expect(out.clip.text).toBe('5\t10\n"x\ty"\t');
  });
  it('refuses a block over the limit', () => {
    const s = sheetOf(make());
    const huge = { r1: 0, c1: 0, rowIds: new Array(MAX_PASTE_CELLS + 1).fill(1), colIds: [1] };
    expect(copyBlock(s, huge).ok).toBe(false);
  });
});

describe('paste (internal copy)', () => {
  it('copy =A1+B1 from C1 to C2 gives =A2+B2; $ parts stay; the formats come along', () => {
    const wb = make([cell(1, 3, { formula: '=A1+B1+$A$1+A$1', style_id: 1 })], [{ style_id: 1, style: { bg: '#ffeecc' } }]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 3, 1, 3), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 1, col: 2 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 2, 3)).toMatchObject({ formula: '=A2+B2+$A$1+A$1' });
    expect(sheetOf(wb).styles.get(get(wb, 2, 3).style_id)).toEqual({ bg: '#ffeecc' });
    expect(get(wb, 1, 3).formula).toBe('=A1+B1+$A$1+A$1'); // the original is untouched
  });
  it('copies a block, moving every formula by the same offset', () => {
    const wb = make([
      cell(1, 1, { value: 1 }),
      cell(1, 2, { value: 2 }),
      cell(2, 1, { formula: '=A1+B1' }),
      cell(2, 2, { formula: '=B1*2' }),
    ]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 2, 2), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 4, col: 3 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 5, 1)).toBeUndefined();
    expect(get(wb, 5, 4)).toMatchObject({ value: 1 });
    expect(get(wb, 6, 4)).toMatchObject({ formula: '=D5+E5' });
    expect(get(wb, 6, 5)).toMatchObject({ formula: '=E5*2' });
  });
  it('a reference pushed off the sheet becomes #REF!', () => {
    const wb = make([cell(2, 2, { formula: '=A1' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 2, 2, 2, 2), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 0, col: 0 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 1, 1).formula).toBe('=#REF!');
  });
  it('blank cells in the copy clear what was there', () => {
    const wb = make([cell(1, 1, { value: 'a' }), cell(5, 1, { value: 'old' }), cell(5, 2, { value: 'old2' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 2), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 4, col: 0 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 5, 1).value).toBe('a');
    expect(get(wb, 5, 2)?.value ?? null).toBeNull();
  });
  it('one copied cell fills a selected block; a block fills a selection that is a whole multiple', () => {
    const wb = make([cell(1, 1, { value: 7 })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 1), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 2, col: 1 }, { target: { rows: 3, cols: 2 }, baseSeq: wb.head_seq }));
    for (const r of [3, 4, 5]) for (const c of [2, 3]) expect(get(wb, r, c).value).toBe(7);
    expect(get(wb, 6, 2)).toBeUndefined();
  });
  it('values only: a formula pastes as its result; the target keeps its own format', () => {
    const wb = make(
      [cell(1, 1, { value: 4 }), cell(1, 2, { formula: '=A1*3' }), cell(3, 2, { value: 'x', style_id: 1 })],
      [{ style_id: 1, style: { weight: 'bold' } }],
    );
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 2, 1, 2), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 2, col: 1 }, { mode: 'values', baseSeq: wb.head_seq }));
    expect(get(wb, 3, 2)).toMatchObject({ value: 12, formula: null, style_id: 1 });
  });
  it('values only: an error result is pasted as its text', () => {
    const wb = make([cell(1, 1, { formula: '=1/0' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 1), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 1, col: 0 }, { mode: 'values', baseSeq: wb.head_seq }));
    expect(get(wb, 2, 1).value).toBe('#DIV/0!');
  });
  it('formats only: the target keeps its content and takes the format', () => {
    const wb = make(
      [cell(1, 1, { value: 'src', style_id: 1 }), cell(3, 1, { value: 'keep me' })],
      [{ style_id: 1, style: { weight: 'bold', bg: '#ffeecc' } }],
    );
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 1), createSheetCalc(s));
    run(wb, pasteClip(s, clip, { row: 2, col: 0 }, { mode: 'formats', baseSeq: wb.head_seq }));
    expect(get(wb, 3, 1)).toMatchObject({ value: 'keep me' });
    expect(sheetOf(wb).styles.get(get(wb, 3, 1).style_id)).toEqual({ weight: 'bold', bg: '#ffeecc' });
  });
  it('pastes to another sheet, adding the formats it needs there', () => {
    const wb = make([cell(1, 1, { value: 'a', style_id: 1 })], [{ style_id: 1, style: { weight: 'bold' } }]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 1), createSheetCalc(s));
    const other = sheetOf(wb, OTHER);
    run(wb, pasteClip(other, clip, { row: 0, col: 0 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 1, 1, OTHER).value).toBe('a');
    expect(sheetOf(wb, OTHER).styles.get(get(wb, 1, 1, OTHER).style_id)).toEqual({ weight: 'bold' });
  });
  it('refuses a paste that runs past the last row or column, saying how far, and writes nothing', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(2, 1, { value: 2 }), cell(1, 2, { value: 3 })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 2, 2), createSheetCalc(s));
    const r = pasteClip(s, clip, { row: 99, col: 25 }, { baseSeq: wb.head_seq });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('1 row and 1 column more');
    expect(r.error).toContain('Nothing was pasted');
  });
  it('splits a big paste into operations of at most 2,000 cells', () => {
    const wb = make();
    const s = sheetOf(wb);
    const rows = Array.from({ length: 50 }, (_, i) => Array.from({ length: 26 }, (_, j) => `${i}-${j}`));
    const r = pasteTable(s, rows, { row: 0, col: 0 }, { baseSeq: wb.head_seq });
    expect(r.written).toBe(1300);
    expect(r.ops).toHaveLength(1);
    const wide = make();
    const big = Array.from({ length: 100 }, (_, i) => Array.from({ length: 26 }, (_, j) => `${i}${j}`));
    const r2 = pasteTable(sheetOf(wide), big, { row: 0, col: 0 }, { baseSeq: wide.head_seq });
    expect(r2.written).toBe(2600);
    expect(r2.ops).toHaveLength(2);
    expect(r2.ops.every((op) => op.payload.cells.length <= 2000)).toBe(true);
  });
});

describe('cut and paste (move)', () => {
  it('moves the cells, empties the old place and rewrites every formula that pointed at them', () => {
    const wb = make(
      [
        cell(1, 1, { value: 10, style_id: 1 }),
        cell(1, 2, { value: 20 }),
        cell(3, 1, { formula: '=A1+B1' }),
        cell(3, 2, { formula: '=SUM(A1:B1)' }),
        cell(4, 1, { formula: '=A1:B1' }),
      ],
      [{ style_id: 1, style: { weight: 'bold' } }],
    );
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 2), createSheetCalc(s), { cut: true });
    run(wb, pasteClip(s, clip, { row: 5, col: 4 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 1, 1)?.value ?? null).toBeNull();
    expect(get(wb, 1, 1)?.style_id ?? null).toBeNull();
    expect(get(wb, 6, 5)).toMatchObject({ value: 10 });
    expect(sheetOf(wb).styles.get(get(wb, 6, 5).style_id)).toEqual({ weight: 'bold' });
    expect(get(wb, 6, 6)).toMatchObject({ value: 20 });
    expect(get(wb, 3, 1).formula).toBe('=E6+F6');
    expect(get(wb, 3, 2).formula).toBe('=SUM(E6:F6)');
    const calc = createSheetCalc(sheetOf(wb));
    expect(calc.get(3, 1)).toBe(30); // the answer did not change
  });
  it('a moved formula keeps pointing at the same cells (unlike a copied one), but follows cells moved with it', () => {
    const wb = make([cell(1, 1, { value: 1 }), cell(1, 2, { formula: '=A1+Z9' }), cell(1, 3, { formula: '=B1' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 2), createSheetCalc(s), { cut: true });
    run(wb, pasteClip(s, clip, { row: 3, col: 0 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 4, 2).formula).toBe('=A4+Z9'); // A1 moved with it, Z9 did not
    expect(get(wb, 1, 3).formula).toBe('=B4');
  });
  it('a range that is only partly moved is left alone', () => {
    expect(moveRefs('=SUM(A1:C1)', { r1: 0, c1: 0, r2: 0, c2: 1 }, 5, 0)).toBe('=SUM(A1:C1)');
    expect(moveRefs('=SUM(A1:B1)', { r1: 0, c1: 0, r2: 0, c2: 1 }, 5, 0)).toBe('=SUM(A6:B6)');
    expect(moveRefs('=$A$1+B2', { r1: 0, c1: 0, r2: 0, c2: 0 }, 1, 1)).toBe('=$B$2+B2');
    expect(moveRefs('not a formula', { r1: 0, c1: 0, r2: 0, c2: 0 }, 1, 1)).toBe('not a formula');
  });
  it('overlapping source and target works (move one cell down)', () => {
    const wb = make([cell(1, 1, { value: 'a' }), cell(2, 1, { value: 'b' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 2, 1), createSheetCalc(s), { cut: true });
    run(wb, pasteClip(s, clip, { row: 1, col: 0 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 1, 1)?.value ?? null).toBeNull();
    expect(get(wb, 2, 1).value).toBe('a');
    expect(get(wb, 3, 1).value).toBe('b');
  });
  it('moving onto the same place sends nothing', () => {
    const wb = make([cell(1, 1, { value: 'a' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 1), createSheetCalc(s), { cut: true });
    expect(pasteClip(s, clip, { row: 0, col: 0 }, { baseSeq: wb.head_seq })).toMatchObject({ ok: true, ops: [] });
  });
  it('refuses to move to another sheet, and says what to do', () => {
    const wb = make([cell(1, 1, { value: 'a' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 1, 1), createSheetCalc(s), { cut: true });
    const r = pasteClip(sheetOf(wb, OTHER), clip, { row: 0, col: 0 }, { baseSeq: wb.head_seq });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('inside one sheet');
  });
});

describe('paste text from outside', () => {
  it('reads each cell as if it had been typed: numbers, text that looks like numbers, booleans, formulas, blanks', () => {
    const wb = make([cell(1, 2, { value: 'old' })]);
    const s = sheetOf(wb);
    const rows = parseTable("42\t00123\tTRUE\n=A1+1\t\t8901234567890\n-3.5\t1,200\t'7");
    const r = pasteTable(s, rows, { row: 0, col: 0 }, { baseSeq: wb.head_seq });
    run(wb, r);
    expect(get(wb, 1, 1).value).toBe(42);
    expect(get(wb, 1, 2).value).toBe('00123'); // leading zeros kept
    expect(get(wb, 1, 3).value).toBe(true);
    expect(get(wb, 2, 1)).toMatchObject({ formula: '=A1+1', value: null });
    expect(get(wb, 2, 2)?.value ?? null).toBeNull();
    expect(get(wb, 2, 3).value).toBe(8901234567890); // a 13-digit number
    expect(get(wb, 3, 1).value).toBe(-3.5);
    expect(get(wb, 3, 2).value).toBe('1,200');
    expect(get(wb, 3, 3).value).toBe('7');
  });
  it('keeps the cell format it lands on', () => {
    const wb = make([cell(1, 1, { value: 'x', style_id: 1 })], [{ style_id: 1, style: { weight: 'bold' } }]);
    const s = sheetOf(wb);
    run(wb, pasteTable(s, [['y']], { row: 0, col: 0 }, { baseSeq: wb.head_seq }));
    expect(get(wb, 1, 1)).toMatchObject({ value: 'y', style_id: 1 });
  });
  it('a cell that starts with = but cannot be read is kept as text and counted, never dropped', () => {
    const wb = make();
    const s = sheetOf(wb);
    const r = pasteTable(s, [['=1+'], ['=A1']], { row: 0, col: 0 }, { baseSeq: wb.head_seq });
    run(wb, r);
    expect(get(wb, 1, 1).value).toBe('=1+');
    expect(get(wb, 2, 1).formula).toBe('=A1');
    expect(r.notes[0]).toContain('1 cell started with =');
  });
  it('one pasted value fills a selected block', () => {
    const wb = make();
    const s = sheetOf(wb);
    run(wb, pasteTable(s, [['z']], { row: 0, col: 0 }, { target: { rows: 2, cols: 2 }, baseSeq: wb.head_seq }));
    expect([get(wb, 1, 1), get(wb, 1, 2), get(wb, 2, 1), get(wb, 2, 2)].map((c) => c.value)).toEqual(['z', 'z', 'z', 'z']);
  });
  it('refuses text that is too long for a cell, or too big, or past the sheet, and writes nothing', () => {
    const wb = make();
    const s = sheetOf(wb);
    const long = pasteTable(s, [['x'.repeat(40000)]], { row: 0, col: 0 }, { baseSeq: wb.head_seq });
    expect(long.ok).toBe(false);
    expect(long.error).toContain('32,767');
    expect(pasteTable(s, [['a', 'b']], { row: 0, col: 25 }, { baseSeq: wb.head_seq }).error).toContain('1 column more');
    expect(pasteTable(s, [], { row: 0, col: 0 }, { baseSeq: wb.head_seq }).error).toContain('nothing to paste');
  });
  it('does not rewrite cells whose content would not change', () => {
    const wb = make([cell(1, 1, { value: 5 })]);
    const s = sheetOf(wb);
    const r = pasteTable(s, [['5']], { row: 0, col: 0 }, { baseSeq: wb.head_seq });
    expect(r.written).toBe(0);
    expect(r.ops).toHaveLength(0);
  });
});

describe('the limits', () => {
  const fake = (rows, cols, filled = 0) => ({
    id: SHEET,
    row_order: Array.from({ length: rows }, (_, i) => i + 1),
    col_order: Array.from({ length: cols }, (_, i) => i + 1),
    cells: new Map(
      Array.from({ length: filled }, (_, i) => [`${100000 + i}:1`, { r: 100000 + i, c: 1, value: 1, formula: null, style_id: null }]),
    ),
    styles: new Map(),
  });
  it('refuses text bigger than 20,000 cells, whole', () => {
    const r = pasteTable(
      fake(30000, 1),
      Array.from({ length: 20001 }, () => ['x']),
      { row: 0, col: 0 },
      { baseSeq: 1 },
    );
    expect(r.ok).toBe(false);
    expect(r.error).toContain('too big to paste');
    const ok = pasteTable(
      fake(30000, 1),
      Array.from({ length: 20000 }, () => ['x']),
      { row: 0, col: 0 },
      { baseSeq: 1 },
    );
    expect(ok.ok).toBe(true);
    expect(ok.ops).toHaveLength(10); // 2,000 cells in each operation
  });
  it('refuses a paste that would pass 50,000 filled cells, whole', () => {
    const r = pasteTable(fake(100, 26, 49999), [['a', 'b']], { row: 0, col: 0 }, { baseSeq: 1 });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('50,000 filled cells');
    expect(pasteTable(fake(100, 26, 49998), [['a', 'b']], { row: 0, col: 0 }, { baseSeq: 1 }).ok).toBe(true);
  });
  it('a cut that would end past the last row is refused', () => {
    const wb = make([cell(1, 1, { value: 'a' }), cell(2, 1, { value: 'b' })]);
    const s = sheetOf(wb);
    const { clip } = copyBlock(s, block(s, 1, 1, 2, 1), createSheetCalc(s), { cut: true });
    const r = pasteClip(s, clip, { row: 99, col: 0 }, { baseSeq: wb.head_seq });
    expect(r.ok).toBe(false);
    expect(r.error).toContain('1 row more');
  });
});
