// Format codes for TEXT(). Pure. The rules are in docs/modules/workspace.formulas.md, "Text". A deliberate subset of Excel's codes:
// one section, number codes (0 # , . %) and date codes (yyyy mmmm dddd ...), literals in quotes or from a short list.
// formatText(x, code) -> the text, or null when the code is not one we support (the caller makes that #VALUE!).
import { roundHalfAway } from './values.js';

const NUMBER_LITERALS = new Set([' ', '-', '+', '(', ')', '/', ':', '$']);
const DATE_LITERALS = new Set([' ', '-', '/', '.', ',', ':']);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FIRST_DAY = 367; // 1 January 1901
const LAST_DAY = 109574; // 31 December 2199
const SERIAL_OF_1970 = 25569;

// The code as pieces: { lit } | { ph } ('0' or '#') | { comma } | { point } | { pct } | { part, n } (y, m or d and how many in a row); null when it has anything else.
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
    } else if (dateMode && /[ymd]/i.test(c)) {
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

function formatDate(x, list) {
  const day = Math.floor(x);
  if (!(day >= FIRST_DAY && day <= LAST_DAY)) return null;
  const d = new Date((day - SERIAL_OF_1970) * 86400000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const dd = d.getUTCDate();
  const w = d.getUTCDay();
  const pad = (n) => String(n).padStart(2, '0');
  return list
    .map((p) => {
      if (p.lit !== undefined) return p.lit;
      if (p.part === 'y') return p.n <= 2 ? pad(y % 100) : String(y);
      if (p.part === 'm') return p.n === 1 ? String(m + 1) : p.n === 2 ? pad(m + 1) : p.n === 3 ? MONTHS[m].slice(0, 3) : MONTHS[m];
      return p.n === 1 ? String(dd) : p.n === 2 ? pad(dd) : p.n === 3 ? DAYS[w].slice(0, 3) : DAYS[w];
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
  const dateMode = /[ymd]/i.test(code.replace(/"[^"]*"/g, ''));
  const list = pieces(code, dateMode);
  if (!list) return null;
  if (dateMode) return formatDate(x, list);
  return formatNumber(x, list);
}
