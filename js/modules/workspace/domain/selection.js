// A selection of cells in a sheet: the active cell (where typing goes) and the far corner of a range. Pure: no DOM.
// Everything here works on INDEXES (0-based positions in the row and column order); the grid turns ids into indexes.
import { colLabel } from './spreadsheet.js';

const lo = Math.min;
const hi = Math.max;

// The rectangle between two corners, always with r1 <= r2 and c1 <= c2.
export const rectOf = (a, b) => ({ r1: lo(a.row, b.row), c1: lo(a.col, b.col), r2: hi(a.row, b.row), c2: hi(a.col, b.col) });

export const rectCount = (r) => (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);

export const rectContains = (r, row, col) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2;

// "B2" for one cell, "B2:D5" for a range, "2:5" for whole rows, "B:D" for whole columns, "All" for everything.
export function rectLabel(r, rowCount, colCount) {
  const wholeRows = r.c1 === 0 && r.c2 === colCount - 1;
  const wholeCols = r.r1 === 0 && r.r2 === rowCount - 1;
  if (wholeRows && wholeCols) return 'All';
  if (wholeCols) return r.c1 === r.c2 ? `${colLabel(r.c1)}:${colLabel(r.c1)}` : `${colLabel(r.c1)}:${colLabel(r.c2)}`;
  if (wholeRows) return r.r1 === r.r2 ? `${r.r1 + 1}:${r.r1 + 1}` : `${r.r1 + 1}:${r.r2 + 1}`;
  const a = `${colLabel(r.c1)}${r.r1 + 1}`;
  return rectCount(r) === 1 ? a : `${a}:${colLabel(r.c2)}${r.r2 + 1}`;
}

// What a rectangle covers: 'cell', 'range', 'rows' (whole rows), 'cols' (whole columns) or 'all'.
export function rectKind(r, rowCount, colCount) {
  const wholeRows = r.c1 === 0 && r.c2 === colCount - 1;
  const wholeCols = r.r1 === 0 && r.r2 === rowCount - 1;
  if (wholeRows && wholeCols) return 'all';
  if (wholeCols) return 'cols';
  if (wholeRows) return 'rows';
  return rectCount(r) === 1 ? 'cell' : 'range';
}

// Move a corner by (dRow, dCol), staying inside the sheet.
export const step = (p, dRow, dCol, rowCount, colCount) => ({
  row: hi(0, lo(rowCount - 1, p.row + dRow)),
  col: hi(0, lo(colCount - 1, p.col + dCol)),
});

// Every cell of the rectangle as [rowIndex, colIndex], row by row.
export function cellsOf(r) {
  const out = [];
  for (let row = r.r1; row <= r.r2; row += 1) for (let col = r.c1; col <= r.c2; col += 1) out.push([row, col]);
  return out;
}
