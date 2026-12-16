// Criteria for SUMIF, SUMIFS, COUNTIF, COUNTIFS and AVERAGEIF. Pure. The rules are in docs/modules/workspace.formulas.md,
// "Conditional sums and more maths". makeCriterion(value) -> { test(cellValue) } or an error value.
import { ERR, compare, isError } from './values.js';

export const MAX_CRITERION = 255;
const NUMERIC_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const OPERATOR = /^(>=|<=|<>|>|<|=)?([\s\S]*)$/;

// A number read from text, or null: plain numbers only, spaces around are ignored.
function numberOf(text) {
  const t = text.trim();
  if (!NUMERIC_TEXT.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// A text cell that reads as a number, for equality with a number (Excel does this too).
const cellNumber = (v) => (typeof v === 'number' ? v : typeof v === 'string' ? numberOf(v) : null);

// "a*b?c~*" -> pieces: { lit: 'x' } | { any: true } (?) | { star: true }. ~ makes the next character literal.
export function compilePattern(operand) {
  const out = [];
  const chars = [...operand.toLowerCase()];
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    if (c === '~' && (chars[i + 1] === '*' || chars[i + 1] === '?' || chars[i + 1] === '~')) {
      out.push({ lit: chars[i + 1] });
      i += 1;
    } else if (c === '*') {
      out.push({ star: true });
    } else if (c === '?') out.push({ any: true });
    else out.push({ lit: c });
  }
  return out;
}

// Does the whole text match the pattern? Linear backtracking over the last star only, so it cannot blow up.
export function wildcardMatch(pattern, text) {
  const t = [...text.toLowerCase()];
  let p = 0;
  let i = 0;
  let starAt = -1;
  let resume = 0;
  while (i < t.length) {
    const piece = pattern[p];
    if (piece && piece.star) {
      starAt = p;
      resume = i;
      p += 1;
    } else if (piece && (piece.any || piece.lit === t[i])) {
      p += 1;
      i += 1;
    } else if (starAt >= 0) {
      resume += 1;
      i = resume;
      p = starAt + 1;
    } else return false;
  }
  while (pattern[p] && pattern[p].star) p += 1;
  return p === pattern.length;
}

const isEmptyCell = (v) => v === null || v === undefined || v === '';

export function makeCriterion(raw) {
  if (isError(raw)) return raw;
  const value = raw === null || raw === undefined ? 0 : raw; // an empty criterion cell counts as 0
  if (typeof value === 'boolean') return { test: (v) => v === value };
  if (typeof value === 'number') return { test: (v) => cellNumber(v) === value };
  if (typeof value !== 'string') return ERR.VALUE;
  if ([...value].length > MAX_CRITERION) return ERR.VALUE;

  const [, op = '=', operand] = OPERATOR.exec(value);
  const asNumber = numberOf(operand);

  // equality, before "<>" turns it round
  let equal;
  if (operand === '') equal = (v) => isEmptyCell(v);
  else if (asNumber !== null) equal = (v) => cellNumber(v) === asNumber;
  else {
    const pattern = compilePattern(operand);
    equal = (v) => typeof v === 'string' && wildcardMatch(pattern, v);
  }

  if (op === '=') return { test: equal };
  if (op === '<>') return { test: (v) => !equal(v) };
  const wanted = op === '>' ? (c) => c > 0 : op === '>=' ? (c) => c >= 0 : op === '<' ? (c) => c < 0 : (c) => c <= 0;
  if (asNumber !== null) return { test: (v) => typeof v === 'number' && wanted(v < asNumber ? -1 : v > asNumber ? 1 : 0) };
  if (operand === '') return { test: () => false };
  return { test: (v) => typeof v === 'string' && wanted(compare(v, operand)) };
}
