// CSV import and export for Sheets (feature 5, part 1). Pure: no DOM, no network. The rules are in docs/modules/workspace.design.md,
// "CSV import and export". Import always goes into a NEW sheet; nothing is cut off to make a file fit.
import { buildOp, LIMITS, liveSheets } from './spreadsheet.js';
import { addSheetOp, checkSheetName, MAX_NAME } from './sheetManage.js';
import { displayCell } from './grid.js';

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const CELLS_PER_OPERATION = 2000; // the screen's own size (the database allows 5,000)
export const DATE_PATTERN = 'dd/mm/yyyy';
export const DATE_CHOICES = Object.freeze(['dmy', 'mdy', 'text']);
const FIRST_DATE_YEAR = 1901;
const LAST_DATE_YEAR = 2199;
const SERIAL_OF_1970 = 25569; // days from 30 Dec 1899 to 1 Jan 1970
const CANDIDATES = [',', ';', '\t', '|'];

const fmt = (n) => n.toLocaleString('en-US');
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

// ───────── bytes to text ─────────
// -> { ok: true, text, encoding } | { ok: false, error }. encoding is 'utf-8', 'utf-16le', 'utf-16be' or 'windows-1252'.
export function decodeBytes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const has = (...v) => v.every((x, i) => b[i] === x);
  const read = (label, from = 0) => new TextDecoder(label, { fatal: true }).decode(b.subarray(from));
  try {
    if (has(0xef, 0xbb, 0xbf)) return { ok: true, text: read('utf-8', 3), encoding: 'utf-8' };
    if (has(0xff, 0xfe)) return { ok: true, text: read('utf-16le', 2), encoding: 'utf-16le' };
    if (has(0xfe, 0xff)) return { ok: true, text: read('utf-16be', 2), encoding: 'utf-16be' };
  } catch {
    return { ok: false, error: 'That file could not be read as text.' };
  }
  if (b.includes(0)) return { ok: false, error: 'That does not look like a CSV text file.' };
  try {
    return { ok: true, text: read('utf-8'), encoding: 'utf-8' };
  } catch {
    return { ok: true, text: new TextDecoder('windows-1252').decode(b), encoding: 'windows-1252' };
  }
}

// ───────── text to rows (RFC 4180) ─────────
// -> { rows: string[][] } | { error }. With lenient: true an unclosed quote is not an error (used only to guess the delimiter).
export function parseCsv(text, delimiter = ',', { lenient = false } = {}) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false; // inside a quoted field
  let line = 1;
  let quoteLine = 1;
  let atStart = true; // at the first character of a field
  const endField = () => {
    row.push(field);
    field = '';
    atStart = true;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else {
        if (ch === '\n') line += 1;
        field += ch;
      }
    } else if (ch === '"' && atStart) {
      quoted = true;
      quoteLine = line;
      atStart = false;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      line += 1;
      endRow();
    } else {
      field += ch;
      atStart = false;
    }
  }
  if (quoted && !lenient) return { error: `A quote that opens on line ${fmt(quoteLine)} is never closed.` };
  if (field !== '' || row.length > 0 || atStart === false) endRow();
  while (rows.length > 0 && rows[rows.length - 1].every((f) => f === '')) rows.pop();
  return { rows };
}

