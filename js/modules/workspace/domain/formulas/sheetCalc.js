// Connects a sheet (cells keyed by stable row and column ids) to the calculation engine (positions). Build one per sheet
// whenever the sheet's content or structure may have changed; it reads the sheet and holds nothing the sheet does not.
//   const calc = createSheetCalc(sheet);
//   calc.get(rowId, colId)        the value to show (null when empty); a formula gives its calculated value
//   calc.isFormula(rowId, colId)
//   calc.usesClock, calc.minute   for the screen: a sheet with TODAY or NOW is calculated again when the minute changes
import { MAX_COLS, MAX_ROWS } from './a1.js';
import { createEngine } from './engine.js';

// A sheet's ids in position order, and its cells by position.
function positions(sheet) {
  const rowIds = (sheet.row_order ?? []).slice(0, MAX_ROWS);
  const colIds = (sheet.col_order ?? []).slice(0, MAX_COLS);
  const rowPos = new Map(rowIds.map((id, i) => [id, i]));
  const colPos = new Map(colIds.map((id, i) => [id, i]));
  const cells = [];
  for (const c of sheet.cells.values()) {
    const row = rowPos.get(c.r);
    const col = colPos.get(c.c);
    if (row === undefined || col === undefined) continue; // a cell of a deleted row or column
    const hasFormula = typeof c.formula === 'string';
    if (!hasFormula && (c.value === null || c.value === undefined)) continue; // style only: empty for calculation
    cells.push({ row, col, value: hasFormula ? null : c.value, formula: hasFormula ? c.formula : null });
  }
  return { name: sheet.name ?? '', rows: rowIds.length, cols: colIds.length, cells, rowPos, colPos };
}

// The screen registers the live sheets of the open workbook, so that sort, filter, print, copy and structure changes can
// find a sheet's neighbours without each of them being handed the workbook.
const neighbours = new WeakMap();
export function linkSheets(sheets) {
  for (const s of sheets) neighbours.set(s, sheets);
}
export const linkedSheets = (sheet) => neighbours.get(sheet) ?? [];

// `sheets`: every live sheet of the workbook, so that formulas can read the others. The sheet shown is number 0.
export function createSheetCalc(sheet, { now = Date.now(), sheets = linkedSheets(sheet) } = {}) {
  const own = positions(sheet);
  const { rowPos, colPos } = own;
  const engine = createEngine({ sheets: [own, ...sheets.filter((o) => o.id !== sheet.id).map(positions)], now });
  const at = (rowId, colId) => {
    const row = rowPos.get(rowId);
    const col = colPos.get(colId);
    return row === undefined || col === undefined ? null : { row, col };
  };
  return {
    engine,
    usesClock: engine.usesClock(),
    minute: Math.floor(now / 60000), // the clock minute this was calculated in
    get(rowId, colId) {
      const p = at(rowId, colId);
      return p ? engine.get(p.row, p.col) : null;
    },
    isFormula(rowId, colId) {
      const p = at(rowId, colId);
      return p ? engine.isFormula(p.row, p.col) : false;
    },
  };
}
