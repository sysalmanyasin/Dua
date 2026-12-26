// The calculation engine for the sheets of a workbook, by position (`sheets: [{ name, rows, cols, cells }]`; the old one-sheet form
// still works). Sheet numbers default to 0. Holds the non-empty cells, the dependency graph and the calculated
// values; recalculates only what a change can affect. No DOM, no network, no sheet ids (domain/formulas/sheetCalc.js maps
// ids to positions).
//
//   const engine = createEngine({ rows, cols, cells: [{ row, col, value, formula }] });
//   engine.get(row, col)         the value to show (null when empty); formulas give their calculated value
//   engine.update(changes)       changes: [{ row, col, value, formula }] (value and formula null = the cell is now empty);
//                                returns [{ row, col }] for every cell whose shown value changed
//   engine.usesClock()           true when a formula calls TODAY or NOW
//   engine.recalculateAll()      from scratch (same answers as update; used by tests as the oracle)
import { MAX_ROWS, colOfKey, keyOf as posKey, rowOfKey as posRow } from './a1.js';
import { collectDeps, components } from './dependencies.js';
import { CLOCK_FUNCTIONS } from './dates.js';
import { evaluate } from './evaluator.js';
import { parseFormula } from './parser.js';
import { pakistanSerial } from './serial.js';
import { ERR, isError } from './values.js';

const same = (a, b) => (isError(a) && isError(b) ? a.error === b.error : a === b);
const PARSE_CACHE_LIMIT = 5000;
const STRIDE = MAX_ROWS * 128; // one sheet's span of keys
const sheetOfKey = (key) => Math.floor(key / STRIDE);
const keyOf = (row, col, sheet = 0) => sheet * STRIDE + posKey(row, col);
const rowOfKey = (key) => posRow(key % STRIDE);

// Does a parsed formula call TODAY or NOW anywhere (taken branch or not)?
const readsClock = (node) =>
  (node.t === 'call' && (CLOCK_FUNCTIONS.has(node.name) || node.args.some(readsClock))) ||
  (node.t === 'bin' && (readsClock(node.l) || readsClock(node.r))) ||
  (node.t === 'un' && readsClock(node.x));