// The delimiter a file most likely uses. A first line `sep=;` (Excel writes it) wins.
export function detectDelimiter(text) {
  const m = /^sep=(.)\r?\n/i.exec(text);
  if (m && CANDIDATES.includes(m[1])) return m[1];
  const sample = text.slice(0, 20000);
  let best = ',';
  let bestScore = 0;
  for (const d of CANDIDATES) {
    const { rows } = parseCsv(sample, d, { lenient: true });
    const widths = rows.slice(0, 20).map((r) => r.length);
    const counts = new Map();
    for (const w of widths) if (w > 1) counts.set(w, (counts.get(w) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    const score = top ? top[1] * 1000 + top[0] : 0; // many rows of the same width first, then more columns
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

// A file's text as a table: { rows: string[][] (all the same length), cols } | { error }.
export function readTable(text, delimiter = detectDelimiter(text)) {
  const body = /^sep=.\r?\n/i.test(text) ? text.replace(/^sep=.\r?\n/i, '') : text;
  const out = parseCsv(body, delimiter);
  if (out.error) return { error: out.error };
  const cols = out.rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (out.rows.length === 0 || cols === 0) return { error: 'That file has nothing in it.' };
  if (out.rows.length > LIMITS.rows)
    return { error: `That file has ${fmt(out.rows.length)} rows. A sheet can hold at most ${fmt(LIMITS.rows)}, so nothing was imported.` };
  if (cols > LIMITS.cols)
    return { error: `That file has ${fmt(cols)} columns. A sheet can hold at most ${fmt(LIMITS.cols)}, so nothing was imported.` };
  for (let r = 0; r < out.rows.length; r += 1) {
    for (let c = 0; c < out.rows[r].length; c += 1) {
      if ([...out.rows[r][c]].length > LIMITS.textLength)
        return {
          error: `The cell in row ${fmt(r + 1)}, column ${c + 1} has more than ${fmt(LIMITS.textLength)} characters, so nothing was imported.`,
        };
    }
  }
  return { rows: out.rows.map((r) => (r.length === cols ? r : [...r, ...new Array(cols - r.length).fill('')])), cols, delimiter };
}

// ───────── what one field becomes ─────────
const PLAIN = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const GROUPED = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/;
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const SLASHED = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/;

// Days since 30 Dec 1899 for a real calendar date between 1901 and 2199, otherwise null.
export function dateSerial(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < FIRST_DATE_YEAR || y > LAST_DATE_YEAR) return null;
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t); // a day or month that does not exist rolls over into the next one, and so does not come back the same
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
  return t / 86400000 + SERIAL_OF_1970;
}

// One field -> { value, kind }. kind: 'empty' | 'text' | 'number' | 'date' | 'keptZero' | 'keptLong' (numbers-looking text kept as text).
export function readField(raw, { dates = 'dmy' } = {}) {
  if (raw === '') return { value: null, kind: 'empty' };
  if (raw.startsWith('=')) return { value: raw, kind: 'text' };
  const t = raw.trim();
  if (PLAIN.test(t) || GROUPED.test(t)) {
    const unsigned = t.replace(/^[+-]/, '').replace(/,/g, '');
    const integer = unsigned.split('.')[0];
    const grouped = t.includes(',');
    if (integer.length > 1 && integer.startsWith('0')) return { value: raw, kind: 'keptZero' };
    if (!grouped && integer.length >= 12) return { value: raw, kind: 'keptLong' };
    if (unsigned.replace('.', '').replace(/^0+/, '').length > 15) return { value: raw, kind: 'keptLong' };
    const n = Number(t.replace(/,/g, ''));
    return Number.isFinite(n) ? { value: n === 0 ? 0 : n, kind: 'number' } : { value: raw, kind: 'text' };
  }
  if (dates !== 'text') {
    let serial = null;
    const iso = ISO.exec(t);
    if (iso) serial = dateSerial(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    else {
      const s = SLASHED.exec(t);
      if (s)
        serial =
          dates === 'mdy' ? dateSerial(Number(s[4]), Number(s[1]), Number(s[3])) : dateSerial(Number(s[4]), Number(s[3]), Number(s[1]));
    }
    if (serial !== null) return { value: serial, kind: 'date' };
  }
  return { value: raw, kind: 'text' };
}

// ───────── import plan ─────────
export function suggestImportName(sheets, fileName) {
  const base = String(fileName ?? '')
    .replace(/\.[^.]*$/, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/^ +| +$/g, '');
  const stem = [...(base === '' ? 'Imported' : base)].slice(0, MAX_NAME).join('').replace(/ +$/, '') || 'Imported';
  const taken = new Set(sheets.map((s) => s.name.toLowerCase()));
  if (!taken.has(stem.toLowerCase())) return stem;
  for (let n = 2; n < 1000; n += 1) {
    const tail = ` ${n}`;
    const candidate = `${[...stem].slice(0, MAX_NAME - tail.length).join('')}${tail}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return 'Imported';
}

// A table of strings read field by field with the rules above: field[][] ({ value, kind }). An Excel file gives such a table directly.
export const readRows = (rows, options = {}) => rows.map((row) => row.map((raw) => readField(raw, options)));

// What reading a table would do, without making any operation: counts only.
// -> { rows, cols, cells, numbers, dates, text, keptZero, keptLong }
export function summarizeTyped(typed) {
  const out = { rows: typed.length, cols: typed[0]?.length ?? 0, cells: 0, numbers: 0, dates: 0, text: 0, keptZero: 0, keptLong: 0 };
  for (const row of typed) {
    for (const r of row) {
      if (r.kind === 'empty') continue;
      out.cells += 1;
      if (r.kind === 'number') out.numbers += 1;
      else if (r.kind === 'date') out.dates += 1;
      else if (r.kind === 'keptZero') out.keptZero += 1;
      else if (r.kind === 'keptLong') out.keptLong += 1;
      else out.text += 1;
    }
  }
  return out;
}
export const summarize = (rows, options = {}) => summarizeTyped(readRows(rows, options));

export const describeSummary = (s) => {
  const parts = [`${plural(s.rows, 'row')} × ${plural(s.cols, 'column')}`, `${plural(s.cells, 'filled cell')}`];
  if (s.dates > 0) parts.push(`${plural(s.dates, 'date')} read as dates`);
  const kept = s.keptZero + s.keptLong;
  if (kept > 0) parts.push(`${plural(kept, 'number')} kept as text (leading zero or 12+ digits)`);
  return parts.join('; ');
};

// The operations that make a new sheet from a table of strings (CSV). `workbook` is the one on screen. options: { name, dates, baseSeq }.
export const planImport = (workbook, rows, { name, dates = 'dmy', baseSeq }) =>
  planImportTyped(workbook, readRows(rows, { dates }), { name, baseSeq });

// The same from a table already read (typed fields): -> { ok: true, ops, sheetId, name, summary } | { ok: false, error }
export function planImportTyped(workbook, typed, { name, baseSeq }) {
  const sheets = liveSheets(workbook);
  if (sheets.length >= LIMITS.sheets) return { ok: false, error: `A workbook can have at most ${LIMITS.sheets} sheets. Delete one first.` };
  const checked = checkSheetName(name, sheets);
  if (!checked.ok) return { ok: false, error: checked.reason };
  const summary = summarizeTyped(typed);
  const now = sheets.reduce((n, s) => n + (s.filled ?? 0), 0);
  if (now + summary.cells > LIMITS.filledCells) {
    const room = Math.max(LIMITS.filledCells - now, 0);
    return {
      ok: false,
      error: `This would put ${fmt(now + summary.cells)} filled cells in the workbook. The most it can hold is ${fmt(LIMITS.filledCells)} (room for ${fmt(room)} more), so nothing was imported.`,
    };
  }
  const add = addSheetOp(checked.name);
  const sheetId = add.payload.sheet_id;
  const ops = [add];
  if (summary.dates > 0)
    ops.push(
      buildOp('set_styles', { sheet_id: sheetId, styles: [{ style_id: 1, style: { numfmt: { type: 'date', pattern: DATE_PATTERN } } }] }),
    );
  const rowIds = extend(LIMITS.firstRows, summary.rows, sheetId, 'insert_rows', ops);
  const colIds = extend(LIMITS.firstCols, summary.cols, sheetId, 'insert_cols', ops);
  let batch = [];
  const flush = () => {
    if (batch.length > 0) ops.push(buildOp('set_cells', { sheet_id: sheetId, base_seq: baseSeq, cells: batch }));
    batch = [];
  };
  for (let r = 0; r < typed.length; r += 1) {
    for (let c = 0; c < typed[r].length; c += 1) {
      const f = typed[r][c];
      if (f.kind === 'empty') continue;
      batch.push({ r: rowIds[r], c: colIds[c], value: f.value, ...(f.kind === 'date' ? { style_id: 1 } : {}) });
      if (batch.length === CELLS_PER_OPERATION) flush();
    }
  }
  flush();
  if (ops.length > LIMITS.operationsPerBatch) return { ok: false, error: 'That file is too big to import in one go.' };
  return { ok: true, ops, sheetId, name: checked.name, summary };
}

// The ids of the first `count` rows or columns of a new sheet. A new sheet has ids 1 to `first`; more are added behind the last one with
// ids from 1000 (no base_seq: the sheet was made in the same batch).
function extend(first, count, sheetId, type, ops) {
  const ids = Array.from({ length: Math.min(count, first) }, (_, i) => i + 1);
  let next = LIMITS.firstFreeId;
  let after = first;
  let left = count - first;
  while (left > 0) {
    const take = Math.min(left, LIMITS.idsPerOperation);
    const fresh = Array.from({ length: take }, (_, i) => next + i);
    ops.push(buildOp(type, { sheet_id: sheetId, after, ids: fresh }));
    ids.push(...fresh);
    after = fresh[fresh.length - 1];
    next += take;
    left -= take;
  }
  return ids;
}

// ───────── export ─────────
// A number written in full, never with an exponent.
export function plainNumber(n) {
  if (!Number.isFinite(n)) return '';
  const s = String(n);
  return /e/i.test(s) ? n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : s;
}

function textOf(sheet, calc, r, c) {
  const cell = sheet.cells.get(`${r}:${c}`);
  if (!cell) return '';
  const hasFormula = typeof cell.formula === 'string';
  const v = hasFormula ? (calc ? calc.get(r, c) : null) : cell.value;
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'object' && typeof v.error === 'string') return v.error;
  const style = cell.style_id !== null && cell.style_id !== undefined ? (sheet.styles.get(cell.style_id) ?? {}) : {};
  const formatted = style.numfmt && style.numfmt.type !== 'general';
  if (typeof v === 'number') return formatted ? displayCell(cell, style, hasFormula ? v : undefined).text : plainNumber(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

// The part of the sheet to write: the selected cells (`range` = { rowIds, colIds }) or everything from A1 to the last filled cell.
// Rows in `hidden` (a Set of row ids a filter hides) are left out. -> { ok: true, table, rows, cols, left } | { ok: false, error }
// `left` is how many rows the filter left out.
export function exportTable(sheet, calc, { range = null, hidden = null } = {}) {
  let rowIds;
  let colIds;
  if (range) {
    rowIds = range.rowIds;
    colIds = range.colIds;
  } else {
    let lastRow = -1;
    let lastCol = -1;
    const rowAt = new Map(sheet.row_order.map((id, i) => [id, i]));
    const colAt = new Map(sheet.col_order.map((id, i) => [id, i]));
    for (const cell of sheet.cells.values()) {
      if (cell.value === null && cell.formula === null) continue;
      if (!rowAt.has(cell.r) || !colAt.has(cell.c)) continue;
      lastRow = Math.max(lastRow, rowAt.get(cell.r));
      lastCol = Math.max(lastCol, colAt.get(cell.c));
    }
    if (lastRow < 0) return { ok: false, error: 'This sheet has nothing in it to export.' };
    rowIds = sheet.row_order.slice(0, lastRow + 1);
    colIds = sheet.col_order.slice(0, lastCol + 1);
  }
  const kept = hidden ? rowIds.filter((id) => !hidden.has(id)) : rowIds;
  if (kept.length === 0) return { ok: false, error: 'Every row there is hidden by the filter.' };
  const table = kept.map((r) => colIds.map((c) => textOf(sheet, calc, r, c)));
  return { ok: true, table, rows: kept.length, cols: colIds.length, left: rowIds.length - kept.length };
}

// "<workbook> - <sheet>.csv" (or .xlsx) with anything a file system dislikes taken out.
export function exportFileName(workbookTitle, sheetName, extension = 'csv') {
  const clean = (s) =>
    [...String(s ?? '')]
      .map((ch) => (ch.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(ch) ? ' ' : ch))
      .join('')
      .replace(/ +/g, ' ')
      .trim();
  const a = clean(workbookTitle);
  const b = clean(sheetName);
  const stem = [a, b].filter(Boolean).join(' - ') || 'Sheet';
  return `${[...stem].slice(0, 100).join('').trim()}.${extension}`;
}
