// MATCH, INDEX, VLOOKUP, HLOOKUP and XLOOKUP. Pure. The rules are in docs/modules/workspace.formulas.md, "Lookups".
// There is no conversion between kinds: the number 5 does not find the text "5". Text equals text with capitals ignored.
import { compilePattern, wildcardMatch } from './criteria.js';
import { ERR, compare, isError, toBool, toNumber } from './values.js';

const kindOf = (v) => (typeof v === 'number' ? 'n' : typeof v === 'string' ? 's' : typeof v === 'boolean' ? 'b' : null);

// One row or one column of a table as a list: { length, get(k) }, or null for a table with more than one row and column.
function vectorOf(table) {
  if (table.rows === 1) return { length: table.cols, get: (k) => table.get(0, k), orient: 'row' };
  if (table.cols === 1) return { length: table.rows, get: (k) => table.get(k, 0), orient: 'col' };
  return null;
}

// The value to look for: one value, an empty cell counts as 0, an error is the result.
function lookupValue(node, h) {
  const v = h.scalar(node);
  return v === null || v === undefined ? 0 : v; // (an error is returned as it is)
}

// Cells of the same kind as the value, compared; everything else (empty cells, errors, other kinds) is passed over.
const sameKind = (cell, value) => kindOf(cell) === kindOf(value); // (the value always has a kind; cells that are empty or errors have none)
const order = (cell, value) => compare(cell, value);

// The first (or, with `last`, the last) position holding the value; -1 for none. Text may use wildcards.
function findExact(vec, value, { wildcard, last = false }) {
  const pattern = wildcard && typeof value === 'string' ? compilePattern(value) : null;
  const test = pattern
    ? (cell) => typeof cell === 'string' && wildcardMatch(pattern, cell)
    : (cell) => sameKind(cell, value) && order(cell, value) === 0;
  if (last) {
    for (let k = vec.length - 1; k >= 0; k -= 1) if (test(vec.get(k))) return k;
  } else {
    for (let k = 0; k < vec.length; k += 1) if (test(vec.get(k))) return k;
  }
  return -1;
}

// MATCH 1 and 1 on a sorted list (dir 1): the LAST position whose value is not above `value`; MATCH -1 (dir -1): not below. Not checked for sorting.
function findApprox(vec, value, dir) {
  let found = -1;
  for (let k = 0; k < vec.length; k += 1) {
    const cell = vec.get(k);
    if (!sameKind(cell, value)) continue;
    const c = order(cell, value);
    if (dir === 1 ? c <= 0 : c >= 0) found = k;
  }
  return found;
}

// XLOOKUP's "exact, or the next smaller (below = true) or larger": an exact match wins; among the others the closest, and the first found in the
// search direction among equals.
function findNearest(vec, value, below, reverse) {
  let best = -1;
  const visit = (k) => {
    const cell = vec.get(k);
    if (!sameKind(cell, value)) return false;
    const c = order(cell, value);
    if (c === 0) {
      best = k;
      return true;
    }
    if (below ? c > 0 : c < 0) return false;
    if (best === -1 || (below ? order(cell, vec.get(best)) > 0 : order(cell, vec.get(best)) < 0)) best = k;
    return false;
  };
  if (reverse) {
    for (let k = vec.length - 1; k >= 0; k -= 1) if (visit(k)) break;
  } else {
    for (let k = 0; k < vec.length; k += 1) if (visit(k)) break;
  }
  return best;
}

// A number from an argument, cut to a whole number toward zero.
const whole = (node, h) => {
  const n = toNumber(h.scalar(node));
  return isError(n) ? n : Math.trunc(n);
};

