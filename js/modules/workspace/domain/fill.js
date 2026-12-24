// Fill (drag the handle, Ctrl+D, Ctrl+R, double-click the handle) and AutoSum (feature 3). Pure: no DOM, no network.
//
// FILL takes the selected cells as the pattern and carries it on, one line at a time (a column when filling down or up, a row when
// filling right or left):
//  * a formula is copied with its references moved by the distance (=A1+B1 filled down is =A2+B2; $ parts stay);
//  * numbers continue the trend (1, 2 gives 3, 4 ...; any straight-line trend works; ONE number is copied, as Excel does);
//  * "Item 1" continues as "Item 2" (a single one counts up by 1; leading zeros are kept: 007 gives 008);
//  * Mon, Tue ... and Jan, Feb ... (short or long, any capitals) continue round and round; one name steps by 1;
//  * dates (a whole number with a date format, or text written yyyy-mm-dd) continue by the same number of days (one steps by 1 day);
//  * anything else (text, true/false, blank cells, a mix) is repeated in turn;
//  * each new cell takes the format of the cell it repeats.
// Filling up or left continues the pattern backwards. Ctrl+D and Ctrl+R only COPY (no series), as in Excel.
// Like a paste, a fill is refused whole, with a plain sentence, if it would run past the sheet, is too big, or passes the cell limit.
//
// AUTOSUM writes =SUM(...) over the numbers just above the cell (or to its left); a block of cells gets totals beneath each column;
// one row of cells gets its total to the right.
import { translateFormula } from './formulas/rewrite.js';
import { refText } from './formulas/a1.js';
import { inDateRange } from './formulas/serial.js';
import { canonicalStyle, cellAt, MAX_FORMAT_CELLS, setCellsOps, styleIds, styleOps, styleOf } from './toolbarOps.js';

const MAX_FILLED = 50000;
const fail = (error) => ({ ok: false, error });
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

// ───────── series ─────────
const SHORT_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const LONG_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const SHORT_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LONG_MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const NAME_LISTS = [SHORT_DAYS, LONG_DAYS, SHORT_MONTHS, LONG_MONTHS];

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const tidy = (x) => Number.parseFloat(x.toPrecision(12)); // 0.1 + 0.2 shows as 0.3

// Straight-line trend through (0, v0), (1, v1) ... carried on for `count` more points. Exact for arithmetic runs.
function trend(values, count) {
  const n = values.length;
  const xm = (n - 1) / 2;
  const ym = values.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  values.forEach((y, x) => {
    num += (x - xm) * (y - ym);
    den += (x - xm) ** 2;
  });
  const slope = den === 0 ? 0 : num / den;
  const at = (x) => tidy(ym + slope * (x - xm));
  return Array.from({ length: count }, (_, k) => at(n + k));
}

const caseOf = (text) => (text === text.toUpperCase() && text.length > 1 ? 'upper' : text[0] === text[0].toUpperCase() ? 'title' : 'lower');
const withCase = (word, style) =>
  style === 'upper' ? word.toUpperCase() : style === 'title' ? word[0].toUpperCase() + word.slice(1) : word;

function nameSeries(values, count, back) {
  if (!values.every((v) => typeof v === 'string')) return null;
  const lower = values.map((v) => v.toLowerCase());
  const list = NAME_LISTS.find((l) => lower.every((v) => l.includes(v)));
  if (!list) return null;
  const at = lower.map((v) => list.indexOf(v));
  let step = back ? list.length - 1 : 1;
  if (at.length > 1) {
    step = (((at[1] - at[0]) % list.length) + list.length) % list.length;
    for (let i = 2; i < at.length; i += 1) if ((((at[i] - at[i - 1]) % list.length) + list.length) % list.length !== step) return null;
    if (step === 0) return null;
  }
  const style = caseOf(values[0]);
  return Array.from({ length: count }, (_, k) => withCase(list[(at[at.length - 1] + step * (k + 1)) % list.length], style));
}

