// The grid itself: a scrolling area that draws only the rows and columns on screen (a sheet can hold 10,000 rows and 100
// columns). Tap or arrow keys select a cell. Editing happens in a text box laid over the selected cell (inCell, below); the
// editor (ui/cellEditor.js) owns what it holds and what the keys do.
//
// How it works: a scroll container holds an invisible "sizer" as big as the whole sheet, so the browser scrolls natively
// (smooth on a phone), and a "stage" that stays in view (position: sticky). On every scroll the stage is redrawn with the
// cells that are visible. Frozen rows and columns and the A, B, C and 1, 2, 3 headers are drawn at fixed positions on top.
//
// Styles come from the database. The page's content security policy refuses inline style attributes, so every
// position and style is set through the DOM style API, and only values that passed sanitizeStyle ever get there. Cell text
// is always set with textContent.
import { colLabel } from '../domain/spreadsheet.js';
import { axisLayout, describeCell, GRID, indexAt, nearestShown, scrollToShow, visibleRange } from '../domain/grid.js';
import { rectContains, rectKind, rectLabel, rectOf, step } from '../domain/selection.js';
import { mergeMap } from '../domain/merge.js';
import { REF_COLOURS } from '../domain/pointMode.js';

const COPY_COLOUR = '#0f766e'; // the frame around copied cells
const FILL_COLOUR = '#b45309'; // the frame that shows where a fill would go

const el = (tag, className, parent) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.append(node);
  return node;
};

function place(node, x, y, w, h) {
  node.style.left = `${x}px`;
  node.style.top = `${y}px`;
  node.style.width = `${w}px`;
  node.style.height = `${h}px`;
}

const range = (from, to) => Array.from({ length: Math.max(to - from, 0) }, (_, i) => from + i);
const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);
const schedule = (fn) => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(fn) : setTimeout(fn, 16));

