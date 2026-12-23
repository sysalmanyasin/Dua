// The functions. Each has { min, max, call(argNodes, h) } where h comes from the evaluator:
//   h.scalar(node)            the value of one expression (a range here is #VALUE!)
//   h.array(node, opts)       a cell or range as a table { rows, cols, get(i, j) }, or an error value (see the evaluator)
//   h.each(node, fn)          walks an argument: a range or a cell gives its non-empty cells one by one with direct = false;
//                             any other expression gives its one value with direct = true. fn returns true to stop.
//   h.now                     the Pakistan date and time number this calculation uses (TODAY, NOW)
// Errors are returned as values. Argument counts are checked by the evaluator before call() runs.
import { makeCriterion } from './criteria.js';
import { DATE_FUNCTIONS } from './dates.js';
import { LOOKUPS } from './lookup.js';
import { TEXT_FUNCTIONS } from './text.js';
import { ERR, MAX_TEXT, compare, decimal, finite, isError, roundDirected, roundHalfAway, toBool, toNumber, toText } from './values.js';

const many = (min = 1) => ({ min, max: Infinity });

// Runs `visit(value, direct)` over every argument in order; the first error found in `visit` (returned as a value) wins.
function walk(args, h, visit) {
  let found = null;
  for (const a of args) {
    const stopped = h.each(a, (v, direct) => {
      const r = visit(v, direct);
      if (r !== undefined && r !== null && isError(r)) {
        found = r;
        return true;
      }
      return false;
    });
    if (stopped) break;
  }
  return found;
}

// A typed value is converted strictly; a cell value only counts when it already is a number. Errors are returned.
function numbersOf(args, h, onNumber) {
  return walk(args, h, (v, direct) => {
    if (isError(v)) return v;
    if (direct) {
      const n = toNumber(v);
      if (isError(n)) return n;
      onNumber(n);
    } else if (typeof v === 'number') {
      onNumber(v);
    }
    return null;
  });
}

const rowMajor = (table, fn) => {
  for (let i = 0; i < table.rows; i += 1) for (let j = 0; j < table.cols; j += 1) if (fn(table.get(i, j), i, j) === true) return;
};

// The shared part of SUMIF, AVERAGEIF: add up (and count) the numbers of the cells that line up with matching cells.
// -> { sum, count } or an error value.
function conditional(args, h) {
  const range = h.array(args[0], { refOnly: true });
  if (isError(range)) return range;
  const crit = makeCriterion(h.scalar(args[1]));
  if (isError(crit)) return crit;
  let values = range;
  if (args.length === 3) {
    values = h.array(args[2], { refOnly: true, size: { rows: range.rows, cols: range.cols } });
    if (isError(values)) return values;
  }
  let sum = 0;
  let count = 0;
  let found = null;
  rowMajor(range, (cell, i, j) => {
    if (!crit.test(cell)) return false;
    const v = values.get(i, j);
    if (isError(v)) {
      found = v;
      return true;
    }
    if (typeof v === 'number') {
      sum += v;
      count += 1;
    }
    return false;
  });
  return found ?? { sum, count };
}

// The shared part of SUMIFS and COUNTIFS: pairs of (range, criterion) from args[first]; every range the size of `like`.
// -> a function (i, j) => boolean (every criterion matches), or an error value.
function allCriteria(args, first, h, like) {
  const tests = [];
  for (let k = first; k < args.length; k += 2) {
    const range = h.array(args[k], { refOnly: true });
    if (isError(range)) return range;
    const crit = makeCriterion(h.scalar(args[k + 1]));
    if (isError(crit)) return crit;
    if (like === null) like = range;
    else if (range.rows !== like.rows || range.cols !== like.cols) return ERR.VALUE;
    tests.push((i, j) => crit.test(range.get(i, j)));
  }
  return { like, matches: (i, j) => tests.every((t) => t(i, j)) };
}

const numberArg = (node, h) => toNumber(h.scalar(node));

// CEILING and FLOOR share their checks; `pick` is Math.ceil or Math.floor. Both follow Excel's signs (see the formulas document).
function toMultiple(args, h, pick, zeroIsError) {
  const x = numberArg(args[0], h);
  if (isError(x)) return x;
  const s = args.length === 2 ? numberArg(args[1], h) : 1;
  if (isError(s)) return s;
  if (s === 0) return zeroIsError ? ERR.DIV0 : 0;
  if (x > 0 && s < 0) return ERR.VALUE;
  return finite(decimal(pick(decimal(x / s)) * s));
}

