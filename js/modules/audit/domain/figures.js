// How Audit writes money and quantities on screen. Pure. Printed and exported output uses its own formatters (domain/count.js, export.js) and is not touched here.
const NUM = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const NUM2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const readable = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
// Whole paisa, so a part of a paisa never shows as a minus.
const paisa = (v) => Math.round(Number(v) * 100);

/** "₨ 1,234,567.50", a loss as "(₨ 301.50)"; paisa shown only when there are some; "–" when unreadable. */
export function auditMoney(v) {
  if (!readable(v)) return '–';
  const p = paisa(v);
  const abs = Math.abs(p);
  const body = `₨ ${abs % 100 ? NUM2.format(abs / 100) : NUM.format(abs / 100)}`;
  return p < 0 ? `(${body})` : body;
}

export const auditMoneyClass = (v) => (readable(v) && paisa(v) < 0 ? 'neg' : '');

/** A quantity with thousands separators; "–" when there is none. */
export const qty = (n) => (readable(n) ? NUM.format(Number(n)) : '–');

/** A difference between counted and system: "+1,234", "(3)" for a shortfall, "0". */
export function diffQty(n) {
  if (!readable(n)) return '–';
  const v = Number(n);
  return v > 0 ? `+${NUM.format(v)}` : v < 0 ? `(${NUM.format(-v)})` : '0';
}

export const diffClass = (n) => (readable(n) ? (Number(n) < 0 ? 'neg' : Number(n) > 0 ? 'pos' : '') : '');
