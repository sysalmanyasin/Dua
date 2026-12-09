// Sort (feature 4). Pure: no DOM, no network.
//
// Sorting REARRANGES cells; it never changes what they hold. The rows of the block (below the header, if there is one) are put in the new
// order, and every cell moves with its format. A formula moves like a copy would: its references shift by the distance the row moved
// (=B2*2 sent from row 2 to row 5 becomes =B5*2), the same rule as copying and filling. Formulas outside the block that point into it are NOT
// changed (they keep pointing at the same places, which now hold other rows), as in Excel.
//
// The order of values, ascending: numbers, then text (capitals and accents do not matter), then true/false, then errors; empty cells are
// ALWAYS last, whether ascending or descending. Descending reverses the rest. Equal rows keep the order they had.
//
// The new contents go to the database as ONE all-or-nothing operation (sort_range, migration 1115): if anyone changed a cell of the block since
// the screen last looked, nothing is written and the person is told. At most 5,000 cells may change in one sort.
import { translateFormula } from './formulas/rewrite.js';
import { buildOp } from './spreadsheet.js';
import { cellAt } from './toolbarOps.js';

export const MAX_SORT_CELLS = 5000;
export const MAX_SORT_KEYS = 3;

const fail = (error) => ({ ok: false, error });
const filled = (cell) => !!cell && ((cell.value !== null && cell.value !== undefined) || typeof cell.formula === 'string');
const collator = new Intl.Collator('en', { sensitivity: 'base' });

// What a cell counts as when sorting: { rank, value }. rank 0 number, 1 text, 2 boolean, 3 error, 4 empty.
function sortValue(sheet, calc, row, col) {
  const r = sheet.row_order[row];
  const c = sheet.col_order[col];
  const cell = cellAt(sheet, r, c);
  if (!filled(cell)) return { rank: 4, value: null };
  const v = typeof cell.formula === 'string' ? (calc ? calc.get(r, c) : null) : cell.value;
  if (v !== null && typeof v === 'object') return { rank: 3, value: String(v.error ?? '') };
  if (typeof v === 'number') return { rank: 0, value: v };
  if (typeof v === 'boolean') return { rank: 2, value: v ? 1 : 0 };
  if (v === null || v === undefined || v === '') return { rank: 4, value: null };
  return { rank: 1, value: String(v) };
}

function compareValues(a, b, desc) {
  if (a.rank === 4 || b.rank === 4) return a.rank === b.rank ? 0 : a.rank === 4 ? 1 : -1; // empty cells stay last either way
  let out;
  if (a.rank !== b.rank) out = a.rank - b.rank;
  else if (a.rank === 1) out = collator.compare(a.value, b.value);
  else out = a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
  return desc ? -out : out;
}

// The block of data around a cell: grows in every direction while the cells next to it are filled (what Excel calls the current region).
export function currentRegion(sheet, row, col) {
  const nonEmpty = (r, c) =>
    r >= 0 &&
    c >= 0 &&
    r < sheet.row_order.length &&
    c < sheet.col_order.length &&
    filled(cellAt(sheet, sheet.row_order[r], sheet.col_order[c]));
  let r1 = row;
  let r2 = row;
  let c1 = col;
  let c2 = col;
  for (let grew = true; grew;) {
    grew = false;
    const anyIn = (rows, cols) => rows.some((r) => cols.some((c) => nonEmpty(r, c)));
    const span = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
    if (r1 > 0 && anyIn([r1 - 1], span(Math.max(c1 - 1, 0), Math.min(c2 + 1, sheet.col_order.length - 1)))) ((r1 -= 1), (grew = true));
    if (r2 < sheet.row_order.length - 1 && anyIn([r2 + 1], span(Math.max(c1 - 1, 0), Math.min(c2 + 1, sheet.col_order.length - 1))))
      ((r2 += 1), (grew = true));
    if (c1 > 0 && anyIn(span(Math.max(r1 - 1, 0), Math.min(r2 + 1, sheet.row_order.length - 1)), [c1 - 1])) ((c1 -= 1), (grew = true));
    if (c2 < sheet.col_order.length - 1 && anyIn(span(Math.max(r1 - 1, 0), Math.min(r2 + 1, sheet.row_order.length - 1)), [c2 + 1]))
      ((c2 += 1), (grew = true));
  }
  return { r1, c1, r2, c2 };
}