// Equal as a lookup sees it: the same kind and the same value, capitals ignored in text, an empty value counts as 0.
function sameValue(a, b) {
  const x = a === null || a === undefined ? 0 : a;
  const y = b === null || b === undefined ? 0 : b;
  return compare(x, y) === 0; // (values of different kinds never compare as equal)
}

export const FUNCTIONS = {
  ...LOOKUPS,
  ...TEXT_FUNCTIONS,
  ...DATE_FUNCTIONS,
  SUM: {
    ...many(),
    call(args, h) {
      let sum = 0;
      return numbersOf(args, h, (n) => (sum += n)) ?? finite(sum);
    },
  },
  AVERAGE: {
    ...many(),
    call(args, h) {
      let sum = 0;
      let count = 0;
      const err = numbersOf(args, h, (n) => {
        sum += n;
        count += 1;
      });
      if (err) return err;
      return count === 0 ? ERR.DIV0 : finite(sum / count);
    },
  },
  MIN: {
    ...many(),
    call(args, h) {
      let best = null;
      const err = numbersOf(args, h, (n) => (best = best === null || n < best ? n : best));
      return err ?? (best === null ? 0 : best);
    },
  },
  MAX: {
    ...many(),
    call(args, h) {
      let best = null;
      const err = numbersOf(args, h, (n) => (best = best === null || n > best ? n : best));
      return err ?? (best === null ? 0 : best);
    },
  },
  // COUNT and COUNTA never return an error from their arguments.
  COUNT: {
    ...many(),
    call(args, h) {
      let count = 0;
      walk(args, h, (v, direct) => {
        if (isError(v) || v === null) return null;
        if (direct ? !isError(toNumber(v)) : typeof v === 'number') count += 1;
        return null;
      });
      return count;
    },
  },
  COUNTA: {
    ...many(),
    call(args, h) {
      let count = 0;
      walk(args, h, (v) => {
        if (v !== null) count += 1;
        return null;
      });
      return count;
    },
  },
  IF: {
    min: 2,
    max: 3,
    call(args, h) {
      const test = h.scalar(args[0]);
      if (isError(test)) return test;
      const t = toBool(test);
      if (isError(t)) return t;
      if (t) return h.scalar(args[1]);
      return args.length === 3 ? h.scalar(args[2]) : false;
    },
  },
  AND: { ...many(), call: (args, h) => logical(args, h, AND_OF, true) },
  OR: { ...many(), call: (args, h) => logical(args, h, OR_OF, false) },
  XOR: { ...many(), call: (args, h) => logical(args, h, XOR_OF, false) },
  ROUND: {
    min: 1,
    max: 2,
    call(args, h) {
      const x = toNumber(h.scalar(args[0]));
      if (isError(x)) return x;
      const d = args.length === 2 ? toNumber(h.scalar(args[1])) : 0;
      if (isError(d)) return d;
      return finite(roundHalfAway(x, d));
    },
  },
  ABS: {
    min: 1,
    max: 1,
    call(args, h) {
      const x = toNumber(h.scalar(args[0]));
      return isError(x) ? x : finite(Math.abs(x));
    },
  },
  CONCAT: {
    ...many(),
    call(args, h) {
      const parts = [];
      let length = 0;
      const err = walk(args, h, (v) => {
        const t = toText(v);
        if (isError(t)) return t;
        parts.push(t);
        length += t.length;
        return length > 4 * MAX_TEXT ? ERR.VALUE : null; // stop early on absurd sizes
      });
      if (err) return err;
      const out = parts.join('');
      return [...out].length > MAX_TEXT ? ERR.VALUE : out;
    },
  },
  IFERROR: {
    min: 2,
    max: 2,
    call(args, h) {
      const v = h.scalar(args[0]);
      return isError(v) ? h.scalar(args[1]) : v;
    },
  },
  IFS: {
    min: 2,
    max: Infinity,
    call(args, h) {
      if (args.length % 2 === 1) return ERR.VALUE;
      for (let k = 0; k < args.length; k += 2) {
        const t = toBool(h.scalar(args[k])); // (an error comes back from toBool as it is)
        if (isError(t)) return t;
        if (t) return h.scalar(args[k + 1]);
      }
      return ERR.NA;
    },
  },
  SWITCH: {
    min: 3,
    max: Infinity,
    call(args, h) {
      const expression = h.scalar(args[0]);
      if (isError(expression)) return expression;
      let k = 1;
      for (; k + 1 < args.length; k += 2) {
        const option = h.scalar(args[k]);
        if (isError(option)) return option;
        if (sameValue(expression, option)) return h.scalar(args[k + 1]);
      }
      return k < args.length ? h.scalar(args[k]) : ERR.NA; // one argument left over is the default
    },
  },
  NOT: {
    min: 1,
    max: 1,
    call(args, h) {
      const b = toBool(h.scalar(args[0]));
      return isError(b) ? b : !b;
    },
  },
  ISBLANK: { min: 1, max: 1, call: (args, h) => h.scalar(args[0]) === null },
  ISNUMBER: { min: 1, max: 1, call: (args, h) => typeof h.scalar(args[0]) === 'number' },
  ISTEXT: { min: 1, max: 1, call: (args, h) => typeof h.scalar(args[0]) === 'string' },
  ISERROR: { min: 1, max: 1, call: (args, h) => isError(h.scalar(args[0])) },
  SUMIF: {
    min: 2,
    max: 3,
    call(args, h) {
      const r = conditional(args, h);
      return isError(r) ? r : finite(r.sum);
    },
  },
  AVERAGEIF: {
    min: 2,
    max: 3,
    call(args, h) {
      const r = conditional(args, h);
      if (isError(r)) return r;
      return r.count === 0 ? ERR.DIV0 : finite(r.sum / r.count);
    },
  },
  SUMIFS: {
    min: 3,
    max: Infinity,
    call(args, h) {
      if (args.length % 2 === 0) return ERR.VALUE;
      const sums = h.array(args[0], { refOnly: true });
      if (isError(sums)) return sums;
      const all = allCriteria(args, 1, h, sums);
      if (isError(all)) return all;
      let total = 0;
      let found = null;
      rowMajor(sums, (v, i, j) => {
        if (!all.matches(i, j)) return false;
        if (isError(v)) {
          found = v;
          return true;
        }
        if (typeof v === 'number') total += v;
        return false;
      });
      return found ?? finite(total);
    },
  },
  COUNTIF: {
    min: 2,
    max: 2,
    call(args, h) {
      const range = h.array(args[0], { refOnly: true });
      if (isError(range)) return range;
      const crit = makeCriterion(h.scalar(args[1]));
      if (isError(crit)) return crit;
      let count = 0;
      rowMajor(range, (v) => {
        if (crit.test(v)) count += 1;
      });
      return count;
    },
  },
  COUNTIFS: {
    min: 2,
    max: Infinity,
    call(args, h) {
      if (args.length % 2 === 1) return ERR.VALUE;
      const all = allCriteria(args, 0, h, null);
      if (isError(all)) return all;
      let count = 0;
      rowMajor(all.like, (v, i, j) => {
        if (all.matches(i, j)) count += 1;
      });
      return count;
    },
  },
  COUNTBLANK: {
    min: 1,
    max: 1,
    call(args, h) {
      const range = h.array(args[0], { refOnly: true });
      if (isError(range)) return range;
      let count = 0;
      rowMajor(range, (v) => {
        if (v === null || v === '') count += 1;
      });
      return count;
    },
  },
  SUMPRODUCT: {
    ...many(),
    call(args, h) {
      const tables = [];
      for (const a of args) {
        const t = h.array(a);
        if (isError(t)) return t;
        tables.push(t);
      }
      const { rows, cols } = tables[0];
      if (tables.some((t) => t.rows !== rows || t.cols !== cols)) return ERR.VALUE;
      let total = 0;
      let found = null;
      rowMajor(tables[0], (v0, i, j) => {
        let product = 1;
        for (const t of tables) {
          const v = t === tables[0] ? v0 : t.get(i, j);
          if (isError(v)) {
            found = v;
            return true;
          }
          product *= typeof v === 'number' ? v : 0;
        }
        total += product;
        return false;
      });
      return found ?? finite(total);
    },
  },
  PRODUCT: {
    ...many(),
    call(args, h) {
      let product = 1;
      let count = 0;
      const err = numbersOf(args, h, (n) => {
        product *= n;
        count += 1;
      });
      return err ?? (count === 0 ? 0 : finite(product));
    },
  },
  MEDIAN: {
    ...many(),
    call(args, h) {
      const numbers = [];
      const err = numbersOf(args, h, (n) => numbers.push(n));
      if (err) return err;
      if (numbers.length === 0) return ERR.VALUE;
      numbers.sort((a, b) => a - b);
      const mid = numbers.length >> 1;
      return finite(numbers.length % 2 === 1 ? numbers[mid] : (numbers[mid - 1] + numbers[mid]) / 2);
    },
  },
  LARGE: { min: 2, max: 2, call: (args, h) => nth(args, h, true) },
  SMALL: { min: 2, max: 2, call: (args, h) => nth(args, h, false) },
  MOD: {
    min: 2,
    max: 2,
    call(args, h) {
      const n = numberArg(args[0], h);
      if (isError(n)) return n;
      const d = numberArg(args[1], h);
      if (isError(d)) return d;
      if (d === 0) return ERR.DIV0;
      let r = decimal(n - d * Math.floor(decimal(n / d)));
      if (Math.abs(r) < Math.abs(d) * 1e-14) r = 0; // floating-point dust: 0.3 is a multiple of 0.1 here
      return finite(r);
    },
  },
  INT: {
    min: 1,
    max: 1,
    call(args, h) {
      const x = numberArg(args[0], h);
      return isError(x) ? x : finite(Math.floor(decimal(x)));
    },
  },
  ROUNDUP: { min: 1, max: 2, call: (args, h) => directed(args, h, true) },
  ROUNDDOWN: { min: 1, max: 2, call: (args, h) => directed(args, h, false) },
  CEILING: { min: 1, max: 2, call: (args, h) => toMultiple(args, h, Math.ceil, false) },
  FLOOR: { min: 1, max: 2, call: (args, h) => toMultiple(args, h, Math.floor, true) },
  POWER: {
    min: 2,
    max: 2,
    call(args, h) {
      const x = numberArg(args[0], h);
      if (isError(x)) return x;
      const y = numberArg(args[1], h);
      if (isError(y)) return y;
      return x === 0 && y < 0 ? ERR.DIV0 : finite(x ** y);
    },
  },
  SQRT: {
    min: 1,
    max: 1,
    call(args, h) {
      const x = numberArg(args[0], h);
      if (isError(x)) return x;
      return x < 0 ? ERR.VALUE : finite(Math.sqrt(x));
    },
  },
};

