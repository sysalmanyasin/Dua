// What a person types into a cell, and the operation that stores it. No DOM, no network.
//
// Rules (they protect data, not convenience):
//  * Only a plain number becomes a number: 42, -3.5, 0.25. "00123" (a batch code or phone number), "1e5", "1,200" and "٣" stay
//    text, because turning them into numbers would silently change what was typed.
//  * TRUE and FALSE (any case) become true/false.
//  * A whole date written as d/m/yyyy (day first) or yyyy-mm-dd becomes its date number and the cell gets a date format.
//  * A leading apostrophe forces text: '42 is the text 42. The apostrophe itself is not stored.
//  * Text that starts with = is a formula and is stored as its text (the result is calculated on screen, never stored). A
//    formula that cannot be read is refused with a plain message and its position, instead of being stored as an error.
//    Unknown function names are allowed: they show #NAME?, as in any spreadsheet.
//  * Empty (or only spaces) clears the cell's content. Its formatting stays.
import { buildOp, LIMITS } from './spreadsheet.js';
import { formatDate, generalNumber } from './grid.js';
import { styleIds, styleOf, styleOps } from './toolbarOps.js';
import { parseFormula } from './formulas/parser.js';
import { inDateRange, readDateText } from './formulas/serial.js';

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const MAX_DIGITS = 15; // beyond this a double cannot hold what was typed exactly

const digits = (t) => t.replace(/[^0-9]/g, '').length;

// The format a typed date gives a cell that has no date format yet.
const DATE_NUMFMT = Object.freeze({ type: 'date', pattern: 'dd/mm/yyyy' });

// -> { kind: 'clear' } | { kind: 'value', value, date? } | { kind: 'formula', formula } | { kind: 'invalid', reason, pos? }
export function parseCellInput(raw) {
  const typed = String(raw ?? '');
  if (typed.trim() === '') return { kind: 'clear' };
  let text = typed;
  let forcedText = false;
  if (text.startsWith("'")) {
    text = text.slice(1);
    forcedText = true;
    if (text === '') return { kind: 'clear' };
  } else if (text.trimStart().startsWith('=')) {
    const formula = text.trim();
    const parsed = parseFormula(formula);
    if (!parsed.ok) return { kind: 'invalid', reason: `This formula cannot be read: ${parsed.error.message}`, pos: parsed.error.pos };
    return { kind: 'formula', formula };
  }
  if (!forcedText) {
    const t = text.trim();
    if (/^(true|false)$/i.test(t)) return { kind: 'value', value: t.toLowerCase() === 'true' };
    if (NUMBER.test(t) && digits(t) <= MAX_DIGITS) {
      const n = Number(t);
      return { kind: 'value', value: n === 0 ? 0 : n }; // no negative zero
    }
    const day = readDateText(t);
    if (day !== null) return { kind: 'value', value: day, date: true };
  }
  if ([...text].length > LIMITS.textLength) return { kind: 'invalid', reason: 'A cell can hold at most 32,767 characters.' };
  return { kind: 'value', value: text };
}

// What the edit box shows for a stored cell, and whether it may be edited: { text, editable, reason }. The text is chosen so
// that parsing it gives back the very same cell (text that would otherwise be read as a number, true/false or a formula gets
// the apostrophe). A formula is edited as its text. A number too large or too precise to type as a plain number is shown
// but not editable, because saving it would change it. A whole date number in a date-formatted cell is edited as dd/mm/yyyy.
export function editState(cell, style = {}) {
  if (!cell) return { text: '', editable: true };
  if (cell.formula !== null && cell.formula !== undefined) {
    return { text: cell.formula, editable: true };
  }
  const v = cell.value;
  if (v === null || v === undefined) return { text: '', editable: true };
  if (typeof v === 'boolean') return { text: v ? 'TRUE' : 'FALSE', editable: true };
  if (typeof v === 'number') {
    if (style.numfmt?.type === 'date' && Number.isInteger(v) && inDateRange(v)) return { text: formatDate(v), editable: true };
    const text = generalNumber(v);
    const back = parseCellInput(text);
    return back.kind === 'value' && back.value === v
      ? { text, editable: true }
      : { text, editable: false, reason: 'This number is too large or too precise to edit here yet.' };
  }
  const back = parseCellInput(v);
  return { text: back.kind === 'value' && back.value === v ? v : `'${v}`, editable: true };
}

// The style id a cell needs to hold a typed or pasted date: its own when it already has a date format, otherwise its style with
// dd/mm/yyyy added (from `table`, the sheet's styleIds). -> { id } | { error: true }
export function dateStyleId(table, sheet, cell) {
  const style = styleOf(sheet, cell);
  return style.numfmt?.type === 'date' ? { id: cell.style_id } : table.idFor({ ...style, numfmt: DATE_NUMFMT });
}

// The operation for one edited cell: set_cells, or [set_styles, set_cells] when a typed date needs a format the sheet does not have
// yet. A cell write replaces the cell's whole state, so the cell keeps its existing style (leaving style_id out would strip its
// formatting). baseSeq is the seq the person's copy is current to: if someone else changed the cell after it, the database answers
// "conflict" instead of overwriting.
export function buildCellEdit(sheet, rowId, colId, parsed, baseSeq) {
  const existing = sheet.cells.get(`${rowId}:${colId}`) ?? null;
  const cell = { r: rowId, c: colId };
  if (existing && existing.style_id !== null && existing.style_id !== undefined) cell.style_id = existing.style_id;
  if (parsed.kind === 'value') cell.value = parsed.value;
  if (parsed.kind === 'formula') cell.formula = parsed.formula;
  let added = [];
  if (parsed.date) {
    const table = styleIds(sheet);
    const got = dateStyleId(table, sheet, existing);
    if (got.error) throw new Error('A sheet can hold at most 500 different formats. Clear some formatting first.');
    cell.style_id = got.id;
    added = table.added();
  }
  const write = buildOp('set_cells', { sheet_id: sheet.id, base_seq: baseSeq, cells: [cell] });
  return added.length === 0 ? write : [...styleOps(sheet, added), write];
}