function tableLookup(args, h, vertical) {
  const value = lookupValue(args[0], h);
  if (isError(value)) return value;
  const table = h.array(args[1], { refOnly: true });
  if (isError(table)) return table;
  const n = whole(args[2], h);
  if (isError(n)) return n;
  if (n < 1) return ERR.VALUE;
  if (n > (vertical ? table.cols : table.rows)) return ERR.REF;
  let exact = false;
  if (args.length === 4) {
    const approximate = toBool(h.scalar(args[3]));
    if (isError(approximate)) return approximate;
    exact = !approximate;
  }
  const vec = vertical ? { length: table.rows, get: (k) => table.get(k, 0) } : { length: table.cols, get: (k) => table.get(0, k) };
  const at = exact ? findExact(vec, value, { wildcard: true }) : findApprox(vec, value, 1);
  if (at < 0) return ERR.NA;
  return vertical ? table.get(at, n - 1) : table.get(n - 1, at);
}

export const LOOKUPS = {
  MATCH: {
    min: 2,
    max: 3,
    call(args, h) {
      const value = lookupValue(args[0], h);
      if (isError(value)) return value;
      const table = h.array(args[1], { refOnly: true });
      if (isError(table)) return table;
      let type = 1;
      if (args.length === 3) {
        const t = toNumber(h.scalar(args[2]));
        if (isError(t)) return t;
        type = t > 0 ? 1 : t < 0 ? -1 : 0;
      }
      const vec = vectorOf(table);
      if (!vec) return ERR.NA;
      const at = type === 0 ? findExact(vec, value, { wildcard: true }) : findApprox(vec, value, type);
      return at < 0 ? ERR.NA : at + 1;
    },
  },
  INDEX: {
    min: 2,
    max: 3,
    call(args, h) {
      const table = h.array(args[0], { refOnly: true });
      if (isError(table)) return table;
      const r = whole(args[1], h);
      if (isError(r)) return r;
      let row = r;
      let col = 1;
      if (args.length === 3) {
        col = whole(args[2], h);
        if (isError(col)) return col;
      } else if (table.rows === 1 && table.cols > 1) {
        row = 1; // a single row: the one number is the position along it
        col = r;
      } else if (table.cols > 1) return ERR.VALUE; // a table with several rows and columns needs both numbers
      if (row < 1 || col < 1) return ERR.VALUE;
      if (row > table.rows || col > table.cols) return ERR.REF;
      return table.get(row - 1, col - 1);
    },
  },
  VLOOKUP: { min: 3, max: 4, call: (args, h) => tableLookup(args, h, true) },
  HLOOKUP: { min: 3, max: 4, call: (args, h) => tableLookup(args, h, false) },
  XLOOKUP: {
    min: 3,
    max: 6,
    call(args, h) {
      const value = lookupValue(args[0], h);
      if (isError(value)) return value;
      const where = h.array(args[1], { refOnly: true });
      if (isError(where)) return where;
      const results = h.array(args[2], { refOnly: true });
      if (isError(results)) return results;
      const vec = vectorOf(where);
      if (!vec) return ERR.VALUE;
      const same =
        vec.orient === 'row' ? results.rows === 1 && results.cols === where.cols : results.cols === 1 && results.rows === where.rows;
      if (!same) return ERR.VALUE;
      let matchMode = 0;
      if (args.length >= 5) {
        const m = toNumber(h.scalar(args[4]));
        if (isError(m)) return m;
        if (![-1, 0, 1, 2].includes(m)) return ERR.VALUE;
        matchMode = m;
      }
      let reverse = false;
      if (args.length === 6) {
        const s = toNumber(h.scalar(args[5]));
        if (isError(s)) return s;
        if (![1, -1, 2, -2].includes(s)) return ERR.VALUE;
        reverse = s < 0;
      }
      const at =
        matchMode === 0 || matchMode === 2
          ? findExact(vec, value, { wildcard: matchMode === 2, last: reverse })
          : findNearest(vec, value, matchMode === -1, reverse);
      if (at < 0) return args.length >= 4 ? h.scalar(args[3]) : ERR.NA;
      return vec.orient === 'row' ? results.get(0, at) : results.get(at, 0);
    },
  },
};
