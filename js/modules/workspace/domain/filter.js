// Filter (feature 4, part 2). Pure: no DOM, no network. The rules are in docs/modules/workspace.design.md, "Filter".
//
// A filter hides the rows of a block of data that do not match, on THIS person's screen only. It changes no cell and is not shared.
// It is kept in the browser's session storage per workbook and sheet. Rows and columns are named by their stable ids, never by position.
//
//   filter = { v: 1, top, bottom, header, conditions: { [columnId]: condition } }
//   condition = { kind: 'values', allow: [text], blanks: bool }
//             | { kind: 'text', op: 'contains' | 'begins' | 'ends' | 'equals', text }
//             | { kind: 'number', op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'ne' | 'between', a, b? }
//             | { kind: 'empty' } | { kind: 'notEmpty' }
//
// A row is shown when it passes EVERY condition. The header row (when there is one) is never hidden.
import { displayCell } from './grid.js';

export const FILTER_VERSION = 1;
export const MAX_LIST_VALUES = 500;
const MAX_ALLOWED = 10000;
const TEXT_OPS = ['contains', 'begins', 'ends', 'equals'];
const NUMBER_OPS = ['gt', 'gte', 'lt', 'lte', 'eq', 'ne', 'between'];
export const HIDDEN_BY_FILTER = 'Some rows are hidden by the filter. Clear the filter, or work on the rows you can see, and try again.';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const posInt = (v) => Number.isInteger(v) && v >= 1;
const isErr = (v) => v !== null && typeof v === 'object' && typeof v.error === 'string';

// What one cell counts as for filtering: { kind: 'empty' | 'number' | 'text' | 'bool' | 'error', num, text }.
// `text` is what the grid shows (so a number with a currency format is found by "Rs 1,200"), `num` is the number itself.
export function cellFacts(sheet, calc, rowId, colId) {
  const cell = sheet.cells.get(`${rowId}:${colId}`);
  if (!cell) return { kind: 'empty', num: null, text: '' };
  const hasFormula = typeof cell.formula === 'string';
  if (!hasFormula && (cell.value === null || cell.value === undefined)) return { kind: 'empty', num: null, text: '' };
  const computed = hasFormula ? (calc ? calc.get(rowId, colId) : null) : undefined;
  const raw = hasFormula ? computed : cell.value;
  if (raw === null || raw === undefined || raw === '') return { kind: 'empty', num: null, text: '' };
  const style = cell.style_id !== null && cell.style_id !== undefined ? (sheet.styles.get(cell.style_id) ?? {}) : {};
  const shown = displayCell(cell, style, hasFormula ? computed : undefined).text;
  if (isErr(raw)) return { kind: 'error', num: null, text: shown };
  if (typeof raw === 'number')
    return { kind: Number.isFinite(raw) ? 'number' : 'error', num: Number.isFinite(raw) ? raw : null, text: shown };
  if (typeof raw === 'boolean') return { kind: 'bool', num: null, text: shown };
  return { kind: 'text', num: null, text: shown === '' ? String(raw) : shown };
}

// A condition that is valid, in its canonical form, or null.
export function normalizeCondition(raw) {
  if (!isObj(raw)) return null;
  switch (raw.kind) {
    case 'empty':
    case 'notEmpty':
      return { kind: raw.kind };
    case 'values': {
      if (!Array.isArray(raw.allow) || raw.allow.length > MAX_ALLOWED || raw.allow.some((t) => typeof t !== 'string')) return null;
      return { kind: 'values', allow: [...new Set(raw.allow)], blanks: raw.blanks === true };
    }
    case 'text': {
      if (!TEXT_OPS.includes(raw.op) || typeof raw.text !== 'string' || raw.text === '') return null;
      return { kind: 'text', op: raw.op, text: raw.text };
    }
    case 'number': {
      if (!NUMBER_OPS.includes(raw.op) || typeof raw.a !== 'number' || !Number.isFinite(raw.a)) return null;
      if (raw.op === 'between') {
        if (typeof raw.b !== 'number' || !Number.isFinite(raw.b)) return null;
        return { kind: 'number', op: 'between', a: Math.min(raw.a, raw.b), b: Math.max(raw.a, raw.b) };
      }
      return { kind: 'number', op: raw.op, a: raw.a };
    }
    default:
      return null;
  }
}

