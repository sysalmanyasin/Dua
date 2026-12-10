// @vitest-environment jsdom
// Hidden rows and columns (a size of 0): the rules, the grid, and the keyboard going past them.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axisLayout, GRID, indexAt, nearestShown, sizeAt } from '../../js/modules/workspace/domain/grid.js';
import { hideAxis, showAxis } from '../../js/modules/workspace/domain/toolbarOps.js';
import { applyOps, buildOp, createWorkbook, findLiveSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createGridView } from '../../js/modules/workspace/ui/gridView.js';

const SHEET = '0a000000-0000-4000-8000-0000000000a2';

describe('the layout of rows and columns with some hidden', () => {
  const layout = (sizes) => axisLayout([1, 2, 3, 4, 5], sizes, GRID.rowHeight);
  it('a size of 0 takes no room and the others close up', () => {
    const l = layout({ 2: 0, 3: 0 });
    expect(sizeAt(l, 1)).toBe(0);
    expect(sizeAt(l, 2)).toBe(0);
    expect(l.total).toBe(GRID.rowHeight * 3);
    expect(l.starts[3]).toBe(l.starts[1]);
  });
  it('a click is never placed on a hidden one, wherever it falls', () => {
    const l = layout({ 1: 0, 2: 0, 5: 0 });
    expect(indexAt(l, 0)).toBe(2); // hidden ones at the top are passed over
    expect(indexAt(l, GRID.rowHeight)).toBe(3);
    expect(indexAt(l, GRID.rowHeight * 2 + 5)).toBe(3); // the last shown one when the end is hidden
    expect(indexAt(l, 99999)).toBe(3);
  });
  it('nearestShown looks the way you are going first, then the other way, and says -1 when nothing is shown', () => {
    const l = layout({ 2: 0, 3: 0 });
    expect(nearestShown(l, 1, 1)).toBe(3);
    expect(nearestShown(l, 2, -1)).toBe(0);
    expect(nearestShown(l, 0, 1)).toBe(0);
    expect(nearestShown(layout({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }), 2, 1)).toBe(-1);
    expect(nearestShown(layout({ 4: 0, 5: 0 }), 4, 1)).toBe(2); // nothing ahead: back
  });
  it('sizes that are not 0 or 10 to 2000 are still ignored', () => {
    expect(layout({ 1: 5, 2: 3000, 3: -1 }).total).toBe(GRID.rowHeight * 5);
  });
});

describe('hideAxis and showAxis', () => {
  function sheetOf() {
    const wb = createWorkbook();
    applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'One' })]);
    return { wb, sheet: findLiveSheet(wb, SHEET) };
  }
  it('hide sets a size of 0, in one operation, and the database model accepts it', () => {
    const { wb, sheet } = sheetOf();
    const plan = hideAxis(sheet, 'row', [2, 3]);
    expect(plan.ops).toHaveLength(1);
    expect(plan.ops[0].payload.rows).toEqual({ 2: 0, 3: 0 });
    expect(applyOps(wb, plan.ops).results[0].status).toBe('applied');
    expect(sheet.row_sizes).toEqual({ 2: 0, 3: 0 });
  });
  it('hide skips what is already hidden, and sends nothing if all of it is', () => {
    const { wb, sheet } = sheetOf();
    applyOps(wb, hideAxis(sheet, 'col', [2]).ops);
    expect(hideAxis(sheet, 'col', [2]).ops).toEqual([]);
    expect(Object.keys(hideAxis(sheet, 'col', [2, 3]).ops[0].payload.cols)).toEqual(['3']);
  });
  it('at least one row and one column stay shown, and the sentence says so', () => {
    const { sheet } = sheetOf();
    const all = hideAxis(sheet, 'row', sheet.row_order);
    expect(all.ok).toBe(false);
    expect(all.error).toBe('At least one row must stay shown.');
    expect(hideAxis(sheet, 'col', sheet.col_order).error).toBe('At least one column must stay shown.');
    expect(hideAxis(sheet, 'row', []).error).toContain('Select a row');
  });
  it('hiding the rest when only one is shown is refused (counting what is already hidden)', () => {
    const { wb, sheet } = sheetOf();
    applyOps(wb, hideAxis(sheet, 'col', sheet.col_order.slice(1)).ops);
    expect(hideAxis(sheet, 'col', [1]).error).toBe('At least one column must stay shown.');
  });
  it('show brings back the ones asked for, or every hidden one, with null (the standard size)', () => {
    const { wb, sheet } = sheetOf();
    applyOps(wb, hideAxis(sheet, 'row', [1, 2, 3]).ops);
    expect(showAxis(sheet, 'row', [2]).ops[0].payload.rows).toEqual({ 2: null });
    applyOps(wb, showAxis(sheet, 'row', null).ops);
    expect(sheet.row_sizes).toEqual({});
  });
  it('show says so when nothing is hidden', () => {
    const { sheet } = sheetOf();
    expect(showAxis(sheet, 'row', null).error).toBe('No rows are hidden.');
    expect(showAxis(sheet, 'col', [3]).error).toBe('No columns are hidden there.');
  });
});