// A guess whether the first row of the block is a header: every cell in it is text, and some column below holds a number.
export function looksLikeHeader(sheet, block) {
  if (block.r2 <= block.r1) return false;
  let texts = 0;
  let numberBelow = false;
  for (let c = block.c1; c <= block.c2; c += 1) {
    const top = cellAt(sheet, sheet.row_order[block.r1], sheet.col_order[c]);
    if (!filled(top)) return false;
    if (typeof top.formula === 'string' || typeof top.value !== 'string') return false;
    texts += 1;
    const below = cellAt(sheet, sheet.row_order[block.r1 + 1], sheet.col_order[c]);
    if (below && typeof below.value === 'number') numberBelow = true;
  }
  return texts > 0 && numberBelow;
}

// block = { r1, c1, r2, c2 } positions. keys = [{ col: position of the column to sort by, dir: 'asc' | 'desc' }] (the first is the main key).
// -> { ok, ops, changed, rows } | { ok: false, error }   (ops is empty when the rows are already in that order)
export function sortPlan(sheet, block, keys, { header = false, calc = null, baseSeq }) {
  if (!Array.isArray(keys) || keys.length === 0) return fail('Choose a column to sort by.');
  if (keys.length > MAX_SORT_KEYS) return fail(`Sort by at most ${MAX_SORT_KEYS} columns.`);
  for (const k of keys) {
    if (!Number.isInteger(k.col) || k.col < block.c1 || k.col > block.c2)
      return fail('Every column to sort by must be inside the selection.');
    if (k.dir !== 'asc' && k.dir !== 'desc') return fail('Choose A to Z or Z to A for each column.');
  }
  const first = header ? block.r1 + 1 : block.r1;
  const count = block.r2 - first + 1;
  if (count < 2) return fail('There are not enough rows to sort. Select at least two rows below the header.');
  const rowsOf = Array.from({ length: count }, (_, k) => first + k);
  const keyed = rowsOf.map((row) => ({ row, vals: keys.map((k) => sortValue(sheet, calc, row, k.col)) }));
  keyed.sort((a, b) => {
    for (let i = 0; i < keys.length; i += 1) {
      const d = compareValues(a.vals[i], b.vals[i], keys[i].dir === 'desc');
      if (d !== 0) return d;
    }
    return a.row - b.row; // equal rows keep their order
  });
  const writes = [];
  keyed.forEach((src, k) => {
    const dest = first + k;
    if (src.row === dest) return;
    for (let c = block.c1; c <= block.c2; c += 1) {
      const r = sheet.row_order[dest];
      const col = sheet.col_order[c];
      const from = cellAt(sheet, sheet.row_order[src.row], col);
      const here = cellAt(sheet, r, col);
      const next = {
        r,
        c: col,
        value: from && typeof from.formula !== 'string' ? (from.value ?? null) : null,
        formula: from && typeof from.formula === 'string' ? translateFormula(from.formula, dest - src.row, 0) : null,
        style_id: from ? (from.style_id ?? null) : null,
      };
      const same =
        (here?.value ?? null) === next.value && (here?.formula ?? null) === next.formula && (here?.style_id ?? null) === next.style_id;
      if (!same) writes.push(next);
    }
  });
  if (writes.length === 0) return { ok: true, ops: [], changed: 0, rows: count };
  if (writes.length > MAX_SORT_CELLS) {
    return fail(
      `This sort would change ${writes.length.toLocaleString('en-US')} cells. A sort can change at most ${MAX_SORT_CELLS.toLocaleString('en-US')} at once, so select fewer rows or columns.`,
    );
  }
  const ops = [
    buildOp('sort_range', {
      sheet_id: sheet.id,
      base_seq: baseSeq,
      rows: rowsOf.map((p) => sheet.row_order[p]),
      cols: Array.from({ length: block.c2 - block.c1 + 1 }, (_, k) => sheet.col_order[block.c1 + k]),
      cells: writes,
    }),
  ];
  return { ok: true, ops, changed: writes.length, rows: count };
}
