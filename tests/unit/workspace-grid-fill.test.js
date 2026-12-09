// @vitest-environment jsdom
// The fill handle in the grid: shown at the corner of the selection, dragged to fill, double-clicked to fill down. (Layout is not tested
// here: jsdom has none. The real-browser check covers the drag on screen.)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GRID } from '../../js/modules/workspace/domain/grid.js';
import { applyOps, buildOp, createWorkbook, findLiveSheet } from '../../js/modules/workspace/domain/spreadsheet.js';
import { createGridView } from '../../js/modules/workspace/ui/gridView.js';

const SHEET = '0a000000-0000-4000-8000-0000000000a1';
let host;
let ranges;
let selects;
let activates;
let clears;
let allowExtend;
let allowFill;
let fills;
let autos;

function workbook() {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  return findLiveSheet(wb, SHEET);
}

function mount() {
  const grid = createGridView(host, {
    measure: () => ({ width: 900, height: 500 }),
    onSelect: (s) => selects.push(s),
    onRange: (r) => ranges.push(r),
    onActivate: (typed) => activates.push(typed),
    onClear: (r) => clears.push(r),
    canExtend: () => allowExtend,
    canFill: () => allowFill,
    onFill: (f) => fills.push(f),
    onFillAuto: () => autos.push(1),
  });
  grid.setSheet(workbook());
  // a real box for the scroller, so a drag near an edge does not scroll the sheet under the test (jsdom reports all zeros)
  host.querySelector('.ws-grid-scroll').getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: 900,
    bottom: 500,
    width: 900,
    height: 500,
  });
  return grid;
}

const cell = (r, c) => host.querySelector(`.ws-cell[data-row="${r}"][data-col="${c}"]`);