// onSelect receives { label, rowIndex, colIndex, rowId, colId, text, value, formula } or null.
// measure() may be passed to override the size of the viewport (tests; a hidden tab reports 0).
// onRange(info | null) tells the toolbar what is selected: { r1, c1, r2, c2, rowIds, colIds, count, label, kind } (indexes are 0-based).
// canExtend() -> false while the editor holds unsaved text (a range cannot grow then).
// onUnhide({ axis: 'row' | 'col', ids }) -> the small marker on a header next to hidden rows or columns was pressed: show those again.
// canFill() -> true when the small square (the fill handle) may be shown at the corner of the selection. Dragging it calls
// onFill({ dir, count }) (dir: 'down' | 'up' | 'right' | 'left'; count: rows or columns beyond the selection); double-clicking it calls
// onFillAuto().
// isPointing() -> true while a formula is being typed where a reference is allowed: a click then calls onPoint({ at: { row, col }, extend })
// (indexes) instead of selecting. Headers are ignored then.
export function createGridView(
  host,
  {
    onSelect = () => {},
    onActivate = () => {},
    onClear = () => {},
    onRange = () => {},
    canExtend = () => true,
    isPointing = () => false,
    onPoint = () => {},
    onUnhide = () => {},
    canFill = () => false,
    onFill = () => {},
    onFillAuto = () => {},
    measure = null,
  } = {},
) {
  host.classList.add('ws-grid');
  host.setAttribute('role', 'grid');
  host.setAttribute('aria-multiselectable', 'true');
  host.tabIndex = 0;
  const scroller = el('div', 'ws-grid-scroll');
  const sizer = el('div', 'ws-grid-sizer', scroller);
  const stage = el('div', 'ws-grid-stage', scroller);
  // The in-cell editor lives in its own layer, NOT in the stage: the stage is rebuilt on every draw and would destroy it (and
  // its focus). The layer covers the body of the grid (below the headers) and clips what leaves it.
  const editLayer = el('div', 'ws-edit-layer');
  const inCell = el('textarea', 'ws-incell', editLayer);
  inCell.rows = 1;
  inCell.hidden = true;
  inCell.autocomplete = 'off';
  inCell.autocapitalize = 'off';
  inCell.spellcheck = false;
  inCell.setAttribute('aria-label', 'Edit cell');
  editLayer.style.left = `${GRID.headerWidth}px`;
  editLayer.style.top = `${GRID.headerHeight}px`;
  host.replaceChildren(scroller, editLayer);
  let editing = false;
  let cellBox = null; // where the selected cell is, in the edit layer's coordinates

  let sheet = null;
  let calc = null; // calculated results for formula cells (domain/formulas/sheetCalc.js), or null
  let rows = axisLayout([], null, GRID.rowHeight);
  let cols = axisLayout([], null, GRID.colWidth);
  let filterHidden = null; // Set of row ids a filter hides (not drawn, no "show again" marker)
  let filterCols = new Set(); // column ids that carry a filter condition (a small mark in the header)
  let sel = null; // the active cell { row: rowId, col: colId }: where typing goes
  let extendMode = false; // a tap extends the range (for a finger: there is no Shift key)
  let ext = null; // the far corner of a range { row, col }, or null for a single cell
  let queued = false;
  let alive = true;
  let pointRefs = []; // references of the formula being edited, drawn as coloured borders: [{ r1, c1, r2, c2, colour }]
  let pointKey = '';
  let fillIdx = null; // where a fill being dragged would go, in indexes: { r1, c1, r2, c2 }
  let copyRect = null; // the frame around what was copied: { rowIds, colIds } or null

  const viewport = () => {
    const m = measure ? measure() : { width: scroller.clientWidth, height: scroller.clientHeight };
    return { width: m.width, height: m.height };
  };
  const frozenRows = () => clamp(sheet?.frozen_rows ?? 0, 0, rows.ids.length);
  const frozenCols = () => clamp(sheet?.frozen_cols ?? 0, 0, cols.ids.length);

  function selectionInfo() {
    if (!sheet || !sel) return null;
    const rowIndex = rows.ids.indexOf(sel.row);
    const colIndex = cols.ids.indexOf(sel.col);
    if (rowIndex < 0 || colIndex < 0) return null;
    const d = describeCell(sheet, sel.row, sel.col, calc);
    return {
      label: `${colLabel(colIndex)}${rowIndex + 1}`,
      rowIndex,
      colIndex,
      rowId: sel.row,
      colId: sel.col,
      text: d.text,
      value: d.value,
      formula: d.formula,
    };
  }

  // The selected rectangle in indexes, or null.
  function rangeIdx() {
    if (!sel) return null;
    const a = { row: rows.ids.indexOf(sel.row), col: cols.ids.indexOf(sel.col) };
    if (a.row < 0 || a.col < 0) return null;
    const b = ext ? { row: rows.ids.indexOf(ext.row), col: cols.ids.indexOf(ext.col) } : a;
    return b.row < 0 || b.col < 0 ? rectOf(a, a) : rectOf(a, b);
  }

  function rangeInfo() {
    const r = rangeIdx();
    if (!r) return null;
    return {
      ...r,
      rowIds: rows.ids.slice(r.r1, r.r2 + 1),
      colIds: cols.ids.slice(r.c1, r.c2 + 1),
      count: (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1),
      label: rectLabel(r, rows.ids.length, cols.ids.length),
      kind: rectKind(r, rows.ids.length, cols.ids.length),
      active: { row: sel.row, col: sel.col },
    };
  }

  let copyIdx = null; // copyRect as positions on the sheet shown now

  function draw() {
    queued = false;
    if (!alive) return;
    if (!sheet) {
      stage.replaceChildren();
      return;
    }
    copyIdx = null;
    if (copyRect) {
      const r1 = rows.ids.indexOf(copyRect.rowIds[0]);
      const r2 = rows.ids.indexOf(copyRect.rowIds[copyRect.rowIds.length - 1]);
      const c1 = cols.ids.indexOf(copyRect.colIds[0]);
      const c2 = cols.ids.indexOf(copyRect.colIds[copyRect.colIds.length - 1]);
      if (r1 >= 0 && r2 >= r1 && c1 >= 0 && c2 >= c1) copyIdx = { r1, r2, c1, c2 };
    }
    const { width, height } = viewport();
    const HW = GRID.headerWidth;
    const HH = GRID.headerHeight;
    const bodyW = Math.max(width - HW, 0);
    const bodyH = Math.max(height - HH, 0);
    const sx = scroller.scrollLeft;
    const sy = scroller.scrollTop;
    const fr = frozenRows();
    const fc = frozenCols();
    const rr = visibleRange(rows, sy, bodyH, { frozen: fr });
    const cr = visibleRange(cols, sx, bodyW, { frozen: fc });
    // a hidden row or column (size 0) is not drawn at all
    const rowIdx = [...range(0, fr), ...range(rr.from, rr.to)].filter((j) => rows.starts[j + 1] > rows.starts[j]);
    const colIdx = [...range(0, fc), ...range(cr.from, cr.to)].filter((i) => cols.starts[i + 1] > cols.starts[i]);
    const X = (i) => HW + cols.starts[i] - (i < fc ? 0 : sx);
    const Y = (j) => HH + rows.starts[j] - (j < fr ? 0 : sy);
    const W = (i) => cols.starts[i + 1] - cols.starts[i];
    const H = (j) => rows.starts[j + 1] - rows.starts[j];

    const merges = mergeMap(sheet);
    const rect = rangeIdx();
    const multi = rect !== null && (rect.r1 !== rect.r2 || rect.c1 !== rect.c2);
    const layers = {
      body: el('div', 'ws-layer ws-layer-body'),
      rows: el('div', 'ws-layer ws-layer-frozen'),
      cols: el('div', 'ws-layer ws-layer-frozen'),
      corner: el('div', 'ws-layer ws-layer-corner'),
      head: el('div', 'ws-layer ws-layer-head'),
    };
    // the cells to draw; a merged block is drawn (from its first cell) when any part of it is in view
    const toDraw = new Map();
    for (const j of rowIdx) {
      for (const i of colIdx) {
        const at = merges.covered.get(`${rows.ids[j]}:${cols.ids[i]}`);
        if (at === undefined) toDraw.set(`${j}:${i}`, [j, i]);
        else {
          const [r, c] = at.split(':').map(Number);
          const aj = rows.ids.indexOf(r);
          const ai = cols.ids.indexOf(c);
          toDraw.set(`${aj}:${ai}`, [aj, ai]);
        }
      }
    }
    {
      for (const [j, i] of toDraw.values()) {
        const layer = j < fr && i < fc ? layers.corner : j < fr ? layers.rows : i < fc ? layers.cols : layers.body;
        const d = describeCell(sheet, rows.ids[j], cols.ids[i], calc);
        const cell = el('div', 'ws-cell', layer);
        const span = merges.anchors.get(`${rows.ids[j]}:${cols.ids[i]}`);
        const lastJ = span ? Math.min(j + span.rows, rows.ids.length) : j + 1;
        const lastI = span ? Math.min(i + span.cols, cols.ids.length) : i + 1;
        place(cell, X(i), Y(j), cols.starts[lastI] - cols.starts[i], rows.starts[lastJ] - rows.starts[j]);
        if (span) cell.classList.add('is-merged');
        cell.setAttribute('role', 'gridcell');
        cell.setAttribute('aria-rowindex', String(j + 2));
        cell.setAttribute('aria-colindex', String(i + 2));
        cell.dataset.row = String(j);
        cell.dataset.col = String(i);
        if (d.kind === 'formula') cell.classList.add('is-formula');
        if (d.kind === 'error') cell.classList.add('is-error');
        if (d.kind === 'number') cell.classList.add('is-number');
        if (d.wrap) cell.classList.add('is-wrap');
        if (multi && rectContains(rect, j, i)) cell.classList.add('is-in-range');
        if (sel && sel.row === rows.ids[j] && sel.col === cols.ids[i]) {
          cell.classList.add('is-selected');
          cell.setAttribute('aria-selected', 'true');
        }
        for (const [prop, value] of Object.entries(d.css)) cell.style[prop] = value;
        const edges = pointEdges(j, i);
        if (edges) {
          cell.classList.add('is-framed');
          cell.style.boxShadow = edges;
        }
        if (d.text !== '') el('span', 'ws-cell-text', cell).textContent = d.text;
        if (rect && j === rect.r2 && i === rect.c2 && canFill()) {
          cell.classList.add('has-fill-handle');
          el('span', 'ws-fill-handle', cell).setAttribute('aria-hidden', 'true');
        }
      }
    }
    // headers, drawn last so they sit on top
    // Scrolled headers first, frozen ones after them: later siblings paint on top, so a scrolled header slides under a frozen one.
    const scrolledFirst = (list, frozen) => [...list.filter((n) => n >= frozen), ...list.filter((n) => n < frozen)];
    for (const i of scrolledFirst(colIdx, fc)) {
      const h = el('div', 'ws-head ws-head-col', layers.head);
      place(h, X(i), 0, W(i), HH);
      h.setAttribute('role', 'columnheader');
      h.setAttribute('aria-colindex', String(i + 2));
      h.textContent = colLabel(i);
      h.dataset.col = String(i);
      if (filterCols.has(cols.ids[i])) {
        h.classList.add('is-filtered');
        h.setAttribute('aria-label', `${colLabel(i)}, filtered`);
      }
      if (rect && i >= rect.c1 && i <= rect.c2) h.classList.add('is-active');
      hiddenMarkers(h, 'col', cols, sheet.col_sizes, i);
    }
    for (const j of scrolledFirst(rowIdx, fr)) {
      const h = el('div', 'ws-head ws-head-row', layers.head);
      place(h, 0, Y(j), HW, H(j));
      h.setAttribute('role', 'rowheader');
      h.setAttribute('aria-rowindex', String(j + 2));
      h.textContent = String(j + 1);
      h.dataset.row = String(j);
      if (rect && j >= rect.r1 && j <= rect.r2) h.classList.add('is-active');
      hiddenMarkers(h, 'row', rows, sheet.row_sizes, j);
    }
    const corner = el('div', 'ws-head ws-head-corner', layers.head);
    corner.dataset.corner = '1';
    corner.setAttribute('aria-label', 'Select all');
    place(corner, 0, 0, HW, HH);
    stage.replaceChildren(layers.body, layers.rows, layers.cols, layers.corner, layers.head);
    placeEditor();
    // A number that does not fit its column is shown as #### (as spreadsheets do), never cut short: "170,0..." would look like
    // a different number. The full value is in the bar when the cell is selected. All reads happen after all writes, so the
    // browser measures once.
    for (const span of stage.querySelectorAll('.ws-cell.is-number .ws-cell-text')) {
      if (span.scrollWidth > span.clientWidth) span.textContent = '####';
    }
  }

  // Next to hidden rows or columns the header carries a small marker that shows them again: before it for the hidden run just ahead of this item,
  // and after it for a run that goes to the end of the sheet.
  function hiddenMarkers(head, axis, layout, sizes, index) {
    const hiddenAt = (k) => layout.starts[k + 1] === layout.starts[k] && sizes?.[String(layout.ids[k])] === 0;
    const run = [];
    for (let k = index - 1; k >= 0 && hiddenAt(k); k -= 1) run.unshift(layout.ids[k]);
    const tail = [];
    if (index === nearestShown(layout, layout.ids.length - 1, -1))
      for (let k = index + 1; k < layout.ids.length && hiddenAt(k); k += 1) tail.push(layout.ids[k]);
    for (const [ids, where] of [
      [run, 'before'],
      [tail, 'after'],
    ]) {
      if (ids.length === 0) continue;
      const m = el('span', `ws-unhide ws-unhide-${where}`, head);
      m.dataset.axis = axis;
      m.dataset.ids = ids.join(',');
      m.setAttribute('role', 'button');
      m.setAttribute('aria-label', `Show ${ids.length} hidden ${axis === 'row' ? 'row' : 'column'}${ids.length === 1 ? '' : 's'}`);
      m.textContent = axis === 'row' ? '⋯' : '⋮';
    }
  }

  // The coloured border of the cell at row index j, column index i, for every formula reference that covers it (as box-shadow text).
  function pointEdges(j, i) {
    if (pointRefs.length === 0 && !copyIdx && !fillIdx) return '';
    const shadows = [];
    if (fillIdx && j >= fillIdx.r1 && j <= fillIdx.r2 && i >= fillIdx.c1 && i <= fillIdx.c2) {
      const c = FILL_COLOUR;
      if (j === fillIdx.r1) shadows.push(`inset 0 2px 0 0 ${c}`);
      if (j === fillIdx.r2) shadows.push(`inset 0 -2px 0 0 ${c}`);
      if (i === fillIdx.c1) shadows.push(`inset 2px 0 0 0 ${c}`);
      if (i === fillIdx.c2) shadows.push(`inset -2px 0 0 0 ${c}`);
    }
    if (copyIdx && j >= copyIdx.r1 && j <= copyIdx.r2 && i >= copyIdx.c1 && i <= copyIdx.c2) {
      const c = COPY_COLOUR;
      if (j === copyIdx.r1) shadows.push(`inset 0 2px 0 0 ${c}`);
      if (j === copyIdx.r2) shadows.push(`inset 0 -2px 0 0 ${c}`);
      if (i === copyIdx.c1) shadows.push(`inset 2px 0 0 0 ${c}`);
      if (i === copyIdx.c2) shadows.push(`inset -2px 0 0 0 ${c}`);
    }
    for (const r of pointRefs) {
      if (j < r.r1 || j > r.r2 || i < r.c1 || i > r.c2) continue;
      const c = REF_COLOURS[r.colour % REF_COLOURS.length];
      if (j === r.r1) shadows.push(`inset 0 2px 0 0 ${c}`);
      if (j === r.r2) shadows.push(`inset 0 -2px 0 0 ${c}`);
      if (i === r.c1) shadows.push(`inset 2px 0 0 0 ${c}`);
      if (i === r.c2) shadows.push(`inset -2px 0 0 0 ${c}`);
      if (shadows.length === 0) shadows.push(`inset 0 0 0 0 ${c}`);
    }
    return shadows.join(', ');
  }

  // Puts the in-cell editor on the selected cell, from the same numbers draw() uses. It is hidden while the cell is scrolled out
  // of view (or under the frozen panes); editing carries on and the box reappears when the cell does.
  function placeEditor() {
    cellBox = null;
    const j = sel ? rows.ids.indexOf(sel.row) : -1;
    const i = sel ? cols.ids.indexOf(sel.col) : -1;
    if (!editing || !sheet || j < 0 || i < 0) {
      inCell.hidden = true;
      return;
    }
    const { width, height } = viewport();
    const fr = frozenRows();
    const fc = frozenCols();
    const x = cols.starts[i] - (i < fc ? 0 : scroller.scrollLeft);
    const y = rows.starts[j] - (j < fr ? 0 : scroller.scrollTop);
    const w = cols.starts[i + 1] - cols.starts[i];
    const h = rows.starts[j + 1] - rows.starts[j];
    const frozenW = cols.starts[fc] ?? 0;
    const frozenH = rows.starts[fr] ?? 0;
    const bodyW = Math.max(width - GRID.headerWidth, 0);
    const bodyH = Math.max(height - GRID.headerHeight, 0);
    const hiddenX = i >= fc && (x < frozenW || x >= bodyW);
    const hiddenY = j >= fr && (y < frozenH || y >= bodyH);
    if (hiddenX || hiddenY) {
      inCell.hidden = true;
      return;
    }
    cellBox = { x, y, w, h, room: Math.max(bodyW - x, w) };
    inCell.hidden = false;
    fitEditor();
  }

  // The box is as wide as its cell, and grows with the text up to the edge of the grid, as in a spreadsheet.
  function fitEditor() {
    if (!cellBox) return;
    inCell.style.lineHeight = `${Math.max(cellBox.h - 4, 12)}px`;
    place(inCell, cellBox.x, cellBox.y, cellBox.w, cellBox.h);
    if (inCell.scrollWidth > cellBox.w) inCell.style.width = `${Math.min(inCell.scrollWidth + 12, cellBox.room)}px`;
  }

  function queue() {
    if (queued || !alive) return;
    queued = true;
    schedule(draw);
  }

  function adoptFilter({ hiddenRows = null, columns = null } = {}) {
    filterHidden = hiddenRows && hiddenRows.size > 0 ? hiddenRows : null;
    filterCols = columns ?? new Set();
  }

  // The active cell may be in a row the filter now hides: move to the closest row that is shown.
  function leaveHiddenRow() {
    if (!sel || !filterHidden || !filterHidden.has(sel.row)) return;
    const at = nearestShown(rows, rows.ids.indexOf(sel.row), 1);
    if (at < 0) return;
    sel = { row: rows.ids[at], col: sel.col };
    ext = null;
  }

  function layout() {
    rows = axisLayout(sheet?.row_order, sheet?.row_sizes, GRID.rowHeight, filterHidden);
    cols = axisLayout(sheet?.col_order, sheet?.col_sizes, GRID.colWidth);
    sizer.style.width = `${GRID.headerWidth + cols.total}px`;
    sizer.style.height = `${GRID.headerHeight + rows.total}px`;
    host.setAttribute('aria-rowcount', String(rows.ids.length + 1));
    host.setAttribute('aria-colcount', String(cols.ids.length + 1));
  }

  function reveal(rowId, colId) {
    const { height, width } = viewport();
    const j = rows.ids.indexOf(rowId);
    const i = cols.ids.indexOf(colId);
    if (j < 0 || i < 0) return;
    scroller.scrollTop = scrollToShow(rows, j, scroller.scrollTop, Math.max(height - GRID.headerHeight, 0), frozenRows());
    scroller.scrollLeft = scrollToShow(cols, i, scroller.scrollLeft, Math.max(width - GRID.headerWidth, 0), frozenCols());
  }

  // Selects one cell (and clears any range). With `extend` the active cell stays and the range grows to this cell.
  // A cell under a merge stands for the merged cell.
  function anchorOf(rowId, colId) {
    const at = rowId === null ? undefined : mergeMap(sheet).covered.get(`${rowId}:${colId}`);
    return at === undefined ? [rowId, colId] : at.split(':').map(Number);
  }

  // How many rows and columns the cell covers (1 by 1 unless it is merged).
  const spanAt = (at) => (at && mergeMap(sheet).anchors.get(`${at.row}:${at.col}`)) || { rows: 1, cols: 1 };

  function select(toRow, toCol, { reveal: show = true, extend = false } = {}) {
    const [rowId, colId] = extend ? [toRow, toCol] : anchorOf(toRow, toCol);
    if (extend && sel && rowId !== null) {
      if (!canExtend()) return;
      ext = { row: rowId, col: colId };
    } else {
      sel = rowId === null ? null : { row: rowId, col: colId };
      ext = null;
    }
    if (sel && show) reveal(rowId, colId);
    draw();
    if (!extend) onSelect(selectionInfo());
    onRange(rangeInfo());
  }

  // Selects a block of cells from `a` (the active cell) to `b`, given as { row, col } ids: whole rows, whole columns, everything.
  function selectBlock(a, b) {
    if (!sheet || rows.ids.length === 0 || cols.ids.length === 0) return;
    if (!canExtend()) return;
    const changed = !sel || sel.row !== a.row || sel.col !== a.col;
    sel = { row: a.row, col: a.col };
    ext = a.row === b.row && a.col === b.col ? null : { row: b.row, col: b.col };
    draw();
    if (changed) onSelect(selectionInfo());
    onRange(rangeInfo());
  }
  const firstRow = () => rows.ids[0];
  const lastRow = () => rows.ids[rows.ids.length - 1];
  const firstCol = () => cols.ids[0];
  const lastCol = () => cols.ids[cols.ids.length - 1];
  const selectAll = () => selectBlock({ row: firstRow(), col: firstCol() }, { row: lastRow(), col: lastCol() });
  const selectColumns = (fromCol, toCol) => selectBlock({ row: firstRow(), col: fromCol }, { row: lastRow(), col: toCol });
  const selectRows = (fromRow, toRow) => selectBlock({ row: fromRow, col: firstCol() }, { row: toRow, col: lastCol() });

  // The cell under a point on the screen (for dragging a range), or null.
  function cellIdxAt(clientX, clientY) {
    if (!sheet || rows.ids.length === 0 || cols.ids.length === 0) return null;
    const box = scroller.getBoundingClientRect();
    const fx = clientX - box.left - GRID.headerWidth;
    const fy = clientY - box.top - GRID.headerHeight;
    const fc = frozenCols();
    const fr = frozenRows();
    const ox = fc > 0 && fx < cols.starts[fc] ? fx : fx + scroller.scrollLeft;
    const oy = fr > 0 && fy < rows.starts[fr] ? fy : fy + scroller.scrollTop;
    const i = indexAt(cols, ox);
    const j = indexAt(rows, oy);
    return i < 0 || j < 0 ? null : { row: j, col: i };
  }
  function cellAt(clientX, clientY) {
    const at = cellIdxAt(clientX, clientY);
    return at ? { row: rows.ids[at.row], col: cols.ids[at.col] } : null;
  }

  scroller.addEventListener('scroll', queue, { passive: true });

  // The mouse is handled on pointerdown so a drag can grow a range. A touch or pen (and a plain click event, as in the tests)
  // takes the click handler below: a finger that moves is scrolling, not selecting.
  let drag = null; // { start: {row, col}, moved, again }
  let mouseHandled = false;
  let swallowClick = false; // a finger on the fill handle must not also select the cell under it
  const fillOf = (to) => {
    // from the cell under the pointer to what a fill would do: the longer way wins; nothing if it is inside the selection
    const r = drag.range;
    const dr = to.row > r.r2 ? to.row - r.r2 : to.row < r.r1 ? to.row - r.r1 : 0;
    const dc = to.col > r.c2 ? to.col - r.c2 : to.col < r.c1 ? to.col - r.c1 : 0;
    if (dr === 0 && dc === 0) return null;
    if (Math.abs(dr) >= Math.abs(dc)) {
      return dr > 0
        ? { dir: 'down', count: dr, rect: { r1: r.r2 + 1, r2: r.r2 + dr, c1: r.c1, c2: r.c2 } }
        : { dir: 'up', count: -dr, rect: { r1: r.r1 + dr, r2: r.r1 - 1, c1: r.c1, c2: r.c2 } };
    }
    return dc > 0
      ? { dir: 'right', count: dc, rect: { r1: r.r1, r2: r.r2, c1: r.c2 + 1, c2: r.c2 + dc } }
      : { dir: 'left', count: -dc, rect: { r1: r.r1, r2: r.r2, c1: r.c1 + dc, c2: r.c1 - 1 } };
  };
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('.ws-unhide')) {
      mouseHandled = false; // the click that follows shows the rows or columns; no selection, no drag
      return;
    }
    const handle = sheet && e.target.closest?.('.ws-fill-handle');
    if (handle && canFill() && (e.pointerType !== 'mouse' || e.button === 0)) {
      e.preventDefault();
      host.focus({ preventScroll: true });
      drag = { fill: true, range: rangeIdx(), plan: null };
      swallowClick = true;
      mouseHandled = e.pointerType === 'mouse';
      stage.setPointerCapture?.(e.pointerId);
      return;
    }
    mouseHandled = e.pointerType === 'mouse' && e.button === 0;
    if (!mouseHandled || !sheet) return;
    const target = e.target.closest?.('.ws-cell, .ws-head');
    if (!target) return;
    if (isPointing()) {
      // typing a formula: a click puts the cell's reference into it (a header is ignored), and a drag makes a range
      e.preventDefault();
      if (!target.classList.contains('ws-cell')) return;
      const at = { row: Number(target.dataset.row), col: Number(target.dataset.col) };
      onPoint({ at, extend: e.shiftKey || extendMode });
      drag = { point: true, last: at };
      stage.setPointerCapture?.(e.pointerId);
      return;
    }
    e.preventDefault(); // no text selection while dragging
    host.focus({ preventScroll: true });
    if (target.dataset.corner) return selectAll();
    if (target.classList.contains('ws-head-col')) {
      const col = cols.ids[Number(target.dataset.col)];
      return selectColumns(e.shiftKey && sel ? sel.col : col, col);
    }
    if (target.classList.contains('ws-head-row')) {
      const row = rows.ids[Number(target.dataset.row)];
      return selectRows(e.shiftKey && sel ? sel.row : row, row);
    }
    const row = rows.ids[Number(target.dataset.row)];
    const col = cols.ids[Number(target.dataset.col)];
    if ((e.shiftKey || extendMode) && sel) {
      select(row, col, { reveal: false, extend: true });
      drag = { start: { row: sel.row, col: sel.col }, moved: true, again: false };
    } else {
      const again = ext === null && sel !== null && sel.row === row && sel.col === col;
      select(row, col, { reveal: false });
      drag = { start: { row, col }, moved: false, again };
    }
    stage.setPointerCapture?.(e.pointerId);
    return undefined;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || (e.buttons & 1) === 0) return;
    if (drag.fill) {
      const to = cellIdxAt(e.clientX, e.clientY);
      const plan = to ? fillOf(to) : null;
      if ((plan?.dir ?? null) !== (drag.plan?.dir ?? null) || (plan?.count ?? 0) !== (drag.plan?.count ?? 0)) {
        drag.plan = plan;
        fillIdx = plan ? plan.rect : null;
        draw();
      }
      const box = scroller.getBoundingClientRect(); // near an edge: keep scrolling, so a long fill can be dragged
      if (e.clientY > box.bottom - 24) scroller.scrollTop += 24;
      else if (e.clientY < box.top + GRID.headerHeight + 24) scroller.scrollTop -= 24;
      if (e.clientX > box.right - 24) scroller.scrollLeft += 24;
      else if (e.clientX < box.left + GRID.headerWidth + 24) scroller.scrollLeft -= 24;
      return;
    }
    if (drag.point) {
      const to = cellIdxAt(e.clientX, e.clientY);
      if (to && (to.row !== drag.last.row || to.col !== drag.last.col)) {
        drag.last = to;
        onPoint({ at: to, extend: true });
      }
      return;
    }
    const at = cellAt(e.clientX, e.clientY);
    if (at && (at.row !== drag.start.row || at.col !== drag.start.col)) drag.moved = true;
    if (at && drag.moved) select(at.row, at.col, { reveal: false, extend: true });
    // near an edge: keep scrolling
    const box = scroller.getBoundingClientRect();
    if (e.clientY > box.bottom - 24) scroller.scrollTop += 24;
    else if (e.clientY < box.top + GRID.headerHeight + 24) scroller.scrollTop -= 24;
    if (e.clientX > box.right - 24) scroller.scrollLeft += 24;
    else if (e.clientX < box.left + GRID.headerWidth + 24) scroller.scrollLeft -= 24;
  });
  const endDrag = () => {
    const d = drag;
    drag = null;
    if (d?.fill) {
      fillIdx = null;
      draw();
      if (d.plan) onFill({ dir: d.plan.dir, count: d.plan.count });
      return;
    }
    if (d && !d.point && !d.moved && d.again) onActivate(); // clicking the selected cell again starts editing it
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', () => {
    if (drag?.fill) {
      fillIdx = null;
      draw();
    }
    drag = null;
  });
  stage.addEventListener('dblclick', (e) => {
    if (sheet && canFill() && e.target.closest?.('.ws-fill-handle')) onFillAuto();
  });
  stage.addEventListener('click', (e) => {
    const unhide = e.target.closest?.('.ws-unhide');
    if (unhide) {
      e.preventDefault();
      onUnhide({ axis: unhide.dataset.axis, ids: unhide.dataset.ids.split(',').map(Number) });
      return;
    }
    if (swallowClick) {
      swallowClick = false;
      mouseHandled = false;
      return;
    }
    if (mouseHandled) {
      mouseHandled = false;
      return;
    }
    if (!sheet) return;
    if (isPointing()) {
      // typing a formula (a finger, or a plain click): the cell's reference goes into it; headers do nothing
      const hit = e.target.closest?.('.ws-cell');
      if (hit) onPoint({ at: { row: Number(hit.dataset.row), col: Number(hit.dataset.col) }, extend: e.shiftKey || extendMode });
      return;
    }
    const head = e.target.closest?.('.ws-head');
    if (head) {
      // a tap on a header selects the whole row or column (the corner: everything)
      if (head.dataset.corner) selectAll();
      else if (head.classList.contains('ws-head-col'))
        selectColumns(cols.ids[Number(head.dataset.col)], cols.ids[Number(head.dataset.col)]);
      else if (head.classList.contains('ws-head-row')) selectRows(rows.ids[Number(head.dataset.row)], rows.ids[Number(head.dataset.row)]);
      host.focus({ preventScroll: true });
      return;
    }
    const cell = e.target.closest?.('.ws-cell');
    if (!cell) return;
    const j = Number(cell.dataset.row);
    const i = Number(cell.dataset.col);
    const growing = (e.shiftKey || extendMode) && sel !== null;
    const again = !growing && ext === null && sel !== null && sel.row === rows.ids[j] && sel.col === cols.ids[i];
    select(rows.ids[j], cols.ids[i], { reveal: false, extend: growing });
    host.focus({ preventScroll: true });
    if (again) onActivate(); // tapping the selected cell again starts editing it, as in a spreadsheet
  });
  host.addEventListener('keydown', (e) => {
    if (e.target === inCell) return; // the editor handles its own keys
    if (!sheet || rows.ids.length === 0 || cols.ids.length === 0) return;
    const cur = selectionInfo();
    const command = e.ctrlKey || e.metaKey;
    if (command && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      selectAll();
      return;
    }
    if (cur && e.key === ' ' && (command || e.shiftKey) && !e.altKey) {
      e.preventDefault(); // Ctrl+Space: the whole column; Shift+Space: the whole row
      if (command) selectColumns(sel.col, sel.col);
      else selectRows(sel.row, sel.row);
      return;
    }
    if (cur && (e.key === 'Enter' || e.key === 'F2')) {
      e.preventDefault();
      onActivate();
      return;
    }
    if (cur && e.key === 'Delete') {
      e.preventDefault();
      onClear(rangeInfo()); // empties the selected cells
      return;
    }
    if (cur && e.key === 'Backspace') {
      e.preventDefault();
      onActivate(''); // starts editing with an empty cell
      return;
    }
    if (cur && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onActivate(e.key); // typing on a selected cell replaces its content
      return;
    }
    let j = cur ? cur.rowIndex : 0;
    let i = cur ? cur.colIndex : 0;
    const startJ = j;
    const startI = i;
    const page = Math.max(Math.floor((viewport().height - GRID.headerHeight) / GRID.rowHeight) - 1, 1);
    const moves = {
      ArrowUp: () => (j -= 1),
      ArrowDown: () => (j += spanAt(sel).rows),
      ArrowLeft: () => (i -= 1),
      ArrowRight: () => (i += spanAt(sel).cols),
      PageUp: () => (j -= page),
      PageDown: () => (j += page),
      Home: () => (i = 0),
      End: () => (i = cols.ids.length - 1),
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    if (e.shiftKey && cur) {
      // grow or shrink the range from its far corner
      const far = { row: ext ? rows.ids.indexOf(ext.row) : cur.rowIndex, col: ext ? cols.ids.indexOf(ext.col) : cur.colIndex };
      j = far.row;
      i = far.col;
      moves[e.key]();
      const to = step(
        { row: clamp(j, 0, rows.ids.length - 1), col: clamp(i, 0, cols.ids.length - 1) },
        0,
        0,
        rows.ids.length,
        cols.ids.length,
      );
      select(
        rows.ids[nearestShown(rows, to.row, to.row >= startJ ? 1 : -1)],
        cols.ids[nearestShown(cols, to.col, to.col >= startI ? 1 : -1)],
        { extend: true },
      );
      return;
    }
    if (cur) moves[e.key]();
    select(
      rows.ids[nearestShown(rows, clamp(j, 0, rows.ids.length - 1), j >= startJ ? 1 : -1)],
      cols.ids[nearestShown(cols, clamp(i, 0, cols.ids.length - 1), i >= startI ? 1 : -1)],
    );
  });
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(queue) : null;
  observer?.observe(scroller);

  return {
    // Show a sheet. Keeps the scroll position when it is the same sheet (a refresh); starts at the top for another one.
    // `nextCalc` gives formula cells their calculated results.
    setSheet(next, nextCalc = null, nextFilter = undefined) {
      const same = sheet && next && sheet.id === next.id;
      sheet = next;
      calc = nextCalc;
      if (nextFilter !== undefined) adoptFilter(nextFilter);
      layout();
      if (same) leaveHiddenRow();
      if (!same) {
        scroller.scrollTop = 0;
        scroller.scrollLeft = 0;
        sel = null;
      }
      draw();
      onSelect(selectionInfo());
      onRange(rangeInfo());
    },
    // The rows a filter hides (Set of row ids) and the columns that carry a condition (Set of column ids). Passing nothing clears both.
    // If the active cell sits in a row that is now hidden, the closest row that is shown becomes active.
    setFilter(view = {}) {
      adoptFilter(view);
      layout();
      leaveHiddenRow();
      draw();
      onSelect(selectionInfo());
      onRange(rangeInfo());
    },
    select,
    // Select the cell `dRow` rows and `dCol` columns away (stays put at the edge).
    move(dRow, dCol) {
      const cur = selectionInfo();
      if (!cur || rows.ids.length === 0 || cols.ids.length === 0) return;
      const span = spanAt(sel); // stepping down or right leaves the whole merged cell
      if (dRow > 0) dRow += span.rows - 1;
      if (dCol > 0) dCol += span.cols - 1;
      select(
        rows.ids[nearestShown(rows, clamp(cur.rowIndex + dRow, 0, rows.ids.length - 1), dRow >= 0 ? 1 : -1)],
        cols.ids[nearestShown(cols, clamp(cur.colIndex + dCol, 0, cols.ids.length - 1), dCol >= 0 ? 1 : -1)],
      );
    },
    getSelection: selectionInfo,
    getRange: rangeInfo,
    // A frame around what was copied: { rowIds, colIds } of the sheet shown, or null to remove it.
    setCopyRect(rect) {
      copyRect = rect;
      draw();
    },
    // Selects the block r1..r2 by c1..c2 (positions on the sheet shown), e.g. after a fill, so it can be seen and copied on.
    selectRect(r1, c1, r2, c2) {
      if (rows.ids[r1] === undefined || cols.ids[c1] === undefined || rows.ids[r2] === undefined || cols.ids[c2] === undefined) return;
      select(rows.ids[r1], cols.ids[c1], { reveal: false });
      if (r1 !== r2 || c1 !== c2) select(rows.ids[r2], cols.ids[c2], { reveal: false, extend: true });
    },
    // How many rows and columns the sheet shows (for keyboard pointing).
    size: () => ({ rows: rows.ids.length, cols: cols.ids.length }),
    // Scrolls so the cell at these indexes is visible.
    revealAt(j, i) {
      if (rows.ids[j] !== undefined && cols.ids[i] !== undefined) reveal(rows.ids[j], cols.ids[i]);
    },
    // Coloured borders around the cells a formula being edited points at: [{ r1, c1, r2, c2, colour }] (indexes). [] clears them.
    setPointRefs(list) {
      const key = JSON.stringify(list);
      if (key === pointKey) return;
      pointKey = key;
      pointRefs = list;
      draw();
    },
    setExtendMode(on) {
      extendMode = !!on;
    },
    selectBlock,
    selectAll,
    selectColumns,
    selectRows,
    focus: () => host.focus({ preventScroll: true }),
    // The text box over the selected cell. open() shows it with `text` and puts the cursor at the end; close() hides it.
    inCell: {
      el: inCell,
      isOpen: () => editing,
      open(text) {
        editing = true;
        inCell.readOnly = false; // a save in flight makes it read-only; never carry that over to the next edit
        inCell.value = text;
        placeEditor();
        inCell.focus({ preventScroll: true });
        inCell.setSelectionRange(inCell.value.length, inCell.value.length);
      },
      close({ focusGrid = true } = {}) {
        if (!editing) return;
        editing = false;
        inCell.hidden = true;
        inCell.readOnly = false;
        inCell.value = '';
        if (focusGrid) host.focus({ preventScroll: true });
      },
      fit: fitEditor,
    },
    redraw: draw,
    // Where a cell would be drawn; used by tests and by "scroll to".
    indexAt: (axis, offset) => indexAt(axis === 'rows' ? rows : cols, offset),
    destroy() {
      alive = false;
      observer?.disconnect();
      host.replaceChildren();
    },
  };
}