// A whole filter that is valid, in its canonical form, or null. Anything that does not fit is dropped (never repaired by guessing).
export function normalizeFilter(raw) {
  if (!isObj(raw) || raw.v !== FILTER_VERSION) return null;
  if (!posInt(raw.top) || !posInt(raw.bottom) || typeof raw.header !== 'boolean' || !isObj(raw.conditions)) return null;
  const conditions = {};
  for (const [key, value] of Object.entries(raw.conditions)) {
    if (!/^[1-9][0-9]{0,9}$/.test(key)) return null;
    const c = normalizeCondition(value);
    if (!c) return null;
    conditions[key] = c;
  }
  return { v: FILTER_VERSION, top: raw.top, bottom: raw.bottom, header: raw.header, conditions };
}

// Does a cell pass a condition?
export function matches(condition, facts) {
  const empty = facts.kind === 'empty';
  switch (condition.kind) {
    case 'empty':
      return empty;
    case 'notEmpty':
      return !empty;
    case 'values':
      return empty ? condition.blanks === true : condition.allow.some((t) => t.toLowerCase() === facts.text.toLowerCase());
    case 'text': {
      if (empty) return false;
      const hay = facts.text.toLowerCase();
      const needle = condition.text.toLowerCase();
      if (condition.op === 'contains') return hay.includes(needle);
      if (condition.op === 'begins') return hay.startsWith(needle);
      if (condition.op === 'ends') return hay.endsWith(needle);
      return hay === needle;
    }
    default: {
      // number
      if (facts.kind !== 'number') return condition.op === 'ne'; // "does not equal" also keeps text and empty cells, as in Excel
      const n = facts.num;
      if (condition.op === 'gt') return n > condition.a;
      if (condition.op === 'gte') return n >= condition.a;
      if (condition.op === 'lt') return n < condition.a;
      if (condition.op === 'lte') return n <= condition.a;
      if (condition.op === 'eq') return n === condition.a;
      if (condition.op === 'ne') return n !== condition.a;
      return n >= condition.a && n <= condition.b;
    }
  }
}

// The filter's block, as positions. null when the top or bottom row is gone (or they have crossed).
function blockOf(sheet, filter) {
  const top = sheet.row_order.indexOf(filter.top);
  const bottom = sheet.row_order.indexOf(filter.bottom);
  if (top < 0 || bottom < 0 || top > bottom) return null;
  return { top, bottom, first: filter.header ? top + 1 : top };
}

// Works out which rows are hidden. Returns
//   { active: false, reason }                                  the filter no longer fits the sheet (rows or a column were deleted): drop it
//   { active: true, hidden: Set<rowId>, shown, total }         total = rows of data in the block (the header is not counted)
export function evaluateFilter(sheet, filter, calc = null) {
  const block = filter ? blockOf(sheet, filter) : null;
  if (!block) return { active: false, reason: 'rows' };
  const colIds = Object.keys(filter.conditions).map(Number);
  if (colIds.some((c) => !sheet.col_order.includes(c))) return { active: false, reason: 'column' };
  const hidden = new Set();
  let total = 0;
  for (let pos = block.first; pos <= block.bottom; pos += 1) {
    const rowId = sheet.row_order[pos];
    total += 1;
    for (const colId of colIds) {
      if (!matches(filter.conditions[String(colId)], cellFacts(sheet, calc, rowId, colId))) {
        hidden.add(rowId);
        break;
      }
    }
  }
  return { active: true, hidden, shown: total - hidden.size, total };
}

// A new filter for a block { r1, r2 } (positions) with no conditions yet.
export function newFilter(sheet, block, header) {
  return { v: FILTER_VERSION, top: sheet.row_order[block.r1], bottom: sheet.row_order[block.r2], header: header === true, conditions: {} };
}

// The filter with one column's condition set (condition = null removes it). Does not change the one passed in.
export function withCondition(filter, colId, condition) {
  const conditions = { ...filter.conditions };
  const c = condition === null ? null : normalizeCondition(condition);
  if (condition !== null && !c) return filter;
  if (c) conditions[String(colId)] = c;
  else delete conditions[String(colId)];
  return { ...filter, conditions };
}