// A mouse event of the pointer kind (jsdom has no PointerEvent): the grid reads these properties.
function pointer(type, target, extra = {}) {
  const e = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    shiftKey: extra.shiftKey ?? false,
    clientX: extra.x ?? 0,
    clientY: extra.y ?? 0,
  });
  Object.defineProperty(e, 'pointerType', { value: extra.pointerType ?? 'mouse' });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  Object.defineProperty(e, 'button', { value: 0 });
  Object.defineProperty(e, 'buttons', { value: extra.buttons ?? 1 });
  target.dispatchEvent(e);
}
// the screen position of a cell's middle (the scroller reports a box at 0,0 in jsdom)
const at = (r, c) => ({ x: GRID.headerWidth + c * GRID.colWidth + 5, y: GRID.headerHeight + r * GRID.rowHeight + 5 });

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  ranges = [];
  selects = [];
  activates = [];
  clears = [];
  allowExtend = true;
  allowFill = true;
  fills = [];
  autos = [];
});
afterEach(() => host.remove());
const handle = () => host.querySelector('.ws-fill-handle');
const press = (r, c) => {
  pointer('pointerdown', cell(r, c), at(r, c));
  pointer('pointerup', cell(r, c), at(r, c));
  cell(r, c).dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

describe('the fill handle', () => {
  it('shows one small square, at the last cell of the selection, and only when filling is allowed', () => {
    mount();
    expect(handle()).toBeNull(); // nothing selected
    press(2, 2);
    expect(host.querySelectorAll('.ws-fill-handle')).toHaveLength(1);
    expect(handle().parentElement).toBe(cell(2, 2));
    expect(cell(2, 2).classList.contains('has-fill-handle')).toBe(true);
    cell(4, 3).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(handle().parentElement).toBe(cell(4, 3)); // the corner of the range
  });
  it('is not shown when the person cannot edit or something is being typed', () => {
    allowFill = false;
    mount();
    press(2, 2);
    expect(handle()).toBeNull();
  });
  it('dragging it down draws a frame over the cells it would fill, and letting go asks for the fill', () => {
    mount();
    press(2, 2);
    pointer('pointerdown', handle(), at(2, 2));
    pointer('pointermove', handle(), at(5, 2));
    expect(host.querySelectorAll('.ws-cell.is-framed').length).toBe(3); // rows 3, 4, 5 of the column
    pointer('pointerup', cell(5, 2), at(5, 2));
    expect(fills).toEqual([{ dir: 'down', count: 3 }]);
    expect(host.querySelectorAll('.ws-cell.is-framed')).toHaveLength(0);
    expect(ranges[ranges.length - 1]).toMatchObject({ r1: 2, r2: 2 }); // the click did not change the selection
  });
  it('the longer way wins: right, up and left work too', () => {
    mount();
    press(3, 3);
    pointer('pointerdown', handle(), at(3, 3));
    pointer('pointermove', handle(), at(3, 6));
    pointer('pointerup', cell(3, 6), at(3, 6));
    expect(fills.pop()).toEqual({ dir: 'right', count: 3 });
    pointer('pointerdown', handle(), at(3, 3));
    pointer('pointermove', handle(), at(1, 3));
    pointer('pointerup', cell(1, 3), at(1, 3));
    expect(fills.pop()).toEqual({ dir: 'up', count: 2 });
    pointer('pointerdown', handle(), at(3, 3));
    pointer('pointermove', handle(), at(3, 1));
    pointer('pointerup', cell(3, 1), at(3, 1));
    expect(fills.pop()).toEqual({ dir: 'left', count: 2 });
    pointer('pointerdown', handle(), at(3, 3));
    pointer('pointermove', handle(), at(5, 4)); // 2 down, 1 across: down
    pointer('pointerup', cell(5, 4), at(5, 4));
    expect(fills.pop()).toEqual({ dir: 'down', count: 2 });
  });
  it('a range is the pattern: dragging from its corner fills beyond the far edge, over the whole width', () => {
    mount();
    press(1, 1);
    cell(2, 2).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    pointer('pointerdown', handle(), at(2, 2));
    pointer('pointermove', handle(), at(4, 2));
    expect(host.querySelectorAll('.ws-cell.is-framed')).toHaveLength(4); // two rows by two columns
    pointer('pointerup', cell(4, 2), at(4, 2));
    expect(fills).toEqual([{ dir: 'down', count: 2 }]);
  });
  it('letting go inside the selection, or after dragging back, fills nothing', () => {
    mount();
    press(2, 2);
    pointer('pointerdown', handle(), at(2, 2));
    pointer('pointerup', cell(2, 2), at(2, 2));
    pointer('pointerdown', handle(), at(2, 2));
    pointer('pointermove', handle(), at(4, 2));
    pointer('pointermove', handle(), at(2, 2));
    pointer('pointerup', cell(2, 2), at(2, 2));
    expect(fills).toEqual([]);
    expect(host.querySelectorAll('.ws-cell.is-framed')).toHaveLength(0);
  });
  it('a cancelled drag (a call, a scroll) fills nothing and removes the frame', () => {
    mount();
    press(2, 2);
    pointer('pointerdown', handle(), at(2, 2));
    pointer('pointermove', handle(), at(4, 2));
    expect(host.querySelectorAll('.ws-cell.is-framed').length).toBeGreaterThan(0);
    pointer('pointercancel', handle(), at(4, 2));
    expect(host.querySelectorAll('.ws-cell.is-framed')).toHaveLength(0);
    expect(fills).toEqual([]);
  });
  it('a finger on the handle drags the fill and does not select the cell under it afterwards', () => {
    mount();
    press(2, 2);
    const before = ranges.length;
    pointer('pointerdown', handle(), { ...at(2, 2), pointerType: 'touch' });
    pointer('pointermove', handle(), { ...at(5, 2), pointerType: 'touch' });
    pointer('pointerup', cell(5, 2), { ...at(5, 2), pointerType: 'touch' });
    cell(5, 2).dispatchEvent(new MouseEvent('click', { bubbles: true })); // the click a finger lifting makes
    expect(fills).toEqual([{ dir: 'down', count: 3 }]);
    expect(ranges).toHaveLength(before);
  });
  it('a double-click on the handle asks to fill as far as the data goes', () => {
    mount();
    press(2, 2);
    handle().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(autos).toHaveLength(1);
    cell(3, 3).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(autos).toHaveLength(1); // only on the handle
  });
  it('selectRect selects a block, e.g. what was just filled', () => {
    const grid = mount();
    grid.selectRect(1, 1, 4, 2);
    expect(ranges[ranges.length - 1]).toMatchObject({ r1: 1, c1: 1, r2: 4, c2: 2 });
    grid.selectRect(50, 50, 1000, 1000);
    expect(ranges[ranges.length - 1]).toMatchObject({ r1: 1, c1: 1, r2: 4, c2: 2 }); // outside the sheet: ignored
  });
});
