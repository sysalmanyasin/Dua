import { describe, expect, it } from 'vitest';
import {
  buildPrintModel,
  fitScale,
  fitWarning,
  MAX_PRINT_CELLS,
  measurePrint,
  naturalWidth,
  printArea,
  printedAt,
  PRINT_WIDTH,
} from '../../js/modules/workspace/domain/printLayout.js';
import { applyOps, buildOp, createWorkbook, findSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createSheetCalc } from '../../js/modules/workspace/domain/formulas/sheetCalc.js';

const SHEET = '0a000000-0000-4000-8000-0000000000d1';
function sheetWith(cells, { styles = [], ops = [] } = {}) {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock take' })]);
  if (styles.length) applyOps(wb, [buildOp('set_styles', { sheet_id: SHEET, styles })]);
  applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
  if (ops.length)
    applyOps(
      wb,
      ops.map((o) => ({ ...o, payload: { sheet_id: SHEET, ...o.payload } })),
    );
  return findSheet(wb, SHEET);
}
const model = (sheet, options = {}) => {
  const out = buildPrintModel(sheet, createSheetCalc(sheet), options);
  return out.ok ? out.model : out;
};
const grid = [
  { r: 1, c: 1, value: 'Item' },
  { r: 1, c: 2, value: 'Qty' },
  { r: 2, c: 1, value: 'Panadol' },
  { r: 2, c: 2, value: 10 },
  { r: 3, c: 1, value: 'Brufen' },
  { r: 3, c: 2, formula: '=B2*2' },
];

describe('the time it was printed', () => {
  it('is in Pakistan time', () => {
    expect(printedAt(new Date('2026-12-12T09:05:00Z'))).toBe('12 Dec 2026, 14:05'); // UTC+5
    expect(printedAt(new Date('2026-12-12T20:30:00Z'))).toBe('13 Dec 2026, 01:30'); // over midnight
    expect(printedAt(new Date('2026-06-01T00:00:00Z'))).toBe('1 Jun 2026, 05:00');
  });
});

describe('what is printed', () => {
  it('the used part from A1; formula results; empty cells have no look', () => {
    const s = sheetWith(grid);
    const m = model(s);
    expect(m.rows.map((r) => r.cells.map((c) => c.text))).toEqual([
      ['Item', 'Qty'],
      ['Panadol', '10'],
      ['Brufen', '20'],
    ]);
    expect(m.rows.map((r) => r.label)).toEqual(['1', '2', '3']);
    expect(m.colLabels).toEqual(['A', 'B']);
    expect(m.rows[0].height).toBe(28);
    const tall = model(sheetWith(grid, { ops: [buildOp('resize', { rows: { 2: 50 }, cols: {} })] }));
    expect(tall.rows.map((r) => r.height)).toEqual([28, 50, 28]); // a row's own height
    expect(m.colWidths).toEqual([96, 96]);
  });
  it('a styled cell counts as used even when empty', () => {
    const s = sheetWith(
      [
        { r: 1, c: 1, value: 'a' },
        { r: 2, c: 3, value: null, style_id: 1 },
      ],
      { styles: [{ style_id: 1, style: { bg: '#ffeeaa' } }] },
    );
    expect(printArea(s)).toMatchObject({ ok: true });
    expect(printArea(s).rowIds).toHaveLength(2);
    expect(printArea(s).colIds).toHaveLength(3);
  });
  it('an empty sheet says so', () => {
    expect(printArea(sheetWith([{ r: 1, c: 1, value: null }]))).toEqual({ ok: false, error: 'This sheet has nothing in it to print.' });
  });
  it('a selection prints just those cells, in the selection order', () => {
    const s = sheetWith(grid);
    const m = model(s, { range: { rowIds: [3, 2], colIds: [2, 1] } });
    expect(m.rows.map((r) => r.cells.map((c) => c.text))).toEqual([
      ['20', 'Brufen'],
      ['10', 'Panadol'],
    ]);
    expect(m.rows.map((r) => r.label)).toEqual(['3', '2']); // the real row numbers
    expect(m.colLabels).toEqual(['B', 'A']);
  });
  it('leaves out rows hidden by hand, columns hidden by hand and rows a filter hides', () => {
    const s = sheetWith(grid, { ops: [buildOp('resize', { rows: { 2: 0 }, cols: { 2: 0 } })] });
    const m = model(s);
    expect(m.rows.map((r) => r.cells.map((c) => c.text))).toEqual([['Item'], ['Brufen']]);
    const out = buildPrintModel(sheetWith(grid), null, { hidden: new Set([3]) });
    expect(out.left).toBe(1);
    expect(out.model.rows.map((r) => r.label)).toEqual(['1', '2']);
  });
  it('nothing left is an error in words', () => {
    const s = sheetWith(grid, { ops: [buildOp('resize', { rows: { 1: 0, 2: 0, 3: 0 } })] });
    expect(printArea(s)).toEqual({ ok: false, error: 'Everything there is hidden, so there is nothing to print.' });
    expect(printArea(sheetWith(grid), { range: { rowIds: [2], colIds: [1] }, hidden: new Set([2]) }).ok).toBe(false);
  });
  it('refuses more than 100,000 cells and says how many', () => {
    const s = sheetWith([{ r: 1, c: 1, value: 'a' }]);
    s.row_order = Array.from({ length: 10000 }, (_, i) => i + 1);
    s.col_order = Array.from({ length: 11 }, (_, i) => i + 1);
    expect(printArea(s, { range: { rowIds: s.row_order, colIds: s.col_order } })).toEqual({
      ok: false,
      error:
        'That is 110,000 cells (10,000 rows by 11 columns). Printing is limited to 100,000 cells at once: select part of the sheet and print that.',
    });
    s.col_order = s.col_order.slice(0, 10);
    expect(printArea(s, { range: { rowIds: s.row_order, colIds: s.col_order } }).ok).toBe(true);
    expect(MAX_PRINT_CELLS).toBe(100000);
  });
});

