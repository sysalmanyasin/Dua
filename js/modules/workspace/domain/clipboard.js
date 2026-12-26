import { linkedSheets } from './formulas/sheetCalc.js';
// Copy, cut and paste for Sheets (feature 1). Pure: no DOM, no network, no clipboard API. The screen reads the clipboard and calls these.
//
// Two kinds of paste:
//  * INTERNAL: the block was copied from a Workspace sheet in this browser tab. It keeps formulas (references move as when a
//    formula is copied, see translateFormula) and formats. "Paste special" can keep only the values or only the formats.
//  * TEXT: anything else (Excel, Google Sheets, a text file): rows separated by line breaks, cells by tabs, a cell that holds a tab,
//    a line break or a quote is wrapped in quotes with the quote doubled. Each cell is read as if it had been typed (a number
//    becomes a number, "00123" stays text, "=A1+1" becomes a formula).
// CUT is a move: the cells go to the new place and every formula that pointed at them follows (moveRefs). It works inside one sheet.
//
// Rules: a paste is never half written silently. It is refused whole, with a plain sentence, when it would run past the last row or
// column, is bigger than MAX_PASTE_CELLS, or would pass the sheet's cell limit. The database still judges every operation.
import { moveRefs, translateFormula } from './formulas/rewrite.js';
import { dateStyleId, parseCellInput } from './cellInput.js';
import { describeCell } from './grid.js';
import { canonicalStyle, cellAt, MAX_FORMAT_CELLS, otherSheetOps, setCellsOps, styleIds, styleOps, styleOf } from './toolbarOps.js';
import { LIMITS, styleValid } from './spreadsheet.js';

export const MAX_PASTE_CELLS = MAX_FORMAT_CELLS;
const MAX_FILLED = 50000;

const fail = (error) => ({ ok: false, error });
const key = (r, c) => `${r}:${c}`;
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