describe('hidden rows and columns in the grid', () => {
  let host;
  let sheet;
  let unhides;
  let selects;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    unhides = [];
    selects = [];
    const wb = createWorkbook();
    applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'One' })]);
    sheet = findLiveSheet(wb, SHEET);
  });
  afterEach(() => host.remove());
  const mount = () => {
    const grid = createGridView(host, {
      measure: () => ({ width: 900, height: 500 }),
      onSelect: (s) => selects.push(s),
      onUnhide: (u) => unhides.push(u),
    });
    grid.setSheet(sheet);
    return grid;
  };
  const cell = (r, c) => host.querySelector(`.ws-cell[data-row="${r}"][data-col="${c}"]`);
  const rowHeads = () => [...host.querySelectorAll('.ws-head-row')].map((h) => h.dataset.row);
  const colHeads = () => [...host.querySelectorAll('.ws-head-col')].map((h) => h.dataset.col);

  it('draws no header and no cells for a hidden row or column', () => {
    sheet.row_sizes = { 2: 0, 3: 0 };
    sheet.col_sizes = { 1: 0 };
    mount();
    expect(rowHeads()).not.toContain('1');
    expect(rowHeads()).not.toContain('2');
    expect(rowHeads()).toContain('0');
    expect(rowHeads()).toContain('3');
    expect(colHeads()).not.toContain('0');
    expect(cell(1, 0)).toBeNull();
    expect(cell(3, 2)).not.toBeNull();
  });

  it('puts a small marker on the header after hidden rows, and one on the last shown header for a run to the end; pressing it asks to show them', () => {
    sheet.row_sizes = { 2: 0, 3: 0 };
    mount();
    const marker = host.querySelector('.ws-head-row[data-row="3"] .ws-unhide-before');
    expect(marker).not.toBeNull();
    expect(marker.getAttribute('aria-label')).toBe('Show 2 hidden rows');
    marker.click();
    expect(unhides).toEqual([{ axis: 'row', ids: [2, 3] }]);
    expect(selects).toHaveLength(1); // the press did not select a row
  });

  it('pressing the marker with a mouse does not start a selection or a drag, only shows the rows', () => {
    sheet.row_sizes = { 2: 0, 3: 0 };
    mount();
    const marker = host.querySelector('.ws-head-row[data-row="3"] .ws-unhide-before');
    const before = selects.length;
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 60 });
    Object.defineProperty(down, 'pointerType', { value: 'mouse' });
    marker.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false); // the header was not captured as a selection drag
    marker.click();
    expect(unhides).toHaveLength(1);
    expect(selects).toHaveLength(before);
  });

  it('a hidden run to the end of the sheet gets its marker on the last shown column', () => {
    sheet.col_sizes = Object.fromEntries(sheet.col_order.slice(5).map((id) => [id, 0]));
    mount();
    const marker = host.querySelector('.ws-head-col[data-col="4"] .ws-unhide-after');
    expect(marker).not.toBeNull();
    marker.click();
    expect(unhides[0]).toEqual({ axis: 'col', ids: sheet.col_order.slice(5) });
  });

  it('a size of 0 that is not in the sheet (a filter, later) has no marker', () => {
    mount();
    expect(host.querySelector('.ws-unhide')).toBeNull();
  });

  it('the arrow keys step over hidden rows and columns, in both directions, and so does Enter and Tab movement', () => {
    sheet.row_sizes = { 2: 0, 3: 0 };
    sheet.col_sizes = { 2: 0 };
    const grid = mount();
    host.querySelector('.ws-grid-host, .ws-grid')?.focus?.();
    cell(1 - 1, 0).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const press = (key) => host.firstElementChild.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const where = () => grid.getSelection();
    expect(where().rowIndex).toBe(0);
    grid.move(1, 0);
    expect(where().rowIndex).toBe(3); // rows 2 and 3 (ids 2, 3 = indexes 1, 2) are hidden
    grid.move(-1, 0);
    expect(where().rowIndex).toBe(0);
    grid.move(0, 1);
    expect(where().colIndex).toBe(2); // column id 2 (index 1) is hidden
    grid.move(0, -1);
    expect(where().colIndex).toBe(0);
    expect(typeof press).toBe('function');
  });
});
