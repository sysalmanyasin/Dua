import { linkedSheets } from './formulas/sheetCalc.js';
// What the toolbar does, as database operations. Pure: no DOM, no network. Every function takes the sheet as the browser holds it
// (the model's shape) and returns { ok: true, ops } or { ok: false, error } with a plain sentence. The ops are applied by the
// same sender as cell edits; the database is the judge (workspace_apply_ops) and the reference model mirrors it.
//
// Rules that bit before (see workspace.next-session.md sections 3e and 3f, 3i):
//  * Every cell write REPLACES the whole cell, so the value, the formula and the style id are always sent together.
//  * Formulas are stored as A1 text. Inserting or deleting rows or columns therefore sends the insert or delete AND the rewritten
//    formula text of every formula it affects, in the SAME batch, all with the same base_seq (migration 1112 lets them through).
//  * Row and column ids are never reused; new ones start at 1000 and the caller supplies a seed above anything ever used.
import { rewriteForDelete, rewriteForInsert } from './formulas/rewrite.js';
import { buildOp, LIMITS, styleValid } from './spreadsheet.js';

export const MAX_FORMAT_CELLS = 20000; // cells one action may change
const CHUNK = 2000; // cells in one set_cells operation (the database accepts 5,000)
const MAX_STYLES = 500; // per sheet
const MAX_STYLE_ID = 10000;
const MAX_NEW_AT_ONCE = 1000; // ids in one insert

const fail = (error) => ({ ok: false, error });
const key = (r, c) => `${r}:${c}`;

// ───────── styles ─────────
// The same style written one way: keys in a fixed order, nothing empty. Two equal styles give the same text.
export function canonicalStyle(style) {
  const out = {};
  for (const k of Object.keys(style ?? {}).sort()) {
    const v = style[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === 'borders') {
      const b = {};
      for (const side of ['top', 'right', 'bottom', 'left']) if (v[side]) b[side] = v[side];
      if (Object.keys(b).length) out.borders = b;
    } else if (k === 'numfmt') {
      if (v.type && v.type !== 'general') out.numfmt = { ...v };
      else if (v.type === 'general' && Object.keys(v).length > 1) out.numfmt = { ...v };
    } else out[k] = v;
  }
  return out;
}
export const styleText = (style) => JSON.stringify(canonicalStyle(style));

// Finds the id of an equal style in the sheet or hands out the next free one. Returns { id, added } or null when full.
export function styleIds(sheet) {
  const byText = new Map();
  let top = 0;
  for (const [id, st] of sheet.styles) {
    byText.set(styleText(st), id);
    top = Math.max(top, id);
  }
  const added = new Map(); // id -> style, to send
  return {
    idFor(style) {
      const clean = canonicalStyle(style);
      if (Object.keys(clean).length === 0) return { id: null };
      const text = JSON.stringify(clean);
      if (byText.has(text)) return { id: byText.get(text) };
      if (sheet.styles.size + added.size >= MAX_STYLES || top + 1 > MAX_STYLE_ID) return { error: true };
      top += 1;
      byText.set(text, top);
      added.set(top, clean);
      return { id: top };
    },
    added: () => [...added].map(([style_id, style]) => ({ style_id, style })),
  };
}

export const cellAt = (sheet, r, c) => sheet.cells.get(key(r, c)) ?? null;
export const styleOf = (sheet, cell) => (cell && cell.style_id !== null ? (sheet.styles.get(cell.style_id) ?? {}) : {});

function chunks(list) {
  const out = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}
// set_styles carries at most 200 styles per operation.
export const styleOps = (sheet, added) => {
  const out = [];
  for (let i = 0; i < added.length; i += LIMITS.stylesPerOperation) {
    out.push(buildOp('set_styles', { sheet_id: sheet.id, styles: added.slice(i, i + LIMITS.stylesPerOperation) }));
  }
  return out;
};
export const setCellsOps = (sheet, baseSeq, cells) =>
  chunks(cells).map((part) => buildOp('set_cells', { sheet_id: sheet.id, base_seq: baseSeq, cells: part }));

const rangeSize = (range) => range.rowIds.length * range.colIds.length;
const tooBig = () => fail(`Select fewer cells: one change can cover at most ${MAX_FORMAT_CELLS.toLocaleString('en-US')} cells.`);

// ───────── formatting ─────────
// `change(style) -> style` computes the new style of each cell from its current one. Cells whose style would not change are left
// out. `range` is { rowIds, colIds } (what the grid reports).
export function formatCells(sheet, range, change, baseSeq) {
  return formatCellsAt(sheet, range, baseSeq, (style) => change(style));
}

