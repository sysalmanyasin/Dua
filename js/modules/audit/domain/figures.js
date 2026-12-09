// How Audit writes money and quantities on screen. Pure. Printed and exported output uses its own formatters (domain/count.js, export.js) and is not touched here.
const NUM = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
// Counts may carry up to three decimals (parseQty); a quantity keeps them and drops float noise such as 2.6999999999999993.
const QTY = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });
const thousandths = (n) => Math.round(Number(n) * 1000) / 1000;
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

/** A quantity with thousands separators and up to three decimals; "–" when there is none. */
export const qty = (n) => (readable(n) ? QTY.format(thousandths(n) || 0) : '–');

/** A difference between counted and system: "+1,234", "(3)" for a shortfall, "(2.5)", "0". */
export function diffQty(n) {
  if (!readable(n)) return '–';
  const v = thousandths(n);
  return v > 0 ? `+${QTY.format(v)}` : v < 0 ? `(${QTY.format(-v)})` : '0';
}

export const diffClass = (n) => {
  if (!readable(n)) return '';
  const v = thousandths(n);
  return v < 0 ? 'neg' : v > 0 ? 'pos' : '';
};