// ───────── text <-> table ─────────
// "a\tb\n\"x\ty\"\tz" -> [['a','b'],['x\ty','z']]. Accepts \r\n, \n and \r. One trailing line break (as Excel adds) is not a row.
export function parseTable(text) {
  const src = String(text ?? '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let atStart = true; // at the start of a cell (a quote opens quoting only there)
  let seen = false; // anything read since the last row break
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && atStart) {
      quoted = true;
      atStart = false;
      seen = true;
    } else if (ch === '\t') {
      row.push(cell);
      cell = '';
      atStart = true;
      seen = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atStart = true;
      seen = false;
    } else {
      cell += ch;
      atStart = false;
      seen = true;
    }
  }
  if (seen || cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// The reverse: the text Excel and Google Sheets expect (cells with a tab, line break or quote are quoted).
export function formatTable(rows) {
  const one = (t) => (/[\t\n\r"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
  return rows.map((r) => r.map(one).join('\t')).join('\n');
}

// ───────── copying ─────────
// range = { rowIds, colIds } (what the grid reports) plus r1, c1 (the first row and column positions). calc is the sheet's
// calculation (createSheetCalc), used for the text of formula cells. Returns the clip, or { ok: false, error }.
export function copyBlock(sheet, range, calc = null, { cut = false } = {}) {
  const rows = range.rowIds.length;
  const cols = range.colIds.length;
  if (rows * cols > MAX_PASTE_CELLS)
    return fail(`Select fewer cells: one copy can hold at most ${MAX_PASTE_CELLS.toLocaleString('en-US')} cells.`);
  const cells = [];
  const table = [];
  for (const r of range.rowIds) {
    const line = [];
    const textLine = [];
    for (const c of range.colIds) {
      const cell = cellAt(sheet, r, c);
      const shown = describeCell(sheet, r, c, calc);
      const result = cell && typeof cell.formula === 'string' && calc ? calc.get(r, c) : (cell?.value ?? null);
      textLine.push(
        cell && typeof cell.formula === 'string' ? shown.text : cell?.value === null || cell?.value === undefined ? '' : String(shown.text),
      );
      const style = styleOf(sheet, cell);
      line.push(
        cell && (cell.value !== null || cell.formula !== null || cell.style_id !== null)
          ? { value: cell.value ?? null, formula: cell.formula ?? null, result, style: canonicalStyle(style) }
          : null,
      );
    }
    cells.push(line);
    table.push(textLine);
  }
  return {
    ok: true,
    clip: { sheetId: sheet.id, r1: range.r1, c1: range.c1, rows, cols, cells, cut, text: formatTable(table) },
  };
}

// ───────── pasting ─────────
// What lies under the paste: the anchor ({ row, col } positions of the first target cell) and how far it reaches.
function fits(sheet, anchor, rows, cols) {
  const missingRows = Math.max(anchor.row + rows - sheet.row_order.length, 0);
  const missingCols = Math.max(anchor.col + cols - sheet.col_order.length, 0);
  if (missingRows === 0 && missingCols === 0) return null;
  const parts = [];
  if (missingRows) parts.push(plural(missingRows, 'row'));
  if (missingCols) parts.push(plural(missingCols, 'column'));
  return `This does not fit: it needs ${parts.join(' and ')} more than the sheet has after the first selected cell. Nothing was pasted. Insert them first, or select a cell further up or left.`;
}

// How many times the clip repeats over a larger selection (Excel does this for one cell, and for whole multiples).
function tiles(clipRows, clipCols, target) {
  if (!target) return { rows: clipRows, cols: clipCols };
  const tr = target.rows >= clipRows && target.rows % clipRows === 0 ? target.rows : clipRows;
  const tc = target.cols >= clipCols && target.cols % clipCols === 0 ? target.cols : clipCols;
  return { rows: tr, cols: tc };
}

const emptyWrite = (r, c, style_id = null) => ({ r, c, value: null, formula: null, style_id });
const isEmptyCell = (cell) => !cell || (cell.value === null && cell.formula === null && cell.style_id === null);

// Pastes an internal clip. anchor = { row, col } positions; mode = 'all' | 'values' | 'formats'; target = { rows, cols } of the
// selection (so one copied cell can fill a block); baseSeq = the sheet's seq the person is looking at.
// -> { ok: true, ops, written, clearedSource } | { ok: false, error }
export function pasteClip(sheet, clip, anchor, { mode = 'all', target = null, baseSeq }) {
  if (clip.cut) return pasteMove(sheet, clip, anchor, baseSeq);
  const size = tiles(clip.rows, clip.cols, target);
  const tooFar = fits(sheet, anchor, size.rows, size.cols);
  if (tooFar) return fail(tooFar);
  if (size.rows * size.cols > MAX_PASTE_CELLS)
    return fail(`This is too big to paste at once (the limit is ${MAX_PASTE_CELLS.toLocaleString('en-US')} cells).`);
  const table = styleIds(sheet);
  const writes = new Map();
  let filledAfter = sheet.cells.size;
  for (let i = 0; i < size.rows; i += 1) {
    for (let j = 0; j < size.cols; j += 1) {
      const from = clip.cells[i % clip.rows][j % clip.cols];
      const r = sheet.row_order[anchor.row + i];
      const c = sheet.col_order[anchor.col + j];
      const here = cellAt(sheet, r, c);
      const hereStyle = here ? here.style_id : null;
      let next;
      if (mode === 'formats') {
        if (!from && hereStyle === null) continue;
        const got = from ? table.idFor(from.style) : { id: null };
        if (got.error) return fail('A sheet can hold at most 500 different formats. Clear some formatting first.');
        if (!styleValid(from ? from.style : {})) return fail('That format is not allowed.');
        next = { r, c, value: here?.value ?? null, formula: here?.formula ?? null, style_id: got.id };
      } else if (mode === 'values') {
        if (!from && (!here || (here.value === null && here.formula === null))) continue;
        const result = from ? from.result : null;
        if (result !== null && typeof result === 'object') {
          next = { r, c, value: result.error, formula: null, style_id: hereStyle }; // an error is pasted as its text
        } else next = { r, c, value: result ?? null, formula: null, style_id: hereStyle };
      } else {
        if (!from && isEmptyCell(here)) continue;
        if (!from) next = emptyWrite(r, c);
        else {
          const got = table.idFor(from.style);
          if (got.error) return fail('A sheet can hold at most 500 different formats. Clear some formatting first.');
          const dRow = anchor.row + i - (clip.r1 + (i % clip.rows));
          const dCol = anchor.col + j - (clip.c1 + (j % clip.cols));
          next = {
            r,
            c,
            value: from.formula === null ? from.value : null,
            formula: from.formula === null ? null : translateFormula(from.formula, dRow, dCol),
            style_id: got.id,
          };
        }
      }
      if (isEmptyCell(here) && isEmptyCell(next)) continue;
      if (here && same(here, next)) continue;
      if (isEmptyCell(here)) filledAfter += 1;
      writes.set(key(r, c), next);
    }
  }
  if (filledAfter > MAX_FILLED)
    return fail(`A workbook can hold at most ${MAX_FILLED.toLocaleString('en-US')} filled cells. Nothing was pasted.`);
  const ops = [...styleOps(sheet, table.added()), ...setCellsOps(sheet, baseSeq, [...writes.values()].map(clean))];
  return { ok: true, ops, written: writes.size };
}

const same = (a, b) =>
  (a.value ?? null) === (b.value ?? null) && (a.formula ?? null) === (b.formula ?? null) && (a.style_id ?? null) === (b.style_id ?? null);
const clean = (w) => ({ r: w.r, c: w.c, value: w.value ?? null, formula: w.formula ?? null, style_id: w.style_id ?? null });

// Cut and paste: the clip moves to the anchor. Cells that were in the clip and are not covered by the new place are emptied (their
// formats go too). Every formula on the sheet follows the moved cells; the sheet's other cells are not touched otherwise.
function pasteMove(sheet, clip, anchor, baseSeq) {
  if (clip.sheetId !== sheet.id)
    return fail(
      'Cut and paste works inside one sheet. To move cells to another sheet, copy them, paste them there, then clear the originals.',
    );
  const tooFar = fits(sheet, anchor, clip.rows, clip.cols);
  if (tooFar) return fail(tooFar);
  const src = { r1: clip.r1, c1: clip.c1, r2: clip.r1 + clip.rows - 1, c2: clip.c1 + clip.cols - 1 };
  const dRow = anchor.row - clip.r1;
  const dCol = anchor.col - clip.c1;
  if (dRow === 0 && dCol === 0) return { ok: true, ops: [], written: 0 };
  const moved = (text) => moveRefs(text, src, dRow, dCol, { sheet: sheet.name, own: true });
  const writes = new Map();
  // 1. the old places are emptied (a later write to the same cell replaces this)
  for (let i = 0; i < clip.rows; i += 1) {
    for (let j = 0; j < clip.cols; j += 1) {
      const r = sheet.row_order[src.r1 + i];
      const c = sheet.col_order[src.c1 + j];
      if (!isEmptyCell(cellAt(sheet, r, c))) writes.set(key(r, c), emptyWrite(r, c));
    }
  }
  // 2. the cells land in the new places
  for (let i = 0; i < clip.rows; i += 1) {
    for (let j = 0; j < clip.cols; j += 1) {
      const r = sheet.row_order[anchor.row + i];
      const c = sheet.col_order[anchor.col + j];
      const from = cellAt(sheet, sheet.row_order[src.r1 + i], sheet.col_order[src.c1 + j]);
      if (isEmptyCell(from)) {
        if (writes.has(key(r, c)) || !isEmptyCell(cellAt(sheet, r, c))) writes.set(key(r, c), emptyWrite(r, c));
        continue;
      }
      writes.set(key(r, c), {
        r,
        c,
        value: from.formula === null || from.formula === undefined ? from.value : null,
        formula: typeof from.formula === 'string' ? moved(from.formula) : null,
        style_id: from.style_id ?? null,
      });
    }
  }
  // 3. formulas elsewhere that pointed at moved cells follow them
  for (const cell of sheet.cells.values()) {
    if (typeof cell.formula !== 'string' || writes.has(key(cell.r, cell.c))) continue;
    const text = moved(cell.formula);
    if (text !== cell.formula)
      writes.set(key(cell.r, cell.c), { r: cell.r, c: cell.c, value: null, formula: text, style_id: cell.style_id ?? null });
  }
  const list = [...writes.values()].filter((w) => {
    const here = cellAt(sheet, w.r, w.c);
    return !(isEmptyCell(here) && isEmptyCell(w)) && !(here && same(here, w));
  });
  if (list.length > MAX_PASTE_CELLS)
    return fail(`This move touches too many cells at once (the limit is ${MAX_PASTE_CELLS.toLocaleString('en-US')}).`);
  const elsewhere = otherSheetOps(linkedSheets(sheet), sheet, baseSeq, (text, on) => moveRefs(text, src, dRow, dCol, on));
  return { ok: true, ops: [...setCellsOps(sheet, baseSeq, list.map(clean)), ...elsewhere], written: list.length };
}

// Pastes text from outside. rows = parseTable(text). A cell is read as if it had been typed. A cell that starts with = but cannot be
// read as a formula is kept as text and counted in `notes`, never dropped. -> { ok, ops, written, notes } | { ok: false, error }
export function pasteTable(sheet, rows, anchor, { target = null, baseSeq }) {
  const height = rows.length;
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (height === 0 || width === 0) return fail('There is nothing to paste.');
  const size = tiles(height, width, width === 1 && height === 1 ? target : null);
  const tooFar = fits(sheet, anchor, size.rows, size.cols);
  if (tooFar) return fail(tooFar);
  if (size.rows * size.cols > MAX_PASTE_CELLS)
    return fail(`This is too big to paste at once (the limit is ${MAX_PASTE_CELLS.toLocaleString('en-US')} cells). Nothing was pasted.`);
  const writes = [];
  const notes = [];
  const table = styleIds(sheet);
  let filledAfter = sheet.cells.size;
  let unreadable = 0;
  for (let i = 0; i < size.rows; i += 1) {
    for (let j = 0; j < size.cols; j += 1) {
      const raw = rows[i % height][j % width] ?? '';
      const r = sheet.row_order[anchor.row + i];
      const c = sheet.col_order[anchor.col + j];
      const here = cellAt(sheet, r, c);
      let parsed = parseCellInput(raw);
      if (parsed.kind === 'invalid' && raw.length <= LIMITS.textLength && raw.trimStart().startsWith('=')) {
        parsed = { kind: 'value', value: raw }; // looks like a formula but is not one: keep what was there as text
        unreadable += 1;
      }
      if (parsed.kind === 'invalid') return fail(`${parsed.reason} Nothing was pasted.`);
      let style_id = here ? (here.style_id ?? null) : null; // pasting text keeps the cell's own format
      if (parsed.date) {
        const got = dateStyleId(table, sheet, here); // ... except that a date needs a date format
        if (got.error) return fail('A sheet can hold at most 500 different formats. Nothing was pasted.');
        style_id = got.id;
      }
      const next = {
        r,
        c,
        value: parsed.kind === 'value' ? parsed.value : null,
        formula: parsed.kind === 'formula' ? parsed.formula : null,
        style_id,
      };
      if (isEmptyCell(here) && isEmptyCell(next)) continue;
      if (here && same(here, next)) continue;
      if (isEmptyCell(here)) filledAfter += 1;
      writes.push(next);
    }
  }
  if (filledAfter > MAX_FILLED)
    return fail(`A workbook can hold at most ${MAX_FILLED.toLocaleString('en-US')} filled cells. Nothing was pasted.`);
  if (unreadable)
    notes.push(
      `${plural(unreadable, 'cell')} started with = but could not be read as a formula, so ${unreadable === 1 ? 'it was' : 'they were'} pasted as text.`,
    );
  const ops = [...styleOps(sheet, table.added()), ...setCellsOps(sheet, baseSeq, writes)];
  return { ok: true, ops, written: writes.length, notes };
}
