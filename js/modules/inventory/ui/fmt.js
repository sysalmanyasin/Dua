// Number and time formatting shared by the Inventory screens. Screen only: Excel, CSV and the printed page pass raw numbers
// and keep their own formatters (export.js, print.js).
const NUM = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const NUM2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Stock is an unbounded numeric and can carry fractions (loose syrup, a half strip): keep up to three decimals.
const QTY = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });

const readable = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const whole = (n) => Math.round(Number(n) || 0) || 0; // the trailing || 0 turns -0 into 0

/** Whole rupees the way a register writes them: "₨ 1,234", a loss as "(₨ 1,234)" and never a minus sign. */
export function rs(n) {
  const r = whole(n);
  return r < 0 ? `(₨ ${NUM.format(-r)})` : `₨ ${NUM.format(r)}`;
}
/** 'neg' for a loss (the screen colours it red), otherwise empty. */
export const rsClass = (n) => (whole(n) < 0 ? 'neg' : '');
/** A unit price: the paisa show only when there are some ("₨ 12.50", "₨ 12"); a dash when unreadable. */
export function unitPrice(n) {
  if (!readable(n)) return '–';
  const paisa = Math.round(Number(n) * 100);
  const abs = Math.abs(paisa);
  const body = `₨ ${abs % 100 ? NUM2.format(abs / 100) : NUM.format(abs / 100)}`;
  return paisa < 0 ? `(${body})` : body;
}
/** A quantity with thousands separators and up to three decimals; float noise (2.6999999999999993) is dropped. */
export const qty = (n) => (readable(n) ? QTY.format(Math.round(Number(n) * 1000) / 1000 || 0) : '–');
// Days of cover are never negative: a product below zero has no cover (O-14, was shown as "-3 days of cover").
export const days = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : qty(Math.max(0, Math.round(n))));
const clockFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: true });
const dayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short' });
export const clock = (iso) => clockFmt.format(new Date(iso)).toLowerCase();
export const dayTime = (iso) => `${dayFmt.format(new Date(iso))}, ${clock(iso)}`;
