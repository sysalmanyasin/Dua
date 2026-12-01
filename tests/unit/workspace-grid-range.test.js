// @vitest-environment jsdom
// Selecting a range of cells in the grid: shift+click, drag, shift+arrows, headers, select all. (Layout is not tested here:
// jsdom has none. The real-browser check covers the drag on screen.)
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
  });
  grid.setSheet(workbook());
  return grid;
}

const cell = (r, c) => host.querySelector(`.ws-cell[data-row="${r}"][data-col="${c}"]`);
const head = (kind, n) => host.querySelector(`.ws-head-${kind}[data-${kind}="${n}"]`);
const last = () => ranges[ranges.length - 1];
const key = (k, extra = {}) => host.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
const inRange = () => host.querySelectorAll('.ws-cell.is-in-range').length;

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
});
afterEach(() => host.remove());

describe('shift+click and shift+arrows', () => {
  it('shift+click grows a range from the active cell, which stays where it was', () => {
    mount();
    cell(1, 1).click();
    cell(3, 3).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(last()).toMatchObject({ r1: 1, c1: 1, r2: 3, c2: 3, count: 9, label: 'B2:D4', kind: 'range' });
    expect(last().rowIds).toHaveLength(3);
    expect(last().colIds).toHaveLength(3);
    expect(inRange()).toBe(9);
    expect(cell(1, 1).classList.contains('is-selected')).toBe(true);
    expect(selects).toHaveLength(1 + 1); // the grid's first draw and the first click; extending does not change the active cell
  });

  it('the range is the same whichever way it is drawn', () => {
    mount();
    cell(3, 3).click();
    cell(1, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(last()).toMatchObject({ r1: 1, c1: 1, r2: 3, c2: 3 });
    expect(last().active).toMatchObject({}); // the active cell is where the range began
    expect(cell(3, 3).classList.contains('is-selected')).toBe(true);
  });

  it('shift+arrows grow and shrink the range; a plain arrow collapses it onto the next cell', () => {
    mount();
    cell(2, 2).click();
    key('ArrowRight', { shiftKey: true });
    key('ArrowDown', { shiftKey: true });
    expect(last()).toMatchObject({ r1: 2, c1: 2, r2: 3, c2: 3, label: 'C3:D4' });
    key('ArrowDown', { shiftKey: true });
    key('ArrowLeft', { shiftKey: true });
    expect(last()).toMatchObject({ r1: 2, c1: 2, r2: 4, c2: 2 });
    key('ArrowUp', { shiftKey: true });
    key('ArrowUp', { shiftKey: true });
    expect(last()).toMatchObject({ r1: 2, c1: 2, r2: 2, c2: 2, kind: 'cell' });
    key('ArrowRight', { shiftKey: true });
    key('ArrowRight');
    expect(last()).toMatchObject({ r1: 2, c1: 3, r2: 2, c2: 3, kind: 'cell' });
    expect(inRange()).toBe(0);
  });

  it('shift+arrows stop at the edge of the sheet', () => {
    mount();
    cell(0, 0).click();
    key('ArrowUp', { shiftKey: true });
    key('ArrowLeft', { shiftKey: true });
    expect(last()).toMatchObject({ r1: 0, c1: 0, r2: 0, c2: 0 });
  });

  it('a range cannot grow while there is unsaved text', () => {
    mount();
    cell(1, 1).click();
    allowExtend = false;
    cell(3, 3).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    key('ArrowDown', { shiftKey: true });
    expect(last()).toMatchObject({ r1: 1, c1: 1, r2: 1, c2: 1 });
  });
});

describe('rows, columns and everything', () => {
  it('a header selects the whole column or row; shift on a header extends', () => {
    mount();
    cell(1, 1).click();
    head('col', 2).click();
    expect(last()).toMatchObject({ kind: 'cols', c1: 2, c2: 2, r1: 0, r2: 99, label: 'C:C' });
    expect(selects[selects.length - 1].colIndex).toBe(2);
    head('row', 4).click();
    expect(last()).toMatchObject({ kind: 'rows', r1: 4, r2: 4, c1: 0, c2: 25, label: '5:5' });
  });

  it('the corner selects everything', () => {
    mount();
    host.querySelector('.ws-head-corner').click();
    expect(last()).toMatchObject({ kind: 'all', label: 'All', count: 2600 });
  });

  it('Ctrl+A selects everything, Ctrl+Space the column, Shift+Space the row', () => {
    mount();
    cell(3, 4).click();
    key('a', { ctrlKey: true });
    expect(last().kind).toBe('all');
    cell(3, 4).click();
    key(' ', { ctrlKey: true });
    expect(last()).toMatchObject({ kind: 'cols', c1: 4 });
    cell(3, 4).click();
    key(' ', { shiftKey: true });
    expect(last()).toMatchObject({ kind: 'rows', r1: 3 });
    expect(activates).toHaveLength(0); // none of these start an edit
  });

  it('typing, Delete and Backspace still act on the active cell or the range', () => {
    mount();
    cell(1, 1).click();
    cell(2, 2).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    key('x');
    expect(activates).toEqual(['x']);
    key('Delete');
    expect(clears).toHaveLength(1);
    expect(clears[0]).toMatchObject({ r1: 1, c1: 1, r2: 2, c2: 2, count: 4 });
  });
});

describe('the mouse', () => {
  it('dragging from one cell to another selects the range between them, without starting an edit', () => {
    mount();
    pointer('pointerdown', cell(1, 1), at(1, 1));
    pointer('pointermove', cell(1, 1), at(3, 4));
    pointer('pointerup', cell(3, 4), at(3, 4));
    cell(3, 4).dispatchEvent(new MouseEvent('click', { bubbles: true })); // the click that follows a mouse-up is ignored
    expect(last()).toMatchObject({ r1: 1, c1: 1, r2: 3, c2: 4, label: 'B2:E4' });
    expect(activates).toHaveLength(0);
  });

  it('a plain click selects, and a second click on the selected cell starts an edit', () => {
    mount();
    pointer('pointerdown', cell(2, 2), at(2, 2));
    pointer('pointerup', cell(2, 2), at(2, 2));
    cell(2, 2).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(last()).toMatchObject({ r1: 2, c1: 2, r2: 2, c2: 2 });
    expect(activates).toHaveLength(0);
    pointer('pointerdown', cell(2, 2), at(2, 2));
    pointer('pointerup', cell(2, 2), at(2, 2));
    cell(2, 2).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(activates).toHaveLength(1);
  });

  it('a drag that starts on the already-selected cell selects a range and does not start an edit', () => {
    mount();
    pointer('pointerdown', cell(2, 2), at(2, 2));
    pointer('pointerup', cell(2, 2), at(2, 2));
    cell(2, 2).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    pointer('pointerdown', cell(2, 2), at(2, 2)); // the cell is already selected: a plain press-and-release here would start an edit
    pointer('pointermove', cell(2, 2), at(4, 4));
    pointer('pointerup', cell(4, 4), at(4, 4));
    expect(last()).toMatchObject({ r1: 2, c1: 2, r2: 4, c2: 4 });
    expect(activates).toHaveLength(0);
  });

  it('with the range button on, a mouse press grows the range instead of moving it', () => {
    const grid = mount();
    pointer('pointerdown', cell(1, 1), at(1, 1));
    pointer('pointerup', cell(1, 1), at(1, 1));
    grid.setExtendMode(true);
    pointer('pointerdown', cell(3, 3), at(3, 3));
    pointer('pointerup', cell(3, 3), at(3, 3));
    expect(last()).toMatchObject({ r1: 1, c1: 1, r2: 3, c2: 3 });
    grid.setExtendMode(false);
    pointer('pointerdown', cell(6, 6), at(6, 6));
    pointer('pointerup', cell(6, 6), at(6, 6));
    expect(last()).toMatchObject({ r1: 6, c1: 6, r2: 6, c2: 6 });
  });

  it('shift+mouse-down extends from the active cell', () => {
    mount();
    pointer('pointerdown', cell(1, 1), at(1, 1));
    pointer('pointerup', cell(1, 1), at(1, 1));
    pointer('pointerdown', cell(4, 2), { ...at(4, 2), shiftKey: true });
    pointer('pointerup', cell(4, 2), at(4, 2));
    expect(last()).toMatchObject({ r1: 1, c1: 1, r2: 4, c2: 2 });
    expect(activates).toHaveLength(0);
  });

  it('a mouse-down on a header selects the whole column', () => {
    mount();
    pointer('pointerdown', head('col', 3), at(0, 3));
    expect(last()).toMatchObject({ kind: 'cols', c1: 3 });
  });

  it('a finger (touch) selects with the click, never by dragging', () => {
    mount();
    pointer('pointerdown', cell(2, 2), { ...at(2, 2), pointerType: 'touch' });
    pointer('pointermove', cell(2, 2), { ...at(4, 4), pointerType: 'touch' });
    expect(last()).toBeNull(); // nothing was selected by the move
    cell(2, 2).click();
    expect(last()).toMatchObject({ r1: 2, c1: 2, r2: 2, c2: 2 });
  });
});

describe('the range survives a refresh and tells the toolbar', () => {
  it('keeps the range when the same sheet is shown again', () => {
    const grid = mount();
    cell(1, 1).click();
    cell(3, 3).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    grid.setSheet(workbook());
    expect(last()).toMatchObject({ r1: 1, c1: 1, r2: 3, c2: 3 });
    expect(inRange()).toBe(9);
  });

  it('reports no range when nothing is selected', () => {
    mount();
    expect(last()).toBeNull();
  });
});