export const hasConditions = (filter) => !!filter && Object.keys(filter.conditions).length > 0;

// The texts of one column of the block, for the value list: [{ text, count }] in a natural order (numbers by value, then text without
// regard to capitals), the number of empty cells, and whether the list was cut at MAX_LIST_VALUES. Capitals do not make a new entry.
// Rows hidden by OTHER columns' conditions are left out (as in Excel); `ignoreColumn` is the column being edited.
export function distinctValues(sheet, filter, colId, calc = null) {
  const block = blockOf(sheet, filter);
  if (!block) return { values: [], blanks: 0, truncated: false };
  const others = Object.entries(filter.conditions).filter(([k]) => Number(k) !== colId);
  const seen = new Map();
  let blanks = 0;
  for (let pos = block.first; pos <= block.bottom; pos += 1) {
    const rowId = sheet.row_order[pos];
    if (others.some(([k, cond]) => !matches(cond, cellFacts(sheet, calc, rowId, Number(k))))) continue;
    const f = cellFacts(sheet, calc, rowId, colId);
    if (f.kind === 'empty') {
      blanks += 1;
      continue;
    }
    const key = f.text.toLowerCase();
    const hit = seen.get(key);
    if (hit) hit.count += 1;
    else seen.set(key, { text: f.text, count: 1, num: f.kind === 'number' ? f.num : null });
  }
  const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: false });
  const all = [...seen.values()].sort((a, b) => {
    if (a.num !== null && b.num !== null) return a.num - b.num;
    if (a.num !== null) return -1;
    if (b.num !== null) return 1;
    return collator.compare(a.text, b.text);
  });
  return {
    values: all.slice(0, MAX_LIST_VALUES).map(({ text, count }) => ({ text, count })),
    blanks,
    truncated: all.length > MAX_LIST_VALUES,
  };
}

// The same, but only the part of the list the person is searching for.
export const searchValues = (list, query) => {
  const q = String(query ?? '')
    .trim()
    .toLowerCase();
  return q === '' ? list : list.filter((v) => v.text.toLowerCase().includes(q));
};

// ───────── what the dialog offers ─────────
// [choice, words]. A choice is 'values', 'empty', 'notEmpty', 'text:<op>' or 'number:<op>'.
export const FILTER_CHOICES = Object.freeze([
  ['values', 'Pick from the list'],
  ['text:contains', 'Text contains'],
  ['text:begins', 'Text begins with'],
  ['text:ends', 'Text ends with'],
  ['text:equals', 'Text equals'],
  ['number:gt', 'Number is greater than'],
  ['number:gte', 'Number is at least'],
  ['number:lt', 'Number is less than'],
  ['number:lte', 'Number is at most'],
  ['number:eq', 'Number equals'],
  ['number:ne', 'Number does not equal'],
  ['number:between', 'Number is between'],
  ['empty', 'Is empty'],
  ['notEmpty', 'Is not empty'],
]);

// The choice that describes a stored condition.
export const choiceOf = (c) => (!c ? 'values' : c.kind === 'text' || c.kind === 'number' ? `${c.kind}:${c.op}` : c.kind);

