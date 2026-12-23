// Format codes for TEXT(). Pure. The rules are in docs/modules/workspace.formulas.md, "Text". A deliberate subset of Excel's codes:
// one section, number codes (0 # , . %), date and time codes (yyyy mmmm dddd hh mm ss AM/PM), literals in quotes or from a short list.
// formatText(x, code) -> the text, or null when the code is not one we support (the caller makes that #VALUE!).
import { inDateRange, partsOf, LAST_DAY } from './serial.js';
import { roundHalfAway } from './values.js';

const NUMBER_LITERALS = new Set([' ', '-', '+', '(', ')', '/', ':', '$']);
const DATE_LITERALS = new Set([' ', '-', '/', '.', ',', ':']);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// The code as pieces: { lit } | { ph } ('0' or '#') | { comma } | { point } | { pct } | { part, n } (y, m, d, h or s and how many in a row) | { ampm }; null when it has anything else.
function pieces(code, dateMode) {
  const out = [];
  const chars = [...code];
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    if (c === '"') {
      const end = chars.indexOf('"', i + 1);
      if (end < 0) return null;
      out.push({ lit: chars.slice(i + 1, end).join('') });
      i = end;
    } else if (
      dateMode &&
      chars
        .slice(i, i + 5)
        .join('')
        .toLowerCase() === 'am/pm'
    ) {
      out.push({ ampm: true });
      i += 4;
    } else if (dateMode && /[ymdhs]/i.test(c)) {
      let n = 1;
      while (i + 1 < chars.length && chars[i + 1].toLowerCase() === c.toLowerCase()) {
        n += 1;
        i += 1;
      }
      out.push({ part: c.toLowerCase(), n });
    } else if (dateMode ? DATE_LITERALS.has(c) : NUMBER_LITERALS.has(c)) out.push({ lit: c });
    else if (dateMode) return null;
    else if (c === '0' || c === '#') out.push({ ph: c });
    else if (c === ',') out.push({ comma: true });
    else if (c === '.') out.push({ point: true });
    else if (c === '%') out.push({ pct: true });
    else return null;
  }
  return out;
}

// `m` and `mm` are minutes right after an hour or right before a second (literal text in between does not matter).
function markMinutes(list) {
  const parts = list.filter((p) => p.part);
  parts.forEach((p, i) => {
    if (p.part === 'm' && p.n <= 2 && (parts[i - 1]?.part === 'h' || parts[i + 1]?.part === 's')) p.part = 'min';
  });
}

function formatDate(x, list) {
  markMinutes(list);
  if (list.some((p) => (p.part === 'h' || p.part === 's') && p.n > 2)) return null;
  const dated = list.some((p) => p.part === 'y' || p.part === 'm' || p.part === 'd');
  const timed = list.some((p) => p.ampm || p.part === 'h' || p.part === 'min' || p.part === 's');
  // a time is rounded to the nearest second first (14:05 is stored a hair under itself), then cut
  const total = timed ? Math.round(x * 86400) : Math.floor(x) * 86400;
  const day = Math.floor(total / 86400);
  if (dated ? !inDateRange(day) : !(x >= 0 && x < LAST_DAY + 1)) return null;
  const seconds = total - day * 86400;
  const hour = Math.floor(seconds / 3600);
  const twelve = list.some((p) => p.ampm);
  const { y, m, d, weekday } = partsOf(day);
  const pad = (n) => String(n).padStart(2, '0');
  const number = (value, n) => (n === 1 ? String(value) : pad(value));
  return list
    .map((p) => {
      if (p.lit !== undefined) return p.lit;
      if (p.ampm) return hour < 12 ? 'AM' : 'PM';
      if (p.part === 'h') return number(twelve ? hour % 12 || 12 : hour, p.n);
      if (p.part === 'min') return number(Math.floor(seconds / 60) % 60, p.n);
      if (p.part === 's') return number(seconds % 60, p.n);
      if (p.part === 'y') return p.n <= 2 ? pad(y % 100) : String(y);
      if (p.part === 'm') return p.n <= 2 ? number(m, p.n) : p.n === 3 ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1];
      return p.n <= 2 ? number(d, p.n) : p.n === 3 ? DAYS[weekday].slice(0, 3) : DAYS[weekday];
    })
    .join('');
}

function formatNumber(x, list) {
  // the digits part must be one unbroken run: integer placeholders and commas, then a point, then decimal placeholders
  const digits = list.map((p, i) => (p.ph || p.comma || p.point ? i : -1)).filter((i) => i >= 0);
  if (digits.length === 0 || digits[digits.length - 1] - digits[0] + 1 !== digits.length) return null;
  const core = list.slice(digits[0], digits[digits.length - 1] + 1);
  const pointAt = core.findIndex((p) => p.point);
  if (core.filter((p) => p.point).length > 1) return null;
  const whole = pointAt < 0 ? core : core.slice(0, pointAt);
  const fraction = pointAt < 0 ? [] : core.slice(pointAt + 1);
  if (fraction.some((p) => p.comma)) return null;
  if (whole.some((p, i) => p.comma && !(whole[i - 1]?.ph && whole[i + 1]?.ph))) return null; // a comma only between two digit places
  if (whole.filter((p) => p.ph).length + fraction.length === 0) return null;
  if (list.filter((p) => p.pct).length > 1) return null;

  const percent = list.some((p) => p.pct);
  const value = percent ? x * 100 : x;
  if (!(Math.abs(value) < 1e21)) return null;
  const decimals = fraction.length;
  if (decimals > 15) return null;
  const required = fraction.map((p) => p.ph).lastIndexOf('0') + 1; // places up to the last 0 always show; the # after them only when needed
  const rounded = roundHalfAway(Math.abs(value), decimals);
  let [intText, fracText = ''] = rounded.toFixed(decimals).split('.');
  while (fracText.length > required && fracText.endsWith('0')) fracText = fracText.slice(0, -1);
  const minInt = whole.filter((p) => p.ph === '0').length;
  intText = Number(intText) === 0 && minInt === 0 ? '' : intText.padStart(minInt, '0');
  if (whole.some((p) => p.comma)) intText = intText.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const numeric = intText + (fracText === '' ? '' : `.${fracText}`);
  const negative = value < 0 && rounded !== 0;
  let out = '';
  let placed = false;
  for (const p of list) {
    if (p.ph || p.comma || p.point) {
      if (!placed) out += numeric;
      placed = true;
    } else out += p.pct ? '%' : p.lit;
  }
  return (negative ? '-' : '') + out;
}

export function formatText(x, code) {
  const dateMode = /[ymdhs]/i.test(code.replace(/"[^"]*"/g, ''));
  const list = pieces(code, dateMode);
  if (!list) return null;
  if (dateMode) return formatDate(x, list);
  return formatNumber(x, list);
}