// Sets (or, with null/undefined, removes) keys of the style. `patch` is { weight: 'bold', bg: '#ffeecc', halign: null, ... }.
// borders and numfmt are merged inside: { borders: { top: 'thin', left: null } } sets one side and removes another.
export function applyPatch(style, patch) {
  const next = { ...style };
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'borders') {
      const b = { ...(next.borders ?? {}) };
      for (const [side, w] of Object.entries(v ?? {})) {
        if (w === null || w === undefined) delete b[side];
        else b[side] = w;
      }
      if (Object.keys(b).length) next.borders = b;
      else delete next.borders;
    } else if (k === 'numfmt') {
      if (v === null || v === undefined) delete next.numfmt;
      else next.numfmt = { ...v };
    } else if (v === null || v === undefined) delete next[k];
    else next[k] = v;
  }
  return next;
}
export const formatPatch = (sheet, range, patch, baseSeq) => formatCells(sheet, range, (s) => applyPatch(s, patch), baseSeq);

// Remove all formatting from the cells (their content stays).
export const clearFormats = (sheet, range, baseSeq) => formatCells(sheet, range, () => ({}), baseSeq);

// Empty the cells but keep their formatting.
export function clearContents(sheet, range, baseSeq) {
  if (rangeSize(range) > MAX_FORMAT_CELLS) return tooBig();
  const cells = [];
  for (const r of range.rowIds) {
    for (const c of range.colIds) {
      const cell = cellAt(sheet, r, c);
      if (!cell || (cell.value === null && cell.formula === null)) continue;
      cells.push({ r, c, value: null, formula: null, style_id: cell.style_id ?? null });
    }
  }
  return { ok: true, ops: setCellsOps(sheet, baseSeq, cells) };
}

// Empty the cells AND remove their formatting.
export function clearAll(sheet, range, baseSeq) {
  if (rangeSize(range) > MAX_FORMAT_CELLS) return tooBig();
  const cells = [];
  for (const r of range.rowIds) {
    for (const c of range.colIds) {
      const cell = cellAt(sheet, r, c);
      if (!cell || (cell.value === null && cell.formula === null && cell.style_id === null)) continue;
      cells.push({ r, c, value: null, formula: null, style_id: null });
    }
  }
  return { ok: true, ops: setCellsOps(sheet, baseSeq, cells) };
}

// Borders for a range, the way a spreadsheet draws them: 'all' (every line), 'outer' (the edge), 'none', or one side of the
// whole range ('top', 'bottom', 'left', 'right'). `weight` is 'thin', 'medium' or 'thick'.
export function bordersFor(sheet, range, mode, weight, baseSeq) {
  const rowAt = new Map(range.rowIds.map((id, i) => [id, i]));
  const colAt = new Map(range.colIds.map((id, i) => [id, i]));
  const lastRow = range.rowIds.length - 1;
  const lastCol = range.colIds.length - 1;
  return formatCellsAt(sheet, range, baseSeq, (style, r, c) => {
    const i = rowAt.get(r);
    const j = colAt.get(c);
    const sides = {};
    if (mode === 'none') return applyPatch(style, { borders: { top: null, right: null, bottom: null, left: null } });
    if (mode === 'all') Object.assign(sides, { top: weight, right: weight, bottom: weight, left: weight });
    if (mode === 'outer' || mode === 'top') if (i === 0) sides.top = weight;
    if (mode === 'outer' || mode === 'bottom') if (i === lastRow) sides.bottom = weight;
    if (mode === 'outer' || mode === 'left') if (j === 0) sides.left = weight;
    if (mode === 'outer' || mode === 'right') if (j === lastCol) sides.right = weight;
    return applyPatch(style, { borders: sides });
  });
}

// formatCells where the change needs to know which cell it is.
function formatCellsAt(sheet, range, baseSeq, change) {
  if (rangeSize(range) > MAX_FORMAT_CELLS) return tooBig();
  const table = styleIds(sheet);
  const cells = [];
  for (const r of range.rowIds) {
    for (const c of range.colIds) {
      const cell = cellAt(sheet, r, c);
      const before = canonicalStyle(styleOf(sheet, cell));
      const after = canonicalStyle(change(before, r, c));
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      if (!styleValid(after)) return fail('That format is not allowed.');
      const got = table.idFor(after);
      if (got.error) return fail(`A sheet can hold at most ${MAX_STYLES} different formats. Clear some formatting first.`);
      cells.push({ r, c, value: cell?.value ?? null, formula: cell?.formula ?? null, style_id: got.id });
    }
  }
  if (cells.length === 0) return { ok: true, ops: [] };
  const ops = [];
  ops.push(...styleOps(sheet, table.added()));
  ops.push(...setCellsOps(sheet, baseSeq, cells));
  return { ok: true, ops };
}