// `now` (milliseconds since 1970) is read once: one engine is one moment, so every TODAY and NOW in it agrees.
export function createEngine({ rows, cols, cells = [], sheets = null, now = Date.now() }) {
  const list = sheets ?? [{ name: '', rows, cols, cells }];
  const byName = new Map(list.map((s, index) => [s.name.toLowerCase(), { index, rows: s.rows, cols: s.cols }]));
  const resolve = (name) => byName.get(name.toLowerCase()) ?? null;
  const store = new Map(); // key -> { value, formula }: every non-empty cell
  const formulas = new Map(); // key -> { ast | null, cells: [key], ranges: [{ r1, c1, r2, c2 }] }
  const rev = new Map(); // key -> Set(formula keys that read that single cell)
  const rangeOwners = new Map(); // formula key -> ranges it reads
  const values = new Map(); // formula key -> calculated value
  const parseCache = new Map();
  const stats = { evaluations: 0 };

  const inSheet = (row, col, sheet = 0) =>
    Number.isInteger(row) && Number.isInteger(col) && row >= 0 && col >= 0 && row < list[sheet]?.rows && col < list[sheet]?.cols;

  function parsed(text) {
    let p = parseCache.get(text);
    if (!p) {
      const r = parseFormula(text);
      p = r.ok ? { ast: r.ast, deps: collectDeps(r.ast) } : { ast: null, deps: { cells: [], ranges: [] } };
      if (parseCache.size >= PARSE_CACHE_LIMIT) parseCache.clear();
      parseCache.set(text, p);
    }
    return p;
  }

  function unlink(key) {
    const rec = formulas.get(key);
    if (!rec) return;
    for (const dep of rec.cells) {
      const set = rev.get(dep);
      if (set) {
        set.delete(key);
        if (set.size === 0) rev.delete(dep);
      }
    }
    rangeOwners.delete(key);
    formulas.delete(key);
    values.delete(key);
  }

  function link(key, text) {
    const p = parsed(text);
    const own = sheetOfKey(key);
    // A dependency on a sheet that does not exist is left out: it evaluates to #REF!.
    const place = (d) => ({ ...d, sheet: d.sheet === undefined ? own : resolve(d.sheet)?.index });
    const depKeys = [
      ...new Set(
        p.deps.cells
          .map(place)
          .filter((c) => c.sheet !== undefined && inSheet(c.row, c.col, c.sheet))
          .map((c) => keyOf(c.row, c.col, c.sheet)),
      ),
    ];
    const ranges = p.deps.ranges.map(place).filter((r) => r.sheet !== undefined && inSheet(r.r1, r.c1, r.sheet)); // starting outside the sheet is #REF!
    formulas.set(key, { ast: p.ast, cells: depKeys, ranges });
    for (const dep of depKeys) {
      let set = rev.get(dep);
      if (!set) rev.set(dep, (set = new Set()));
      set.add(key);
    }
    if (ranges.length) rangeOwners.set(key, ranges);
  }

  function put(row, col, value, formula, sheet) {
    const key = keyOf(row, col, sheet);
    unlink(key);
    const hasFormula = typeof formula === 'string';
    const hasValue = value !== null && value !== undefined;
    if (!hasFormula && !hasValue) {
      store.delete(key);
      return key;
    }
    store.set(key, { value: hasFormula ? null : value, formula: hasFormula ? formula : null });
    if (hasFormula) link(key, formula);
    return key;
  }

  const shown = (key) => {
    if (formulas.has(key)) return values.has(key) ? values.get(key) : 0;
    const c = store.get(key);
    return c ? c.value : null;
  };

  const nowSerial = pakistanSerial(now);
  const eachInRange = (r1, c1, r2, c2, fn, sheet) => {
    const area = (r2 - r1 + 1) * (c2 - c1 + 1);
    if (area <= store.size) {
      for (let r = r1; r <= r2; r += 1) {
        for (let c = c1; c <= c2; c += 1) {
          const v = shown(keyOf(r, c, sheet));
          if (v !== null && v !== undefined && fn(v) === true) return;
        }
      }
      return;
    }
    const hit = [];
    for (const key of store.keys()) {
      const r = rowOfKey(key);
      const c = colOfKey(key);
      if (sheetOfKey(key) === sheet && r >= r1 && r <= r2 && c >= c1 && c <= c2) hit.push(key);
    }
    hit.sort((a, b) => a - b); // numeric key order is row order
    for (const key of hit) {
      const v = shown(key);
      if (v !== null && v !== undefined && fn(v) === true) return;
    }
  };
  // One context per sheet: a plain reference means the formula's own sheet.
  const contexts = list.map((s, index) => ({
    index,
    rows: s.rows,
    cols: s.cols,
    now: nowSerial,
    resolve,
    value: (row, col, sheet) => shown(keyOf(row, col, sheet)),
    eachInRange,
  }));

  function dependentsOf(key) {
    const out = [...(rev.get(key) ?? [])];
    const r = rowOfKey(key);
    const c = colOfKey(key);
    for (const [owner, ranges] of rangeOwners) {
      for (const g of ranges) {
        if (sheetOfKey(key) === g.sheet && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) {
          out.push(owner);
          break;
        }
      }
    }
    return out;
  }

  // The formula cells (among `set`) that formula `key` reads, for ordering and cycle detection.
  function readsWithin(key, set) {
    const rec = formulas.get(key);
    const out = [];
    for (const dep of rec.cells) if (set.has(dep)) out.push(dep);
    for (const g of rec.ranges) {
      const area = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1);
      if (area <= set.size) {
        for (let r = g.r1; r <= g.r2; r += 1)
          for (let c = g.c1; c <= g.c2; c += 1) if (set.has(keyOf(r, c, g.sheet))) out.push(keyOf(r, c, g.sheet));
      } else {
        for (const k of set) {
          const r = rowOfKey(k);
          const c = colOfKey(k);
          if (sheetOfKey(k) === g.sheet && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) out.push(k);
        }
      }
    }
    return out;
  }

  // The keys of `dirty` and everything that can depend on them, by the graph as it is now.
  function closure(dirty) {
    const affected = new Set(dirty);
    const queue = [...dirty];
    while (queue.length) {
      const k = queue.pop();
      for (const d of dependentsOf(k)) {
        if (!affected.has(d)) {
          affected.add(d);
          queue.push(d);
        }
      }
    }
    return affected;
  }

  // Recalculate `dirty` cells and everything that depends on them. `before` maps every cell that might change to what it
  // showed before this call; the result is the positions whose shown value is now different.
  function recompute(dirty, before) {
    const affected = closure(dirty);
    const formulaKeys = new Set([...affected].filter((k) => formulas.has(k)));
    const adjacency = new Map();
    for (const k of formulaKeys) adjacency.set(k, readsWithin(k, formulaKeys));
    for (const comp of components(formulaKeys, adjacency)) {
      if (comp.cyclic) {
        for (const k of comp.nodes) values.set(k, ERR.CIRC);
        continue;
      }
      const k = comp.nodes[0];
      const rec = formulas.get(k);
      stats.evaluations += 1;
      values.set(k, rec.ast ? evaluate(rec.ast, contexts[sheetOfKey(k)]) : ERR.NAME);
    }
    const changed = [];
    for (const k of affected) {
      if (!same(before.get(k), shown(k))) changed.push({ ...(sheets && { sheet: sheetOfKey(k) }), row: rowOfKey(k), col: colOfKey(k) });
    }
    return changed;
  }

  list.forEach((s, i) => {
    for (const c of s.cells ?? []) if (inSheet(c.row, c.col, i)) put(c.row, c.col, c.value, c.formula, i);
  });

  const api = {
    rows,
    cols,
    stats,
    get: (row, col, sheet = 0) => (inSheet(row, col, sheet) ? shown(keyOf(row, col, sheet)) : null),
    isFormula: (row, col, sheet = 0) => formulas.has(keyOf(row, col, sheet)),
    formulaText: (row, col, sheet = 0) => store.get(keyOf(row, col, sheet))?.formula ?? null,
    usesClock: () => [...formulas.values()].some((f) => f.ast !== null && readsClock(f.ast)),
    update(changes) {
      const before = new Map(); // what each cell showed before this call (captured once, before anything changes)
      const remember = (k) => {
        if (!before.has(k)) before.set(k, shown(k));
      };
      const dirty = new Set();
      for (const ch of changes) if (inSheet(ch.row, ch.col, ch.sheet)) dirty.add(keyOf(ch.row, ch.col, ch.sheet));
      // Editing a cell changes only what THAT cell reads, never who reads it, so the cells that can be affected (the edited
      // cells and everything that depends on them) are the same before and after the edit.
      for (const k of closure(dirty)) remember(k);
      for (const ch of changes) if (inSheet(ch.row, ch.col, ch.sheet)) put(ch.row, ch.col, ch.value, ch.formula, ch.sheet);
      return recompute(dirty, before);
    },
    recalculateAll() {
      const before = new Map();
      for (const k of formulas.keys()) before.set(k, shown(k));
      values.clear();
      return recompute(new Set(formulas.keys()), before);
    },
  };
  api.recalculateAll();
  return api;
}