function directed(args, h, away) {
  const x = numberArg(args[0], h);
  if (isError(x)) return x;
  const d = args.length === 2 ? numberArg(args[1], h) : 0;
  if (isError(d)) return d;
  return finite(roundDirected(x, d, away));
}

// LARGE (largest = true) and SMALL: the k-th number of a cell or range. k is rounded up; an error cell is the result.
function nth(args, h, largest) {
  const table = h.array(args[0], { refOnly: true });
  if (isError(table)) return table;
  const k = numberArg(args[1], h);
  if (isError(k)) return k;
  const numbers = [];
  let found = null;
  rowMajor(table, (v) => {
    if (isError(v)) {
      found = v;
      return true;
    }
    if (typeof v === 'number') numbers.push(v);
    return false;
  });
  if (found) return found;
  const at = Math.ceil(k);
  if (at < 1 || at > numbers.length) return ERR.VALUE;
  numbers.sort((a, b) => (largest ? b - a : a - b));
  return numbers[at - 1];
}

// AND and OR evaluate every argument (a later error still wins). Typed values are converted strictly; in cells and ranges
// only booleans and numbers count, text and empty cells are ignored. At least one logical value is needed.
function logical(args, h, combine, initial) {
  let seen = false;
  let result = initial;
  const err = walk(args, h, (v, direct) => {
    if (isError(v)) return v;
    let b;
    if (direct) {
      b = toBool(v);
      if (isError(b)) return b;
    } else if (typeof v === 'boolean') b = v;
    else if (typeof v === 'number') b = v !== 0;
    else return null;
    seen = true;
    result = combine(result, b);
    return null;
  });
  if (err) return err;
  return seen ? result : ERR.VALUE;
}
const AND_OF = (acc, b) => acc && b;
const OR_OF = (acc, b) => acc || b;
const XOR_OF = (acc, b) => acc !== b; // true when an odd number of the values are true