describe('how a cell looks on paper', () => {
  const styles = [
    {
      style_id: 1,
      style: { weight: 'bold', italic: true, underline: true, strike: true, size: 16, color: '#112233', bg: '#ffeeaa', font: 'naskh' },
    },
    { style_id: 2, style: { halign: 'center', valign: 'top', wrap: true, borders: { top: 'thin', left: 'thick' } } },
    { style_id: 3, style: { numfmt: { type: 'currency', currency: 'PKR', decimals: 2 } } },
    { style_id: 4, style: { numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } } },
  ];
  const cells = [
    { r: 1, c: 1, value: 'A', style_id: 1 },
    { r: 1, c: 2, value: 'long text', style_id: 2 },
    { r: 1, c: 3, value: 1200.5, style_id: 3 },
    { r: 1, c: 4, value: 46086, style_id: 4 },
    { r: 1, c: 5, value: 5 },
    { r: 1, c: 6, value: 'plain' },
  ];
  it('uses the same look the grid draws, as a table cell', () => {
    const m = model(sheetWith(cells, { styles }));
    const [a, b, price, date, num, plain] = m.rows[0].cells;
    expect(a.css).toMatchObject({
      fontWeight: '700',
      fontStyle: 'italic',
      textDecoration: 'underline line-through',
      fontSize: '16px',
      color: '#112233',
      backgroundColor: '#ffeeaa',
    });
    expect(a.css.fontFamily).toContain('Noto Naskh Arabic');
    expect(a.css.justifyContent).toBeUndefined(); // flexbox words are turned into table-cell words
    expect(a.css).toMatchObject({ textAlign: 'left', verticalAlign: 'middle', whiteSpace: 'nowrap', overflow: 'hidden' });
    expect(b.css).toMatchObject({
      textAlign: 'center',
      verticalAlign: 'top',
      whiteSpace: 'pre-wrap',
      borderTop: '1px solid #1f2933',
      borderLeft: '3px solid #1f2933',
    });
    expect(b.css.overflow).toBeUndefined(); // a wrapped cell grows
    expect([price.text, date.text]).toEqual(['PKR 1,200.50', '05/03/2026']);
    expect(num.css.textAlign).toBe('right'); // numbers to the right
    expect(plain.css.textAlign).toBe('left');
  });
  it('an unstyled empty cell has no css at all', () => {
    const m = model(
      sheetWith([
        { r: 1, c: 1, value: 'a' },
        { r: 2, c: 2, value: 'b' },
      ]),
    );
    expect(m.rows[0].cells[1]).toEqual({ text: '', kind: 'empty', css: {} });
  });
  it('only whitelisted values reach the css', () => {
    const s = sheetWith([{ r: 1, c: 1, value: 'x', style_id: 1 }], { styles: [{ style_id: 1, style: { weight: 'bold' } }] });
    s.styles.set(1, { weight: 'bold', color: 'red; background:url(x)', bg: 'javascript:1', size: 9999, font: 'comic sans' });
    const css = model(s).rows[0].cells[0].css;
    expect(css.fontWeight).toBe('700');
    expect(css.color).toBeUndefined();
    expect(css.backgroundColor).toBeUndefined();
    expect(css.fontSize).toBeUndefined();
    expect(css.fontFamily).toBeUndefined();
  });
});