// A number as a person types it ("1,200", " 85.5 ", "-3"); null when it is not one.
export function parseTypedNumber(text) {
  const t = String(text ?? '')
    .trim()
    .replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// What the dialog collected -> { ok: true, condition } | { ok: true, condition: null } (nothing to filter by) | { ok: false, error }.
// input = { text, a, b, allow, blanks, everything } (a and b are what was typed; `everything` = every listed value and the blanks are ticked
// and the list was not cut, so there is nothing to filter by).
export function conditionFromInput(choice, input = {}) {
  if (choice === 'values') {
    if (input.everything === true) return { ok: true, condition: null };
    const condition = normalizeCondition({ kind: 'values', allow: input.allow ?? [], blanks: input.blanks === true });
    return condition ? { ok: true, condition } : { ok: false, error: 'Pick the values to show.' };
  }
  if (choice === 'empty' || choice === 'notEmpty') return { ok: true, condition: { kind: choice } };
  const [kind, op] = String(choice).split(':');
  if (kind === 'text' && TEXT_OPS.includes(op)) {
    const t = String(input.text ?? '');
    return t === '' ? { ok: false, error: 'Type the text to look for.' } : { ok: true, condition: { kind: 'text', op, text: t } };
  }
  if (kind === 'number' && NUMBER_OPS.includes(op)) {
    const a = parseTypedNumber(input.a);
    if (a === null) return { ok: false, error: 'Type a number.' };
    if (op !== 'between') return { ok: true, condition: { kind: 'number', op, a } };
    const b = parseTypedNumber(input.b);
    if (b === null) return { ok: false, error: 'Type the second number too.' };
    return { ok: true, condition: normalizeCondition({ kind: 'number', op, a, b }) };
  }
  return { ok: false, error: 'Choose how to filter.' };
}

// ───────── the one rule while a filter is on: nothing is written into a row you cannot see ─────────
// ops are the finished operations of one action ({ operation_type, payload }); `hidden` is the Set of row ids the filter hides;
// `filter` gives the block. -> { ok: true } | { ok: false, error }
export function filterGuard(sheet, filter, hidden, ops) {
  if (!filter || !hidden || hidden.size === 0)
    return filter && insertsInside(sheet, filter, ops) ? { ok: false, error: HIDDEN_BY_FILTER } : { ok: true };
  for (const op of ops) {
    const p = op.payload ?? {};
    if (op.operation_type === 'set_cells') {
      for (const c of p.cells ?? []) {
        if (!hidden.has(c.r)) continue;
        if (changesContent(sheet, c)) return { ok: false, error: HIDDEN_BY_FILTER };
      }
    } else if (op.operation_type === 'delete_rows' || op.operation_type === 'restore_rows') {
      if ((p.ids ?? []).some((id) => hidden.has(id))) return { ok: false, error: HIDDEN_BY_FILTER };
    }
  }
  return insertsInside(sheet, filter, ops) ? { ok: false, error: HIDDEN_BY_FILTER } : { ok: true };
}

// Does a cell write change what the cell HOLDS (value or formula)? A write that only changes the format does not.
function changesContent(sheet, c) {
  const old = sheet.cells.get(`${c.r}:${c.c}`);
  const oldValue = old && old.value !== undefined ? old.value : null;
  const oldFormula = old && typeof old.formula === 'string' ? old.formula : null;
  const newValue = c.value === undefined ? null : c.value;
  const newFormula = c.formula === undefined ? null : c.formula;
  return oldValue !== newValue || oldFormula !== newFormula;
}

// A row inserted between the top and the bottom of the block would be empty and so vanish at once: refused.
function insertsInside(sheet, filter, ops) {
  const block = blockOf(sheet, filter);
  if (!block) return false;
  return ops.some((op) => {
    if (op.operation_type !== 'insert_rows') return false;
    const after = op.payload?.after;
    const pos = after === undefined || after === null ? -1 : sheet.row_order.indexOf(after);
    return pos >= block.top && pos < block.bottom;
  });
}

// ───────── session storage (the person's own screen) ─────────
export const storageKey = (workbookId, sheetId) => `ws-filter:${workbookId}:${sheetId}`;

export function loadFilter(storage, workbookId, sheetId) {
  try {
    const text = storage?.getItem(storageKey(workbookId, sheetId));
    if (typeof text !== 'string' || text === '') return null;
    return normalizeFilter(JSON.parse(text));
  } catch {
    return null;
  }
}

// Returns false when the filter could not be kept (storage missing or full); the filter then lasts only until the screen is left.
export function saveFilter(storage, workbookId, sheetId, filter) {
  try {
    if (!storage) return false;
    if (!filter) storage.removeItem(storageKey(workbookId, sheetId));
    else storage.setItem(storageKey(workbookId, sheetId), JSON.stringify(filter));
    return true;
  } catch {
    return false;
  }
}

// "12 of 40 rows shown"
export const summaryText = (shown, total) => `${shown.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} rows shown`;
