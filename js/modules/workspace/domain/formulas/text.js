// The text functions: LEFT RIGHT MID LEN TRIM UPPER LOWER PROPER TEXT VALUE SUBSTITUTE FIND SEARCH CONCATENATE TEXTJOIN REPT. Pure.
// The rules are in docs/modules/workspace.formulas.md, "Text". Positions and lengths count characters (code points), not 16-bit units.
import { compilePattern } from './criteria.js';
import { formatText } from './textFormat.js';
import { ERR, MAX_TEXT, decimal, isError, toBool, toNumber, toText } from './values.js';

const chars = (s) => [...s];
const tooLong = (s) => s.length > MAX_TEXT && chars(s).length > MAX_TEXT;
const limited = (s) => (tooLong(s) ? ERR.VALUE : s);

// An argument as text, or an error value.
const textArg = (node, h) => toText(h.scalar(node));
// An argument as a whole number (cut toward zero), or an error value.
const wholeArg = (node, h) => {
  const n = toNumber(h.scalar(node));
  return isError(n) ? n : Math.trunc(n);
};

// A number read from text the way VALUE reads it, or null.
const PLAIN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const GROUPED = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/;
export function readNumberText(text) {
  let t = text.trim();
  let percent = false;
  if (t.endsWith('%')) {
    percent = true;
    t = t.slice(0, -1);
  }
  if (!PLAIN.test(t) && !GROUPED.test(t)) return null;
  const n = Number(t.replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  return percent ? decimal(n / 100) : n;
}

// Lower-case text as a list of characters, for searching without regard to capitals.
const lowered = (s) => chars(s).map((c) => c.toLowerCase());

// The position (0-based, in characters) of the first place `pieces` (a compiled wildcard pattern) matches the start of a stretch of `text`
// (a list of lower-case characters), looking from `from`; -1 for none. One pass over the text for all starting places at once.
function searchPieces(pieces, text, from) {
  const m = pieces.length;
  let cur = new Array(m + 1).fill(Infinity); // cur[p]: the earliest start of a match that has used the first p pieces
  let best = Infinity;
  for (let i = from; i <= text.length; i += 1) {
    if (i < cur[0]) cur[0] = i; // a match may start here
    for (let p = 0; p < m; p += 1) if (pieces[p].star && cur[p] < cur[p + 1]) cur[p + 1] = cur[p];
    if (cur[m] < best) best = cur[m];
    const next = new Array(m + 1).fill(Infinity);
    for (let p = 0; p < m; p += 1) {
      if (cur[p] === Infinity) continue;
      const piece = pieces[p];
      if (piece.star) next[p] = Math.min(next[p], cur[p]);
      else if (piece.any || piece.lit === text[i]) next[p + 1] = Math.min(next[p + 1], cur[p]);
    }
    cur = next;
  }
  return best === Infinity ? -1 : best;
}

// FIND (exact = true: capitals matter, no wildcards) and SEARCH (exact = false).
function locate(args, h, exact) {
  const find = textArg(args[0], h);
  if (isError(find)) return find;
  const within = textArg(args[1], h);
  if (isError(within)) return within;
  const start = args.length === 3 ? wholeArg(args[2], h) : 1;
  if (isError(start)) return start;
  const list = chars(within);
  if (start < 1 || start > list.length + (find === '' ? 1 : 0)) return ERR.VALUE;
  let at;
  if (exact) {
    const offset = list.slice(0, start - 1).join('').length;
    const idx = within.indexOf(find, offset);
    at = idx < 0 ? -1 : chars(within.slice(0, idx)).length;
  } else {
    const pieces = compilePattern(find);
    if (pieces.some((p) => p.star || p.any) && chars(find).length > 255) return ERR.VALUE;
    at = searchPieces(pieces, lowered(within), start - 1);
  }
  return at < 0 ? ERR.VALUE : at + 1;
}

function cut(args, h, fromEnd) {
  const text = textArg(args[0], h);
  if (isError(text)) return text;
  const n = args.length === 2 ? wholeArg(args[1], h) : 1;
  if (isError(n)) return n;
  if (n < 0) return ERR.VALUE;
  if (n === 0) return '';
  const list = chars(text);
  return (fromEnd ? list.slice(-n) : list.slice(0, n)).join('');
}

function recase(args, h, how) {
  const text = textArg(args[0], h);
  return isError(text) ? text : limited(how(text));
}

export const TEXT_FUNCTIONS = {
  LEFT: { min: 1, max: 2, call: (args, h) => cut(args, h, false) },
  RIGHT: { min: 1, max: 2, call: (args, h) => cut(args, h, true) },
  MID: {
    min: 3,
    max: 3,
    call(args, h) {
      const text = textArg(args[0], h);
      if (isError(text)) return text;
      const start = wholeArg(args[1], h);
      if (isError(start)) return start;
      const n = wholeArg(args[2], h);
      if (isError(n)) return n;
      if (start < 1 || n < 0) return ERR.VALUE;
      return chars(text)
        .slice(start - 1, start - 1 + n)
        .join('');
    },
  },
  LEN: {
    min: 1,
    max: 1,
    call(args, h) {
      const text = textArg(args[0], h);
      return isError(text) ? text : chars(text).length;
    },
  },
  REPT: {
    min: 2,
    max: 2,
    call(args, h) {
      const text = textArg(args[0], h);
      if (isError(text)) return text;
      const n = wholeArg(args[1], h);
      if (isError(n)) return n;
      if (n < 0) return ERR.VALUE;
      if (text === '' || n === 0) return '';
      if (text.length * n > 4 * MAX_TEXT) return ERR.VALUE;
      return limited(text.repeat(n));
    },
  },
  TRIM: { min: 1, max: 1, call: (args, h) => recase(args, h, (t) => t.replace(/ +/g, ' ').replace(/^ | $/g, '')) },
  UPPER: { min: 1, max: 1, call: (args, h) => recase(args, h, (t) => t.toUpperCase()) },
  LOWER: { min: 1, max: 1, call: (args, h) => recase(args, h, (t) => t.toLowerCase()) },
  PROPER: {
    min: 1,
    max: 1,
    call: (args, h) =>
      recase(args, h, (t) =>
        t.replace(/\p{L}+/gu, (word) => {
          const [first, ...rest] = chars(word);
          return first.toUpperCase() + rest.join('').toLowerCase();
        }),
      ),
  },
  SUBSTITUTE: {
    min: 3,
    max: 4,
    call(args, h) {
      const text = textArg(args[0], h);
      if (isError(text)) return text;
      const old = textArg(args[1], h);
      if (isError(old)) return old;
      const next = textArg(args[2], h);
      if (isError(next)) return next;
      let instance = 0;
      if (args.length === 4) {
        instance = wholeArg(args[3], h);
        if (isError(instance)) return instance;
        if (instance < 1) return ERR.VALUE;
      }
      if (old === '') return text;
      if (instance === 0) return limited(text.split(old).join(next));
      let at = -1;
      for (let k = 0; k < instance; k += 1) {
        at = text.indexOf(old, at + 1 === 0 ? 0 : at + old.length);
        if (at < 0) return text;
      }
      return limited(text.slice(0, at) + next + text.slice(at + old.length));
    },
  },
  FIND: { min: 2, max: 3, call: (args, h) => locate(args, h, true) },
  SEARCH: { min: 2, max: 3, call: (args, h) => locate(args, h, false) },
  CONCATENATE: {
    min: 1,
    max: Infinity,
    call(args, h) {
      let out = '';
      for (const a of args) {
        const t = textArg(a, h);
        if (isError(t)) return t;
        out += t;
      }
      return limited(out);
    },
  },
  TEXTJOIN: {
    min: 3,
    max: Infinity,
    call(args, h) {
      const delimiter = textArg(args[0], h);
      if (isError(delimiter)) return delimiter;
      const skip = toBool(h.scalar(args[1]));
      if (isError(skip)) return skip;
      const pieces = [];
      let length = 0;
      for (const node of args.slice(2)) {
        const items = [];
        if (node.t === 'range') {
          const table = h.array(node, { refOnly: true });
          if (isError(table)) return table;
          for (let i = 0; i < table.rows; i += 1) for (let j = 0; j < table.cols; j += 1) items.push(table.get(i, j));
        } else items.push(h.scalar(node));
        for (const v of items) {
          const t = toText(v);
          if (isError(t)) return t;
          if (skip && t === '') continue;
          pieces.push(t);
          length += t.length + delimiter.length;
          if (length > 4 * MAX_TEXT) return ERR.VALUE;
        }
      }
      return limited(pieces.join(delimiter));
    },
  },
  VALUE: {
    min: 1,
    max: 1,
    call(args, h) {
      const v = h.scalar(args[0]);
      if (isError(v)) return v;
      if (v === null) return 0;
      if (typeof v === 'number') return v;
      if (typeof v !== 'string') return ERR.VALUE;
      const n = readNumberText(v);
      return n === null ? ERR.VALUE : n;
    },
  },
  TEXT: {
    min: 2,
    max: 2,
    call(args, h) {
      const v = h.scalar(args[0]);
      if (isError(v)) return v;
      const code = textArg(args[1], h);
      if (isError(code)) return code;
      if (code === '') return '';
      if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
      let x = v === null ? 0 : v;
      if (typeof x === 'string') {
        x = readNumberText(x);
        if (x === null) return v; // text that is not a number comes back as it is
      }
      const out = formatText(x, code);
      return out === null ? ERR.VALUE : out;
    },
  },
};
