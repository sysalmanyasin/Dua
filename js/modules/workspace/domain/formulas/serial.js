// Date numbers, in one place (docs/modules/workspace.design.md, "CSV import and export"): a date is the number of days since
// 30 December 1899, a time of day is the fraction of a day. Dates run from 1901 to 2199. Pure; imports nothing.
export const FIRST_DAY = 367; // 1 January 1901
export const LAST_DAY = 109574; // 31 December 2199
const SERIAL_OF_1970 = 25569; // days from 30 December 1899 to 1 January 1970

export const inDateRange = (serial) => serial >= FIRST_DAY && serial <= LAST_DAY; // false for NaN

// Year, month (1 to 12) and day to a date number. A month or day past its end rolls over; the range is NOT checked.
export const serialOf = (y, m, d) => Date.UTC(y, m - 1, d) / 86400000 + SERIAL_OF_1970;

export function partsOf(serial) {
  const t = new Date((Math.floor(serial) - SERIAL_OF_1970) * 86400000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), weekday: t.getUTCDay() }; // weekday: 0 is Sunday
}

// Days since 30 Dec 1899 for a real calendar date between 1901 and 2199, otherwise null.
export function dateSerial(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  const serial = serialOf(y, m, d);
  if (!inDateRange(serial)) return null;
  const back = partsOf(serial); // a day or month that does not exist rolled over, and so does not come back the same
  return back.y === y && back.m === m && back.d === d ? serial : null;
}

// A date written as text: yyyy-mm-dd, or d/m/yyyy, d-m-yyyy, d.m.yyyy (day first, one separator, four-digit year), spaces around
// ignored. The date number, or null for anything else (no time of day, no impossible date). Used by the date functions and typing.
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const DAY_FIRST = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/;
export function readDateText(text) {
  const t = String(text).trim();
  const iso = ISO.exec(t);
  if (iso) return dateSerial(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const dmy = DAY_FIRST.exec(t);
  return dmy ? dateSerial(Number(dmy[4]), Number(dmy[3]), Number(dmy[1])) : null;
}

const KARACHI = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

// A moment (milliseconds since 1970) as a Pakistan date and time number, to the second.
export function pakistanSerial(ms) {
  const p = Object.fromEntries(KARACHI.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return serialOf(p.year, p.month, p.day) + (p.hour * 3600 + p.minute * 60 + p.second) / 86400;
}
