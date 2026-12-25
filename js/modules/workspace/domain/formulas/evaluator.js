// Evaluates a parsed formula against a sheet, through a small context object. Errors are values; nothing here throws.
//   ctx.rows, ctx.cols                    the size of the sheet (a reference outside it is #REF!)
//   ctx.value(row, col)                   the value of one cell (null when empty), already calculated
//   ctx.eachInRange(r1, c1, r2, c2, fn)   calls fn(value) for each NON-EMPTY cell of the rectangle in row order; fn returns
//                                         true to stop
//   ctx.now                               the Pakistan date and time number TODAY and NOW give (without it they are #VALUE!)
import { FUNCTIONS } from './functions.js';
import { parseFormula } from './parser.js';
import { ERR, MAX_TEXT, compare, errorFromText, finite, isError, toNumber, toText } from './values.js';

// Calculates formula text. Text that is not a valid formula is #NAME?.
export function calculate(text, ctx) {
  const parsed = parseFormula(text);
  return parsed.ok ? evaluate(parsed.ast, ctx) : ERR.NAME;
}

export function evaluate(ast, ctx) {
  // The sheet a reference points at: { index, rows, cols }, or null when there is no such sheet.
  const target = (node) => (node.sheet === undefined ? ctx : (ctx.resolve?.(node.sheet) ?? null));
  const inSheet = (s, row, col) => s !== null && row >= 0 && col >= 0 && row < s.rows && col < s.cols;

  const h = {
    now: ctx.now,
    scalar,
    each(node, fn) {
      if (node.t === 'range') {
        const [r1, r2] = node.a.row <= node.b.row ? [node.a.row, node.b.row] : [node.b.row, node.a.row];
        const [c1, c2] = node.a.col <= node.b.col ? [node.a.col, node.b.col] : [node.b.col, node.a.col];
        const s = target(node);
        if (s === null) return fn(ERR.NAME, false) === true;
        if (!inSheet(s, r1, c1) || !inSheet(s, r2, c2)) return fn(ERR.REF, false) === true;
        let stopped = false;
        ctx.eachInRange(
          r1,
          c1,
          r2,
          c2,
          (v) => {
            stopped = fn(v, false) === true;
            return stopped;
          },
          s.index,
        );
        return stopped;
      }
      if (node.t === 'ref') {
        const s = target(node);
        if (s === null) return fn(ERR.NAME, false) === true;
        if (!inSheet(s, node.row, node.col)) return fn(ERR.REF, false) === true;
        const v = ctx.value(node.row, node.col, s.index);
        return v === null || v === undefined ? false : fn(v, false) === true;
      }
      return fn(scalar(node), true) === true;
    },
  };

  // A cell or a range as a table: { rows, cols, get(i, j) } (i, j from 0, empty cells are null), or an error value.
  //   opts.refOnly  only a cell or a range is accepted (anything else is #VALUE!)
  //   opts.size     { rows, cols }: only the top-left cell of the reference counts, and the table is that big (SUMIF's sum range)
  // Any other expression is a 1 by 1 table holding its value.
  h.array = (node, opts = {}) => {
    let r1;
    let c1;
    let rows;
    let cols;
    if (node.t === 'range') {
      r1 = Math.min(node.a.row, node.b.row);
      c1 = Math.min(node.a.col, node.b.col);
      rows = Math.abs(node.a.row - node.b.row) + 1;
      cols = Math.abs(node.a.col - node.b.col) + 1;
    } else if (node.t === 'ref') {
      r1 = node.row;
      c1 = node.col;
      rows = 1;
      cols = 1;
    } else {
      if (opts.refOnly || opts.size) return ERR.VALUE;
      const v = scalar(node);
      return isError(v) ? v : { rows: 1, cols: 1, get: () => (v === undefined ? null : v) };
    }
    if (opts.size) {
      rows = opts.size.rows;
      cols = opts.size.cols;
    }
    const s = target(node);
    if (s === null) return ERR.NAME;
    if (!inSheet(s, r1, c1) || !inSheet(s, r1 + rows - 1, c1 + cols - 1)) return ERR.REF;
    return {
      rows,
      cols,
      get(i, j) {
        const v = ctx.value(r1 + i, c1 + j, s.index);
        return v === undefined ? null : v;
      },
    };
  };

  function arith(op, a, b) {
    const x = toNumber(a);
    if (isError(x)) return x;
    const y = toNumber(b);
    if (isError(y)) return y;
    switch (op) {
      case '+':
        return finite(x + y);
      case '-':
        return finite(x - y);
      case '*':
        return finite(x * y);
      case '/':
        return y === 0 ? ERR.DIV0 : finite(x / y);
      default: // '^'
        return x === 0 && y < 0 ? ERR.DIV0 : finite(x ** y);
    }
  }

  function scalar(node) {
    switch (node.t) {
      case 'num':
      case 'str':
      case 'bool':
        return node.v;
      case 'err':
        return errorFromText(node.v);
      case 'ref': {
        const s = target(node);
        if (s === null) return ERR.NAME;
        return inSheet(s, node.row, node.col) ? ctx.value(node.row, node.col, s.index) : ERR.REF;
      }
      case 'range':
        return ERR.VALUE; // a range where one value is needed (no implicit intersection)
      case 'name':
        return ERR.NAME;
      case 'un': {
        const v = scalar(node.x);
        if (node.op === '+') return v;
        const n = toNumber(v);
        return isError(n) ? n : finite(-n);
      }
      case 'bin': {
        const l = scalar(node.l);
        if (isError(l)) return l;
        const r = scalar(node.r);
        if (isError(r)) return r;
        if (node.op === '&') {
          const a = toText(l);
          const b = toText(r);
          return [...a, ...b].length > MAX_TEXT ? ERR.VALUE : a + b;
        }
        if (node.op === '+' || node.op === '-' || node.op === '*' || node.op === '/' || node.op === '^') return arith(node.op, l, r);
        const c = compare(l, r);
        if (isError(c)) return c;
        switch (node.op) {
          case '=':
            return c === 0;
          case '<>':
            return c !== 0;
          case '<':
            return c < 0;
          case '>':
            return c > 0;
          case '<=':
            return c <= 0;
          default:
            return c >= 0;
        }
      }
      case 'call': {
        const fn = Object.hasOwn(FUNCTIONS, node.name) ? FUNCTIONS[node.name] : null;
        if (!fn) return ERR.NAME;
        if (node.args.length < fn.min || node.args.length > fn.max) return ERR.VALUE;
        return fn.call(node.args, h);
      }
      default:
        return ERR.VALUE;
    }
  }

  let result = scalar(ast);
  if (result === null || result === undefined) result = 0; // a formula never ends as empty
  if (typeof result === 'number') return finite(result);
  if (typeof result === 'string' && [...result].length > MAX_TEXT) return ERR.VALUE;
  return result;
}
