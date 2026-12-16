// Asia/Karachi has no daylight saving and is fixed at UTC+5, so wall-clock times convert with plain arithmetic.
export const TZ = 'Asia/Karachi';
const OFFSET_HOURS = 5;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const isIsoDate = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// The Karachi calendar day (YYYY-MM-DD) of an instant.
export function karachiDate(instant = new Date()) {
  return new Date(new Date(instant).getTime() + OFFSET_HOURS * 3600e3).toISOString().slice(0, 10);
}
export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// The instant at which the given Karachi wall-clock time happens.
export function karachiInstant(iso, hour = 0, minute = 0) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour - OFFSET_HOURS, minute));
}
export const monthOf = (iso) => `${iso.slice(0, 7)}-01`;
// "Monday, 21 December 2026"
export function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${DAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]}, ${d} ${MONTHS[m - 1]} ${y}`;
}
export const shortDate = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${iso.slice(0, 4)}`;
export const monthLabel = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
// "21 Dec 2026, 6:05 PM" in Karachi time.
export function karachiStamp(instant) {
  const t = new Date(new Date(instant).getTime() + OFFSET_HOURS * 3600e3);
  const h = t.getUTCHours();
  const mm = String(t.getUTCMinutes()).padStart(2, '0');
  return `${shortDate(t.toISOString().slice(0, 10))}, ${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}