function suffixSeries(values, count, back) {
  if (!values.every((v) => typeof v === 'string')) return null;
  const parts = values.map((v) => /^(.*?)(\d+)$/.exec(v));
  if (parts.some((p) => p === null) || new Set(parts.map((p) => p[1])).size !== 1) return null;
  const nums = parts.map((p) => Number(p[2]));
  const width = parts[0][2].length;
  const padded = parts[0][2].length > 1 && parts[0][2].startsWith('0');
  let step = back ? -1 : 1;
  if (nums.length > 1) {
    step = nums[1] - nums[0];
    for (let i = 2; i < nums.length; i += 1) if (nums[i] - nums[i - 1] !== step) return null;
  }
  const out = [];
  let cur = nums[nums.length - 1];
  for (let k = 0; k < count; k += 1) {
    cur += step;
    if (cur < 0 || !Number.isSafeInteger(cur)) return null;
    out.push(`${parts[0][1]}${padded ? String(cur).padStart(width, '0') : cur}`);
  }
  return out;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const toDays = (t) => {
  const m = ISO.exec(t);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
    ? d.getTime() / 86400000
    : null;
};
const fromDays = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

function dateSeries(values, count, back) {
  if (!values.every((v) => typeof v === 'string')) return null;
  const days = values.map(toDays);
  if (days.some((d) => d === null)) return null;
  let step = back ? -1 : 1;
  if (days.length > 1) {
    step = days[1] - days[0];
    for (let i = 2; i < days.length; i += 1) if (days[i] - days[i - 1] !== step) return null;
  }
  const out = [];
  for (let k = 1; k <= count; k += 1) {
    const day = days[days.length - 1] + step * k;
    if (day < -719162 || day > 2932896) return null; // years 0001 to 9999
    out.push(fromDays(day));
  }
  return out;
}

// The next `count` values after `values` (the pattern, in the order the fill goes on), or null when there is no series and the
// pattern should just be repeated.
// `back` is true when filling up or left: a single name, date or "Item 5" then steps backwards.
export function continueSeries(values, count, back = false) {
  if (values.length === 0 || count <= 0) return null;
  if (values.every(isNum)) return values.length === 1 ? null : trend(values, count);
  return dateSeries(values, count, back) ?? nameSeries(values, count, back) ?? suffixSeries(values, count, back);
}

// ───────── filling ─────────
const VERTICAL = { down: [1, true], up: [-1, true], right: [1, false], left: [-1, false] };

// src = { r1, c1, r2, c2 } (positions), dir = 'down' | 'up' | 'right' | 'left', count = how many rows (or columns) to add beyond
// the pattern. copyOnly = no series. -> { ok, ops, written, notes } | { ok: false, error }
export function fillPlan(sheet, src, dir, count, { baseSeq, copyOnly = false }) {
  if (!VERTICAL[dir] || !Number.isInteger(count) || count < 1) return fail('There is nothing to fill.');
  const [sign, vertical] = VERTICAL[dir];
  const lines = vertical ? src.c2 - src.c1 + 1 : src.r2 - src.r1 + 1; // columns when filling down
  const span = vertical ? src.r2 - src.r1 + 1 : src.c2 - src.c1 + 1; // length of the pattern
  const lastIdx = vertical ? sheet.row_order.length - 1 : sheet.col_order.length - 1;
  const edge = vertical ? (sign > 0 ? src.r2 : src.r1) : sign > 0 ? src.c2 : src.c1;
  const far = edge + sign * count;
  if (far > lastIdx || far < 0) {
    const missing = sign > 0 ? far - lastIdx : -far;
    return fail(
      `This fill needs ${plural(missing, vertical ? 'row' : 'column')} more than the sheet has in that direction. Nothing was filled.`,
    );
  }
  if (lines * count > MAX_FORMAT_CELLS)
    return fail(`This is too big to fill at once (the limit is ${MAX_FORMAT_CELLS.toLocaleString('en-US')} cells). Nothing was filled.`);
  const table = styleIds(sheet);
  const writes = [];
  let filled = sheet.cells.size;
  for (let line = 0; line < lines; line += 1) {
    // the pattern of this line in the order the fill goes on: nearest the new cells LAST
    const pos = (k) => (vertical ? { row: src.r1 + k, col: src.c1 + line } : { row: src.r1 + line, col: src.c1 + k });
    const order = sign > 0 ? Array.from({ length: span }, (_, k) => k) : Array.from({ length: span }, (_, k) => span - 1 - k);
    const cells = order.map((k) => {
      const p = pos(k);
      return { k, p, cell: cellAt(sheet, sheet.row_order[p.row], sheet.col_order[p.col]) };
    });
    const hasFormula = cells.some((c) => c.cell && typeof c.cell.formula === 'string');
    const first = cells[0].cell;
    const oneDate =
      span === 1 && Number.isInteger(first?.value) && inDateRange(first.value) && styleOf(sheet, first).numfmt?.type === 'date';
    const series =
      !copyOnly && !hasFormula
        ? oneDate
          ? Array.from({ length: count }, (_, k) => first.value + sign * (k + 1))
          : continueSeries(
              cells.map((c) => (c.cell ? (c.cell.value ?? null) : null)),
              count,
              sign < 0,
            )
        : null;
    for (let j = 0; j < count; j += 1) {
      const from = cells[j % span];
      const dest = vertical ? { row: edge + sign * (j + 1), col: src.c1 + line } : { row: src.r1 + line, col: edge + sign * (j + 1) };
      const r = sheet.row_order[dest.row];
      const c = sheet.col_order[dest.col];
      const here = cellAt(sheet, r, c);
      const got = table.idFor(canonicalStyle(styleOf(sheet, from.cell)));
      if (got.error) return fail('A sheet can hold at most 500 different formats. Nothing was filled.');
      let value = from.cell ? (from.cell.value ?? null) : null;
      let formula = null;
      if (from.cell && typeof from.cell.formula === 'string') {
        formula = translateFormula(from.cell.formula, dest.row - from.p.row, dest.col - from.p.col);
        value = null;
      } else if (series) value = series[j];
      const next = { r, c, value, formula, style_id: got.id };
      const emptyNext = value === null && formula === null && got.id === null;
      const emptyHere = !here || (here.value === null && here.formula === null && here.style_id === null);
      if (emptyNext && emptyHere) continue;
      if (here && (here.value ?? null) === value && (here.formula ?? null) === formula && (here.style_id ?? null) === got.id) continue;
      if (emptyHere) filled += 1;
      writes.push(next);
    }
  }
  if (filled > MAX_FILLED)
    return fail(`A workbook can hold at most ${MAX_FILLED.toLocaleString('en-US')} filled cells. Nothing was filled.`);
  return { ok: true, ops: [...styleOps(sheet, table.added()), ...setCellsOps(sheet, baseSeq, writes)], written: writes.length };
}

// Ctrl+D and Ctrl+R: copy the first row (or column) of the selection over the rest; one row (or column) selected copies the one
// before it into it. Returns { src, dir, count } for fillPlan (always copyOnly), or { error }.
export function copyFillSpec(range, dir) {
  const down = dir === 'down';
  const size = down ? range.r2 - range.r1 + 1 : range.c2 - range.c1 + 1;
  if (size > 1) {
    return down ? { src: { ...range, r2: range.r1 }, dir, count: size - 1 } : { src: { ...range, c2: range.c1 }, dir, count: size - 1 };
  }
  if (down ? range.r1 < 1 : range.c1 < 1) return { error: `There is nothing ${down ? 'above' : 'to the left'} to copy.` };
  return down
    ? { src: { ...range, r1: range.r1 - 1, r2: range.r1 - 1 }, dir, count: 1 }
    : { src: { ...range, c1: range.c1 - 1, c2: range.c1 - 1 }, dir, count: 1 };
}

// Double-click on the fill handle: how many more rows (or columns) to fill, found from the data beside the selection (the column to
// its left, else to its right; for right-fills the row above, else below), running on from the selection until the first empty cell.
export function autoFillCount(sheet, range, dir = 'down') {
  const filled = (row, col) => {
    const cell = cellAt(sheet, sheet.row_order[row], sheet.col_order[col]);
    return !!cell && ((cell.value !== null && cell.value !== undefined) || typeof cell.formula === 'string');
  };
  const run = (guide) => {
    let n = 0;
    if (dir === 'down') while (range.r2 + n + 1 < sheet.row_order.length && filled(range.r2 + n + 1, guide)) n += 1;
    else while (range.c2 + n + 1 < sheet.col_order.length && filled(guide, range.c2 + n + 1)) n += 1;
    return n;
  };
  if (dir === 'down') {
    const left = range.c1 > 0 ? run(range.c1 - 1) : 0;
    return left > 0 ? left : range.c2 + 1 < sheet.col_order.length ? run(range.c2 + 1) : 0;
  }
  const above = range.r1 > 0 ? run(range.r1 - 1) : 0;
  return above > 0 ? above : range.r2 + 1 < sheet.row_order.length ? run(range.r2 + 1) : 0;
}

// ───────── AutoSum ─────────
// calc = the sheet's calculation (a formula cell counts as a number when its result is one).
export function autoSumPlan(sheet, range, calc, { baseSeq }) {
  const numeric = (row, col) => {
    if (row < 0 || col < 0 || row >= sheet.row_order.length || col >= sheet.col_order.length) return false;
    const r = sheet.row_order[row];
    const c = sheet.col_order[col];
    const cell = cellAt(sheet, r, c);
    if (!cell) return false;
    if (typeof cell.formula === 'string') return calc ? isNum(calc.get(r, c)) : false;
    return isNum(cell.value);
  };
  const ref = (row, col) => refText({ row, col, absRow: false, absCol: false });
  const rangeText = (r1, c1, r2, c2) => (r1 === r2 && c1 === c2 ? ref(r1, c1) : `${ref(r1, c1)}:${ref(r2, c2)}`);
  const writes = [];
  const put = (row, col, formula) => {
    const here = cellAt(sheet, sheet.row_order[row], sheet.col_order[col]);
    writes.push({
      r: sheet.row_order[row],
      c: sheet.col_order[col],
      value: null,
      formula,
      style_id: here ? (here.style_id ?? null) : null,
    });
  };
  const rows = range.r2 - range.r1 + 1;
  const cols = range.c2 - range.c1 + 1;
  if (rows === 1 && cols === 1) {
    let top = range.r1;
    while (numeric(top - 1, range.c1)) top -= 1;
    if (top < range.r1) put(range.r1, range.c1, `=SUM(${rangeText(top, range.c1, range.r1 - 1, range.c1)})`);
    else {
      let left = range.c1;
      while (numeric(range.r1, left - 1)) left -= 1;
      if (left === range.c1) return fail('There are no numbers above or to the left of this cell to add up.');
      put(range.r1, range.c1, `=SUM(${rangeText(range.r1, left, range.r1, range.c1 - 1)})`);
    }
  } else if (rows === 1) {
    if (range.c2 + 1 >= sheet.col_order.length) return fail('There is no room to the right for the total.');
    put(range.r1, range.c2 + 1, `=SUM(${rangeText(range.r1, range.c1, range.r1, range.c2)})`);
  } else {
    if (range.r2 + 1 >= sheet.row_order.length) return fail('There is no room below for the totals.');
    for (let c = range.c1; c <= range.c2; c += 1) put(range.r2 + 1, c, `=SUM(${rangeText(range.r1, c, range.r2, c)})`);
  }
  return {
    ok: true,
    ops: setCellsOps(sheet, baseSeq, writes),
    written: writes.length,
    cells: writes.map((w) => ({ row: sheet.row_order.indexOf(w.r), col: sheet.col_order.indexOf(w.c) })),
  };
}