// ───────── rows and columns ─────────
const orderOf = (sheet, axis) => (axis === 'row' ? sheet.row_order : sheet.col_order);
const noun = (axis, n) => `${axis}${n === 1 ? '' : 's'}`;

// Every formula cell as { r, c, row, col, text } (row and col are positions).
function formulaCells(sheet) {
  const rowAt = new Map(sheet.row_order.map((id, i) => [id, i]));
  const colAt = new Map(sheet.col_order.map((id, i) => [id, i]));
  const out = [];
  for (const cell of sheet.cells.values()) {
    if (cell.formula === null || cell.formula === undefined) continue;
    const row = rowAt.get(cell.r);
    const col = colAt.get(cell.c);
    if (row === undefined || col === undefined) continue;
    out.push({ cell, row, col });
  }
  return out;
}

// The set_cells that re-write the formulas that `rewrite(text)` changes. `skip(cell)` leaves a cell out.
function rewriteOps(sheet, baseSeq, rewrite, skip = () => false) {
  const cells = [];
  for (const { cell } of formulaCells(sheet)) {
    if (skip(cell)) continue;
    const text = rewrite(cell.formula);
    if (text === cell.formula) continue;
    cells.push({ r: cell.r, c: cell.c, value: null, formula: text, style_id: cell.style_id ?? null });
  }
  return setCellsOps(sheet, baseSeq, cells);
}

// The formulas of every OTHER sheet that point at `changed`, rewritten.
export function otherSheetOps(sheets, changed, baseSeq, rewrite) {
  const on = { sheet: changed.name, own: false };
  return sheets.filter((s) => s.id !== changed.id).flatMap((s) => rewriteOps(s, baseSeq, (text) => rewrite(text, on)));
}

// New ids for an insert: above every id the browser knows and above `idSeed` (the caller passes something time-based, because
// ids that were deleted are not visible here and ids are never reused). The database refuses a clash; the person tries again.
function newIds(sheet, axis, count, idSeed) {
  const known = Math.max(0, ...orderOf(sheet, axis), ...[...sheet.cells.values()].map((c) => (axis === 'row' ? c.r : c.c)));
  const first = Math.max(1000, known + 1, idSeed ?? 0);
  return Array.from({ length: count }, (_, i) => first + i);
}

// Insert `count` rows or columns. `index` is the position of the first selected row or column; where is 'before' (the new ones
// go in front of it) or 'after' (behind the LAST selected one, whose position is `index`).
export function insertAxis(sheet, axis, index, count, where, baseSeq, idSeed) {
  const order = orderOf(sheet, axis);
  const limit = axis === 'row' ? LIMITS.rows : LIMITS.cols;
  if (!Number.isInteger(count) || count < 1) return fail(`Choose how many ${axis}s to insert.`);
  if (count > MAX_NEW_AT_ONCE) return fail(`Insert at most ${MAX_NEW_AT_ONCE} ${axis}s at once.`);
  if (order.length + count > limit) return fail(`A sheet can have at most ${limit.toLocaleString('en-US')} ${axis}s.`);
  if (!(index >= 0 && index < order.length)) return fail(`That ${axis} is not on the sheet.`);
  const at = where === 'after' ? index + 1 : index; // where the first new one sits
  const after = at === 0 ? null : order[at - 1];
  const ids = newIds(sheet, axis, count, idSeed);
  const insert = buildOp(axis === 'row' ? 'insert_rows' : 'insert_cols', { sheet_id: sheet.id, after, ids, base_seq: baseSeq });
  return {
    ok: true,
    ops: [
      insert,
      ...rewriteOps(sheet, baseSeq, (text) => rewriteForInsert(text, axis, at, count, { sheet: sheet.name, own: true })),
      ...otherSheetOps(linkedSheets(sheet), sheet, baseSeq, (text, on) => rewriteForInsert(text, axis, at, count, on)),
    ],
    ids,
  };
}

