// Point mode: clicking or tapping a cell while a formula is being typed puts its reference into the formula, as Excel and
// Google Sheets do. Pure functions, no DOM. Positions in a cell are 0-based indexes ({ row, col }); text offsets count
// characters of the whole formula (the "=" is offset 0).
//
// The rule that decides whether the next click POINTS or MOVES (written down in docs/modules/workspace.formulas.md):
//  * the text starts with "=", the caret is not inside a quoted text, and
//  * the last character before the caret (ignoring spaces) is "=" or an operator + - * / ^ & < > or ( , :  , and
//  * the next character after the caret (ignoring spaces) is not part of a name, number or quoted text, and
//  * or: the caret sits right after a reference that was put there by pointing (then a click REPLACES it).
// Anything else (a formula that ends in a complete reference or ")") is not pointing: the click moves, as in any cell.
import { tokenize } from './formulas/lexer.js';
import { colLetters, parseRef, refText } from './formulas/a1.js';

const BEFORE = new Set(['=', '+', '-', '*', '/', '^', '&', '<', '>', '(', ',', ':']);
const NAMEISH = /[A-Za-z0-9_$."']/;

// Colours for the references of a formula (the same colour marks the text and the cells it points at).
export const REF_COLOURS = Object.freeze(['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2']);

// The text of a reference for the cells from `a` to `b` ({ row, col } indexes, any corner first): "B3" or "A1:B3".
export function pointRef(a, b = a) {
  const r1 = Math.min(a.row, b.row);
  const r2 = Math.max(a.row, b.row);
  const c1 = Math.min(a.col, b.col);
  const c2 = Math.max(a.col, b.col);
  const one = (r, c) => `${colLetters(c)}${r + 1}`;
  return r1 === r2 && c1 === c2 ? one(r1, c1) : `${one(r1, c1)}:${one(r2, c2)}`;
}

// Where a pointed reference would go: { start, end } (the text between them is replaced), or null when a click must NOT point.
// `from` and `to` are the caret (or the ends of the selected text). `last` is the reference put in by the previous click,
// { start, end, text }, or null.
export function pointSlot(text, from, to = from, last = null) {
  if (typeof text !== 'string' || !text.startsWith('=') || from < 1 || to < from || to > text.length) return null;
  const quotes = text.slice(0, from).split('"').length - 1;
  if (quotes % 2 === 1) return null; // inside a quoted text
  if (last && from === last.end && to === last.end && text.slice(last.start, last.end) === last.text) {
    return { start: last.start, end: last.end };
  }
  let p = from - 1;
  while (p >= 0 && /\s/.test(text[p])) p -= 1;
  if (p < 0 || !BEFORE.has(text[p])) return null;
  let n = to;
  while (n < text.length && /\s/.test(text[n])) n += 1;
  if (n < text.length && NAMEISH.test(text[n])) return null;
  return { start: from, end: to };
}

// The cell one step from `at` in a direction, kept inside the sheet.
export function pointStep(at, dRow, dCol, rowCount, colCount) {
  return {
    row: Math.min(Math.max(at.row + dRow, 0), Math.max(rowCount - 1, 0)),
    col: Math.min(Math.max(at.col + dCol, 0), Math.max(colCount - 1, 0)),
  };
}

// The references in a formula, in the order they appear: [{ start, end, r1, c1, r2, c2, colour }]. A reference that appears again
// has the same colour. Names followed by "(" are functions, not references. Never throws; text that does not parse still shows
// the references found before the problem.
export function formulaRefs(text) {
  if (typeof text !== 'string' || !text.startsWith('=')) return [];
  const { tokens } = tokenize(text.slice(1));
  const out = [];
  const colours = new Map();
  const isRef = (t) => t && t.type === 'word' && parseRef(t.text) !== null;
  for (let k = 0; k < tokens.length; k += 1) {
    const t = tokens[k];
    if (!isRef(t)) continue;
    const next = tokens[k + 1];
    if (next && next.type === 'op' && next.text === '(') continue; // a function such as LOG10(
    let last = t;
    if (next && next.type === 'op' && next.text === ':' && isRef(tokens[k + 2])) last = tokens[k + 2];
    const a = parseRef(t.text);
    const b = parseRef(last.text);
    const key = `${Math.min(a.row, b.row)}:${Math.min(a.col, b.col)}:${Math.max(a.row, b.row)}:${Math.max(a.col, b.col)}`;
    if (!colours.has(key)) colours.set(key, colours.size % REF_COLOURS.length);
    out.push({
      start: t.start,
      end: last.end,
      r1: Math.min(a.row, b.row),
      c1: Math.min(a.col, b.col),
      r2: Math.max(a.row, b.row),
      c2: Math.max(a.col, b.col),
      colour: colours.get(key),
    });
    if (last !== t) k += 2;
  }
  return out;
}

// F4: cycles the reference at the caret A1 -> $A$1 -> A$1 -> $A1 -> A1 (a range A1:B2 changes both ends together, from the state of
// its first cell). Returns { text, start, end } with the new text and where the changed reference now lies, or null when the caret
// is not on a reference.
export function cycleAbsolute(text, caret) {
  const hit = formulaRefs(text).find((r) => caret >= r.start && caret <= r.end);
  if (!hit) return null;
  const parts = text.slice(hit.start, hit.end).split(':');
  const refs = parts.map(parseRef);
  if (refs.some((r) => r === null)) return null;
  const order = [
    [false, false],
    [true, true],
    [false, true], // A$1: row fixed
    [true, false], // $A1: column fixed
  ];
  const now = order.findIndex(([c, r]) => c === refs[0].absCol && r === refs[0].absRow);
  const [absCol, absRow] = order[(now + 1) % order.length];
  const changed = refs.map((r) => refText({ ...r, absCol, absRow })).join(':');
  return { text: text.slice(0, hit.start) + changed + text.slice(hit.end), start: hit.start, end: hit.start + changed.length };
}
