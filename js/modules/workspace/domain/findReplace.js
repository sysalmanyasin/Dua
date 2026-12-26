// Find and replace on one sheet. Pure functions, no DOM. A cell is found by what it holds (its text, number or formula) or by
// what a formula shows; only what it holds is ever replaced. A date is stored as a number, so it is found by that number.
import { createSheetCalc } from './formulas/sheetCalc.js';
import { parseFormula } from './formulas/parser.js';
import { parseCellInput } from './spreadsheet.js';
import { setCellsOps } from './toolbarOps.js';

const stored = (cell) => (typeof cell.formula === 'string' ? cell.formula : String(cell.value ?? ''));

function matcher(query, { matchCase = false, wholeCell = false } = {}) {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(wholeCell ? `^${escaped}$` : escaped, matchCase ? 'g' : 'gi');
}

// Matches in reading order: [{ r, c, row, col }] (ids, then positions).
export function findMatches(sheet, query, options = {}) {
  if (!query) return [];
  const re = matcher(query, options);
  const rowPos = new Map(sheet.row_order.map((id, i) => [id, i]));
  const colPos = new Map(sheet.col_order.map((id, i) => [id, i]));
  const calc = createSheetCalc(sheet);
  const has = (text) => text !== '' && text.search(re) !== -1;
  const found = [];
  for (const cell of sheet.cells.values()) {
    const row = rowPos.get(cell.r);
    const col = colPos.get(cell.c);
    if (row === undefined || col === undefined) continue;
    const shown = typeof cell.formula === 'string' ? calc.get(cell.r, cell.c) : null;
    if (has(stored(cell)) || (shown !== null && typeof shown !== 'object' && has(String(shown))))
      found.push({ r: cell.r, c: cell.c, row, col });
  }
  return found.sort((a, b) => a.row - b.row || a.col - b.col);
}

// The operations that replace the matches (or only the cell `only` = { r, c }). { ok, ops, changed, skipped } or { ok: false, error }.
export function replacePlan(sheet, query, replacement, options, baseSeq, only = null) {
  const re = matcher(query, options);
  const cells = [];
  let skipped = 0;
  for (const m of findMatches(sheet, query, options)) {
    if (only && (m.r !== only.r || m.c !== only.c)) continue;
    const cell = sheet.cells.get(`${m.r}:${m.c}`);
    const before = stored(cell);
    const after = before.replace(re, () => replacement); // a function, so that "$" stays "$"
    if (after === before) continue; // found by a formula's result only
    const parsed = parseCellInput(after);
    if (parsed.error || (typeof parsed.formula === 'string' && !parseFormula(parsed.formula).ok)) {
      skipped += 1;
      continue;
    }
    cells.push({ r: m.r, c: m.c, value: parsed.value, formula: parsed.formula, style_id: cell.style_id ?? null });
  }
  if (cells.length === 0)
    return { ok: false, error: skipped > 0 ? 'Nothing was replaced: the new text would break the formula.' : 'Nothing to replace.' };
  return { ok: true, ops: setCellsOps(sheet, baseSeq, cells), changed: cells.length, skipped };
}