// Delete the rows or columns at these positions.
export function deleteAxis(sheet, axis, indexes, baseSeq) {
  const order = orderOf(sheet, axis);
  const gone = [...new Set(indexes)].filter((i) => i >= 0 && i < order.length).sort((a, b) => a - b);
  if (gone.length === 0) return fail(`Select the ${axis}s to delete.`);
  if (gone.length >= order.length) return fail(`A sheet needs at least one ${axis}, so they cannot all be deleted.`);
  if (gone.length > 1000) return fail(`Delete at most 1,000 ${axis}s at once.`);
  const ids = gone.map((i) => order[i]);
  const goneIds = new Set(ids);
  const del = buildOp(axis === 'row' ? 'delete_rows' : 'delete_cols', { sheet_id: sheet.id, ids, base_seq: baseSeq });
  const inGone = (cell) => goneIds.has(axis === 'row' ? cell.r : cell.c);
  return {
    ok: true,
    ops: [
      del,
      ...rewriteOps(sheet, baseSeq, (text) => rewriteForDelete(text, axis, gone, { sheet: sheet.name, own: true }), inGone),
      ...otherSheetOps(linkedSheets(sheet), sheet, baseSeq, (text, on) => rewriteForDelete(text, axis, gone, on)),
    ],
    ids,
  };
}

// Row heights and column widths in pixels (10 to 2000). `sizes` is { id: px }.
export function resizeAxis(sheet, axis, sizes) {
  const entries = Object.entries(sizes);
  if (entries.length === 0) return fail(`Select a ${axis}.`);
  for (const [, px] of entries) {
    if (!(Number.isInteger(px) && px >= 10 && px <= 2000)) return fail('A size is a whole number from 10 to 2000.');
  }
  return { ok: true, ops: [buildOp('resize', { sheet_id: sheet.id, [axis === 'row' ? 'rows' : 'cols']: sizes })] };
}

// Hide rows or columns (a size of 0, migration 1115) and show them again. Hidden ones keep their data and their formulas; at least one row and
// one column must stay shown. Showing brings back the standard size.
const sizesOf = (sheet, axis) => (axis === 'row' ? sheet.row_sizes : sheet.col_sizes) ?? {};
const word = (axis) => (axis === 'row' ? 'row' : 'column');
export function hideAxis(sheet, axis, ids) {
  if (ids.length === 0) return fail(`Select a ${word(axis)} to hide.`);
  const order = axis === 'row' ? sheet.row_order : sheet.col_order;
  const sizes = sizesOf(sheet, axis);
  const gone = new Set(ids);
  if (!order.some((id) => !gone.has(id) && sizes[id] !== 0)) return fail(`At least one ${word(axis)} must stay shown.`);
  const fresh = ids.filter((id) => sizes[id] !== 0);
  if (fresh.length === 0) return { ok: true, ops: [] };
  return {
    ok: true,
    ops: [buildOp('resize', { sheet_id: sheet.id, [axis === 'row' ? 'rows' : 'cols']: Object.fromEntries(fresh.map((id) => [id, 0])) })],
  };
}
// ids = the ones to show, or null for every hidden one on the sheet
export function showAxis(sheet, axis, ids = null) {
  const sizes = sizesOf(sheet, axis);
  const order = axis === 'row' ? sheet.row_order : sheet.col_order;
  const hidden = order.filter((id) => sizes[id] === 0 && (ids === null || ids.includes(id)));
  if (hidden.length === 0) return fail(`No ${word(axis)}s are hidden${ids === null ? '' : ' there'}.`);
  return {
    ok: true,
    ops: [
      buildOp('resize', { sheet_id: sheet.id, [axis === 'row' ? 'rows' : 'cols']: Object.fromEntries(hidden.map((id) => [id, null])) }),
    ],
  };
}

// Frozen panes: the first `rows` rows and `cols` columns stay in view while the rest scrolls (0 to 20 rows, 0 to 10 columns).
export function freezeAxes(sheet, rows, cols) {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 0 || cols < 0)
    return fail('Choose how many rows and columns to freeze.');
  if (rows > 20) return fail('At most 20 rows can be frozen.');
  if (cols > 10) return fail('At most 10 columns can be frozen.');
  if (rows >= sheet.row_order.length || cols >= sheet.col_order.length) return fail('At least one row and one column must stay unfrozen.');
  if (rows === sheet.frozen_rows && cols === sheet.frozen_cols) return { ok: true, ops: [] };
  return { ok: true, ops: [buildOp('set_freeze', { sheet_id: sheet.id, frozen_rows: rows, frozen_cols: cols })] };
}

export const describeAxis = noun;
