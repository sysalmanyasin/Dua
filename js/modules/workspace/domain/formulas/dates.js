// The date functions: TODAY NOW DATE YEAR MONTH DAY EDATE EOMONTH DATEDIF WEEKDAY. Pure: the clock arrives as h.now.
// The rules are in docs/modules/workspace.formulas.md, "Dates and times".
import { dateSerial, inDateRange, partsOf, serialOf } from './serial.js';
import { ERR, isError, toNumber, toText } from './values.js';

const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const DAY_FIRST = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/;

const ranged = (serial) => (inDateRange(serial) ? serial : ERR.VALUE);

// A date argument as a whole date number, or an error value.
function dateArg(node, h) {
  const v = h.scalar(node);
  if (isError(v)) return v;
  if (typeof v === 'string') {
    const t = v.trim();
    const iso = ISO.exec(t);
    if (iso) return dateSerial(Number(iso[1]), Number(iso[2]), Number(iso[3])) ?? ERR.VALUE;
    const dmy = DAY_FIRST.exec(t);
    if (dmy) return dateSerial(Number(dmy[4]), Number(dmy[3]), Number(dmy[1])) ?? ERR.VALUE;
  }
  // an empty cell reads as 0 and a boolean as 0 or 1: all outside the range, so #VALUE!
  const n = toNumber(v);
  return isError(n) ? n : ranged(Math.floor(n));
}

// A count (months, a weekday type, a part of DATE), cut toward zero, or an error value.
function countArg(node, h) {
  const n = toNumber(h.scalar(node));
  return isError(n) ? n : Math.trunc(n);
}

// The arguments read one by one; the first error wins.
function read(args, h, readers) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    const v = readers[i](args[i], h);
    if (isError(v)) return v;
    out.push(v);
  }
  return out;
}

// The same day `months` later or earlier; a day that month does not have becomes its last day. Not range checked.
function shift(serial, months) {
  const { y, m, d } = partsOf(serial);
  const lastDay = serialOf(y, m + months + 1, 0);
  return Math.min(serialOf(y, m + months, d), lastDay);
}

const clock = (h) => (inDateRange(Math.floor(h.now)) ? h.now : ERR.VALUE);

const part = (name) => ({
  min: 1,
  max: 1,
  call(args, h) {
    const day = dateArg(args[0], h);
    return isError(day) ? day : partsOf(day)[name];
  },
});

// WEEKDAY's types: [the weekday (0 = Sunday) that counts as first, the number it gets]
const WEEK_TYPES = new Map([[1, [0, 1]], [2, [1, 1]], [3, [1, 0]], ...[11, 12, 13, 14, 15, 16, 17].map((t) => [t, [t - 10, 1]])]);

const UNITS = {
  D: (start, end) => end - start,
  M: (start, end, months) => months,
  Y: (start, end, months) => Math.floor(months / 12),
  YM: (start, end, months) => months % 12,
  MD: (start, end, months) => end - shift(start, months),
  YD: (start, end, months) => end - shift(start, months - (months % 12)),
};

export const DATE_FUNCTIONS = {
  TODAY: {
    min: 0,
    max: 0,
    call(args, h) {
      const now = clock(h);
      return isError(now) ? now : Math.floor(now);
    },
  },
  NOW: { min: 0, max: 0, call: (args, h) => clock(h) },
  DATE: {
    min: 3,
    max: 3,
    call(args, h) {
      const got = read(args, h, [countArg, countArg, countArg]);
      if (isError(got)) return got;
      const [y, m, d] = got;
      // below 1900 is refused (Excel would add 1900); this also keeps Date.UTC away from its two-digit years
      return y < 1900 ? ERR.VALUE : ranged(serialOf(y, m, d));
    },
  },
  YEAR: part('y'),
  MONTH: part('m'),
  DAY: part('d'),
  WEEKDAY: {
    min: 1,
    max: 2,
    call(args, h) {
      const got = read(args, h, [dateArg, countArg]);
      if (isError(got)) return got;
      const [day, type = 1] = got;
      const rule = WEEK_TYPES.get(type);
      if (!rule) return ERR.VALUE;
      return ((partsOf(day).weekday - rule[0] + 7) % 7) + rule[1];
    },
  },
  EDATE: {
    min: 2,
    max: 2,
    call(args, h) {
      const got = read(args, h, [dateArg, countArg]);
      return isError(got) ? got : ranged(shift(got[0], got[1]));
    },
  },
  EOMONTH: {
    min: 2,
    max: 2,
    call(args, h) {
      const got = read(args, h, [dateArg, countArg]);
      if (isError(got)) return got;
      const { y, m } = partsOf(got[0]);
      return ranged(serialOf(y, m + got[1] + 1, 0));
    },
  },
  DATEDIF: {
    min: 3,
    max: 3,
    call(args, h) {
      const got = read(args, h, [dateArg, dateArg, (node) => toText(h.scalar(node))]);
      if (isError(got)) return got;
      const [start, end, unit] = got;
      const name = unit.toUpperCase();
      if (start > end || !Object.hasOwn(UNITS, name)) return ERR.VALUE;
      const a = partsOf(start);
      const b = partsOf(end);
      const months = (b.y - a.y) * 12 + (b.m - a.m) - (b.d < a.d ? 1 : 0);
      return UNITS[name](start, end, months);
    },
  },
};

export const CLOCK_FUNCTIONS = new Set(['TODAY', 'NOW']);
