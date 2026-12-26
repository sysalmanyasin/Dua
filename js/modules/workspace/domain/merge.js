// Merged cells. A merge is one style key on its first (top left) cell: span = [rows, columns]. So undo, copy, duplicate and
// restore points carry it like any format. It is drawn ONLY while every other cell it covers is empty: if a value arrives there
// (a paste, another person's typing, a row inserted or deleted), the cells show separately again and nothing is ever hidden.
import { applyPatch, formatCells } from './toolbarOps.js';

const filled = (cell) => cell !== undefined && (typeof cell.formula === 'string' || (cell.value !== null && cell.value !== ''));
const spanOf = (sheet, cell) => {
  const span = cell && cell.style_id !== null ? sheet.styles?.get(cell.style_id)?.span : null;
  return Array.isArray(span) ? span : null;
};

// { anchors: "rowId:colId" -> { rows, cols }, covered: "rowId:colId" -> the anchor's key }
export function mergeMap(sheet) {
  const anchors = new Map();
  const covered = new Map();
  if (!sheet) return { anchors, covered };
  const rowPos = new Map(sheet.row_order.map((id, i) => [id, i]));
  const colPos = new Map(sheet.col_order.map((id, i) => [id, i]));
  const found = [];
  for (const [key, cell] of sheet.cells) {
    const span = spanOf(sheet, cell);
    const row = rowPos.get(cell.r);
    const col = colPos.get(cell.c);
    if (span && row !== undefined && col !== undefined) found.push({ key, row, col, rows: span[0], cols: span[1] });
  }
  found.sort((a, b) => a.row - b.row || a.col - b.col); // of two that overlap, the first in reading order wins
  for (const m of found) {
    const rowIds = sheet.row_order.slice(m.row, m.row + m.rows);
    const colIds = sheet.col_order.slice(m.col, m.col + m.cols);
    const others = rowIds.flatMap((r) => colIds.map((c) => `${r}:${c}`)).filter((k) => k !== m.key);
    if (others.length === 0 || covered.has(m.key) || others.some((k) => filled(sheet.cells.get(k)) || covered.has(k) || anchors.has(k)))
      continue;
    anchors.set(m.key, { rows: rowIds.length, cols: colIds.length });
    for (const k of others) covered.set(k, m.key);
  }
  return { anchors, covered };
}

const fail = (error) => ({ ok: false, error });

// The toolbar's one button: unmerge the merged cell that is selected, otherwise merge the selection.
export function mergePlan(sheet, range, baseSeq) {
  const { rowIds, colIds } = range;
  const keys = rowIds.flatMap((r) => colIds.map((c) => `${r}:${c}`));
  const { anchors, covered } = mergeMap(sheet);
  const [first, ...rest] = keys;
  const one = { ...range, rowIds: rowIds.slice(0, 1), colIds: colIds.slice(0, 1) };
  if (anchors.has(first)) {
    const own = anchors.get(first);
    if (rowIds.length <= own.rows && colIds.length <= own.cols)
      return formatCells(sheet, one, (s) => applyPatch(s, { span: null }), baseSeq);
  }
  if (rest.length === 0) return fail('Select two or more cells to merge.');
  if (rowIds.length > 100 || colIds.length > 100) return fail('A merged cell can be at most 100 rows by 100 columns.');
  if (keys.some((k) => anchors.has(k) || covered.has(k))) return fail('Part of the selection is already merged. Unmerge it first.');
  if (rest.some((k) => filled(sheet.cells.get(k))))
    return fail('Only the top left cell may hold something. Move or clear the other cells, then merge.');
  return formatCells(sheet, one, (s) => applyPatch(s, { span: [rowIds.length, colIds.length] }), baseSeq);
}