describe('fitting the page', () => {
  const wide = (n, width) => {
    const s = sheetWith([{ r: 1, c: 1, value: 'a' }]);
    s.col_order = Array.from({ length: n }, (_, i) => i + 1);
    s.col_sizes = Object.fromEntries(s.col_order.map((id) => [String(id), width]));
    s.cells.set('1:' + n, { r: 1, c: n, value: 'z', formula: null, style_id: null });
    return s;
  };
  it('does the sums: 718 px portrait, 1,047 px landscape', () => {
    expect(PRINT_WIDTH).toEqual({ portrait: 718, landscape: 1047 });
    expect(fitScale(718, 718)).toBe(1);
    expect(fitScale(500, 718)).toBe(1); // never larger
    expect(fitScale(1436, 718)).toBe(0.5);
    expect(fitScale(1000, 718)).toBe(0.718);
    expect(fitScale(3000, 718)).toBe(0.239);
  });
  it('the natural width is the columns plus the row-number column when shown', () => {
    const s = wide(5, 100);
    expect(naturalWidth(s, s.col_order)).toBe(500);
    expect(naturalWidth(s, s.col_order, { labels: true })).toBe(544);
    const plain = sheetWith(grid);
    expect(naturalWidth(plain, plain.col_order.slice(0, 2))).toBe(192); // two default columns of 96
  });
  it('scales a wide sheet to the page, and more in portrait than in landscape', () => {
    const s = wide(10, 100); // 1,000 px
    expect(model(s, { options: { orientation: 'portrait' } }).scale).toBe(0.718);
    expect(model(s, { options: { orientation: 'landscape' } }).scale).toBe(1);
    expect(model(s, { options: { fit: false } }).scale).toBe(1);
  });
  it('the row-number column counts towards the width', () => {
    const s = wide(7, 100); // 700 px: fits alone, not with 44 px of labels
    expect(model(s).scale).toBe(1);
    expect(model(s, { options: { labels: true } }).scale).toBe(0.965);
  });
  it('says when it would be too small to read', () => {
    const s = wide(20, 100); // 2,000 px: 36% on portrait, 52% on landscape
    expect(model(s).tooSmall).toBe(true);
    expect(model(s, { options: { orientation: 'landscape' } }).tooSmall).toBe(false);
    expect(fitWarning(1)).toBe('');
    expect(fitWarning(0.5)).toBe('Fitted to the page width it prints at 50% size.');
    expect(fitWarning(0.239)).toBe(
      'This is wide: fitted to the page it prints at 24% size, which is hard to read. Try landscape, or print a selection.',
    );
    expect(fitWarning(0.4)).toBe('Fitted to the page width it prints at 40% size.');
  });
  it('measures for the dialog', () => {
    const s = wide(10, 100);
    expect(measurePrint(s)).toMatchObject({
      ok: true,
      rows: 1,
      cols: 10,
      cells: 10,
      width: 1000,
      fit: { portrait: 0.718, landscape: 1 },
      frozenRows: 0,
    });
    expect(measurePrint(sheetWith([{ r: 1, c: 1, value: null }])).ok).toBe(false);
  });
});

describe('the options', () => {
  it('orientation, gridlines, labels and the title', () => {
    const s = sheetWith(grid);
    const m = model(s, {
      options: { orientation: 'landscape', gridlines: false, labels: true },
      context: { workbook: 'Stock', now: new Date('2026-12-12T09:05:00Z') },
    });
    expect(m).toMatchObject({ orientation: 'landscape', gridlines: false, labels: true });
    expect(m.title).toEqual({ text: 'Stock - Stock take', printed: 'Printed 12 Dec 2026, 14:05' });
    expect(model(s, { options: { title: false } }).title).toBeNull();
    expect(model(s).title.text).toBe('Stock take'); // no workbook name
    expect(model(s, { options: { orientation: 'sideways' } }).orientation).toBe('portrait');
    expect(model(s).gridlines).toBe(true);
    expect(model(s).labels).toBe(false);
  });
  it('the frozen rows repeat on every page, unless asked not to, and not for a selection', () => {
    const s = sheetWith(grid, { ops: [buildOp('set_freeze', { frozen_rows: 2, frozen_cols: 0 })] });
    expect(model(s).headerRows).toBe(2);
    expect(model(s, { options: { repeatFrozen: false } }).headerRows).toBe(0);
    expect(model(s, { range: { rowIds: [1, 2], colIds: [1] } }).headerRows).toBe(0);
    expect(measurePrint(s).frozenRows).toBe(2);
  });
  it('a selection has no frozen rows to repeat, in what the dialog is told either', () => {
    const s = sheetWith(grid, { ops: [buildOp('set_freeze', { frozen_rows: 2, frozen_cols: 0 })] });
    expect(measurePrint(s, { range: { rowIds: [1, 2], colIds: [1] } }).frozenRows).toBe(0);
  });
  it('a frozen row that is hidden is not repeated', () => {
    const s = sheetWith(grid, { ops: [buildOp('set_freeze', { frozen_rows: 2, frozen_cols: 0 }), buildOp('resize', { rows: { 1: 0 } })] });
    expect(model(s).headerRows).toBe(1);
  });
  it('only the frozen rows at the top repeat, not a row that happens to follow a gap', () => {
    const s = sheetWith(grid, { ops: [buildOp('set_freeze', { frozen_rows: 1, frozen_cols: 0 })] });
    expect(model(s).headerRows).toBe(1);
    expect(model(s, { range: null, hidden: new Set([1]) }).headerRows).toBe(0);
  });
});
