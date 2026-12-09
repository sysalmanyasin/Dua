// Undo and redo for Sheets (feature 2). Pure: no DOM, no network.
//
// How it works. Every change the person makes goes through the operation sender. Just before a change is queued, `captureInverse`
// records what it is about to overwrite (the state of each cell, the old size, the old name...). When the database answers,
// `settle` turns that into an undo entry, keeping only what was REALLY written (a cell that conflicted was not written, so it is not
// undone). Undo sends the recorded old states as ordinary operations. Because the sender records what THAT overwrites, the same
// code gives the redo entry.
//
// Never overwriting someone else: every cell in an undo carries `base_seq` = the seq at which this person last wrote that cell
// (the seq of the operation that wrote it, read from the answer). If anybody else wrote the cell since, the database refuses that
// cell as a normal conflict, leaves it as it is, and the person is told how many cells were not undone.
//
// Rows, columns and sheets (migration 1114): undo of an insert is a delete that must find the new rows still blank (only_if_blank);
// undo of a delete is restore_rows, restore_cols or restore_sheet, then the cells that were in them (and the formulas that were
// rewritten) are written back, all in one batch, structure first. What the database cannot reverse (anything it does not know) is a
// "barrier": it clears the history, so an older step can never be undone across it.
import { buildOp, findSheet, liveSheets } from './spreadsheet.js';

export const MAX_STEPS = 100;
export const MAX_CELLS_KEPT = 200000; // total cells held across all entries; the oldest entries go first

const keyOf = (r, c) => `${r}:${c}`;
const stateOf = (cell) => ({
  value: cell ? (cell.value ?? null) : null,
  formula: cell ? (cell.formula ?? null) : null,
  style_id: cell ? (cell.style_id ?? null) : null,
});

const BARRIERS = {};
const axisOf = (type) => (type.endsWith('_rows') ? 'rows' : 'cols');
const unit = (axis, n) => `${axis === 'rows' ? 'row' : 'column'}${n === 1 ? '' : 's'}`;

// What `ops` (a batch the person is about to send, as built by buildOp) will overwrite, read from the workbook as it is now.
// -> { ok: true, steps, label } | { ok: false, reason }   (steps may be empty, e.g. a new format only)
export function captureInverse(wb, ops) {
  const steps = [];
  let label = '';
  const named = (t) => {
    if (!label) label = t;
  };
  for (const op of ops) {
    const p = op.payload ?? {};
    const sheet = p.sheet_id ? findSheet(wb, p.sheet_id) : null;
    switch (op.operation_type) {
      case 'set_cells': {
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        const before = new Map();
        for (const c of p.cells ?? []) {
          const k = keyOf(c.r, c.c);
          if (!before.has(k)) before.set(k, { r: c.r, c: c.c, ...stateOf(sheet.cells.get(k)), prev: sheet.cells.get(k)?.last_seq ?? 0 });
        }
        steps.push({ kind: 'cells', sheetId: sheet.id, opId: op.operation_id, before });
        named(before.size === 1 ? 'a cell change' : `a change to ${before.size.toLocaleString('en-US')} cells`);
        break;
      }
      case 'sort_range': {
        // a sort is all or nothing, and so is its undo: the block is put back in one operation that is refused whole if anybody changed it since
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        const before = new Map();
        for (const c of p.cells ?? []) {
          const k = keyOf(c.r, c.c);
          if (!before.has(k)) before.set(k, { r: c.r, c: c.c, ...stateOf(sheet.cells.get(k)), prev: sheet.cells.get(k)?.last_seq ?? 0 });
        }
        steps.push({
          kind: 'cells',
          sheetId: sheet.id,
          opId: op.operation_id,
          before,
          atomic: true,
          block: { rows: [...(p.rows ?? [])], cols: [...(p.cols ?? [])] },
        });
        named('a sort');
        break;
      }
      case 'duplicate_sheet':
        steps.push({ kind: 'added', sheetId: p.new_id, opId: op.operation_id }); // undoing it deletes the copy
        named('duplicating a sheet');
        break;
      case 'set_styles':
        break; // a format that nothing uses yet; nothing to undo
      case 'insert_rows':
      case 'insert_cols': {
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        const axis = axisOf(op.operation_type);
        steps.push({ kind: 'inserted', sheetId: sheet.id, axis, ids: [...(p.ids ?? [])], blankOnly: true, opId: op.operation_id });
        named(`inserting ${unit(axis, (p.ids ?? []).length)}`);
        break;
      }
      case 'restore_rows':
      case 'restore_cols': {
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        const axis = axisOf(op.operation_type);
        const ids = (p.items ?? []).map((i) => i.id);
        steps.push({ kind: 'inserted', sheetId: sheet.id, axis, ids, blankOnly: false, opId: op.operation_id });
        named(`bringing back ${unit(axis, ids.length)}`);
        break;
      }
      case 'delete_rows':
      case 'delete_cols': {
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        const axis = axisOf(op.operation_type);
        const order = axis === 'rows' ? sheet.row_order : sheet.col_order;
        const wanted = new Set(p.ids ?? []);
        const items = [];
        order.forEach((id, i) => {
          if (wanted.has(id)) items.push({ id, after: i > 0 ? order[i - 1] : null });
        });
        const cells = [];
        for (const cell of sheet.cells.values()) {
          if (!wanted.has(axis === 'rows' ? cell.r : cell.c)) continue;
          const st = stateOf(cell);
          if (st.value !== null || st.formula !== null || st.style_id !== null)
            cells.push({ r: cell.r, c: cell.c, ...st, prev: cell.last_seq ?? 0 });
        }
        steps.push({ kind: 'removed', sheetId: sheet.id, axis, items, cells, opId: op.operation_id });
        named(`deleting ${unit(axis, items.length)}`);
        break;
      }
      case 'delete_sheet':
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        steps.push({ kind: 'sheetDeleted', sheetId: sheet.id, opId: op.operation_id });
        named('deleting a sheet');
        break;
      case 'restore_sheet':
        steps.push({ kind: 'added', sheetId: p.sheet_id, opId: op.operation_id }); // undoing it deletes the sheet again
        named('restoring a sheet');
        break;
      case 'resize': {
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        const old = { rows: {}, cols: {} };
        for (const axis of ['rows', 'cols']) {
          const sizes = axis === 'rows' ? sheet.row_sizes : sheet.col_sizes;
          for (const id of Object.keys(p[axis] ?? {})) old[axis][id] = sizes[id] ?? null;
        }
        steps.push({ kind: 'resize', sheetId: sheet.id, rows: old.rows, cols: old.cols, opId: op.operation_id });
        named('a resize');
        break;
      }
      case 'set_freeze':
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        steps.push({
          kind: 'freeze',
          sheetId: sheet.id,
          rows: sheet.frozen_rows ?? 0,
          cols: sheet.frozen_cols ?? 0,
          opId: op.operation_id,
        });
        named('freezing panes');
        break;
      case 'rename_sheet':
        if (!sheet) return { ok: false, reason: 'That sheet is not here any more.' };
        steps.push({ kind: 'rename', sheetId: sheet.id, name: sheet.name, opId: op.operation_id });
        named('renaming a sheet');
        break;
      case 'add_sheet':
        steps.push({ kind: 'added', sheetId: p.sheet_id, opId: op.operation_id });
        named('adding a sheet');
        break;
      case 'reorder_sheets':
        steps.push({
          kind: 'order',
          order: liveSheets(wb).map((x) => x.id),
          opId: op.operation_id,
        });
        named('moving a sheet');
        break;
      default:
        return { ok: false, reason: BARRIERS[op.operation_type] ?? 'That kind of change cannot be undone.' };
    }
  }
  return { ok: true, steps, label: label || 'a change' };
}

// The database's answers (byOpId: Map operation id -> result) turn the captured steps into an entry. Returns null when nothing was
// really changed. A cell that was refused (conflict) is dropped; every written cell remembers the seq it was written at.
export function settle(captured, byOpId) {
  const steps = [];
  for (const step of captured.steps) {
    const res = byOpId.get(step.opId);
    if (!res) continue;
    const outcome = res.status === 'duplicate' ? (res.original_status ?? 'applied') : res.status;
    if (outcome !== 'applied' && !(outcome === 'conflict' && step.kind === 'cells' && !step.atomic)) continue;
    if (step.kind === 'removed') {
      steps.push({ ...step, base: res.seq, cells: step.cells.map((c) => ({ ...c, base: res.seq })) });
      continue;
    }
    if (step.kind !== 'cells') {
      steps.push({ ...step, base: res.seq });
      continue;
    }
    // The answer lists the cells that were refused (conflicts); every other cell of the change was written at this operation's seq.
    const refused = new Set((res.conflicts ?? []).map((x) => keyOf(x.r, x.c)));
    const cells = [];
    for (const [k, old] of step.before) if (!refused.has(k)) cells.push({ ...old, base: res.seq });
    if (cells.length > 0)
      steps.push({ kind: 'cells', sheetId: step.sheetId, cells, ...(step.atomic ? { atomic: true, block: step.block } : {}) });
  }
  if (steps.length === 0) return null;
  return { steps, label: captured.label, sheetId: steps[0].sheetId ?? null };
}

// The operations that reverse an entry, in the order to send them. Each cell carries base_seq (see the top of this file).
export function undoOps(entry) {
  const structure = []; // rows, columns and sheets first, so the cells that follow have somewhere to go
  const data = [];
  const gone = new Map(); // `${sheet}:rows` -> ids this entry takes out again (cells in them are not written)
  const cellOps = (sheetId, cells) => {
    for (let i = 0; i < cells.length; i += 2000) {
      data.push(
        buildOp('set_cells', {
          sheet_id: sheetId,
          cells: cells
            .slice(i, i + 2000)
            .map((c) => ({ r: c.r, c: c.c, value: c.value, formula: c.formula, style_id: c.style_id, base_seq: c.base })),
        }),
      );
    }
  };
  for (const step of entry.steps) {
    if (step.kind === 'inserted')
      gone.set(`${step.sheetId}:${step.axis}`, new Set([...(gone.get(`${step.sheetId}:${step.axis}`) ?? []), ...step.ids]));
  }
  const kept = (sheetId, cells) => cells.filter((c) => !gone.get(`${sheetId}:rows`)?.has(c.r) && !gone.get(`${sheetId}:cols`)?.has(c.c));
  for (const step of [...entry.steps].reverse()) {
    if (step.kind === 'cells' && step.atomic) {
      data.push(
        buildOp('sort_range', {
          sheet_id: step.sheetId,
          rows: step.block.rows,
          cols: step.block.cols,
          cells: kept(step.sheetId, step.cells).map((c) => ({
            r: c.r,
            c: c.c,
            value: c.value,
            formula: c.formula,
            style_id: c.style_id,
            base_seq: c.base,
          })),
        }),
      );
    } else if (step.kind === 'cells') {
      cellOps(step.sheetId, kept(step.sheetId, step.cells));
    } else if (step.kind === 'inserted') {
      const type = step.axis === 'rows' ? 'delete_rows' : 'delete_cols';
      structure.push(
        buildOp(type, { sheet_id: step.sheetId, base_seq: step.base, ids: step.ids, ...(step.blankOnly ? { only_if_blank: true } : {}) }),
      );
    } else if (step.kind === 'removed') {
      const type = step.axis === 'rows' ? 'restore_rows' : 'restore_cols';
      structure.push(buildOp(type, { sheet_id: step.sheetId, base_seq: step.base, items: step.items }));
      cellOps(step.sheetId, kept(step.sheetId, step.cells));
    } else if (step.kind === 'sheetDeleted') {
      structure.push(buildOp('restore_sheet', { sheet_id: step.sheetId }));
    } else if (step.kind === 'resize') {
      data.push(buildOp('resize', { sheet_id: step.sheetId, rows: step.rows, cols: step.cols }));
    } else if (step.kind === 'freeze') {
      data.push(buildOp('set_freeze', { sheet_id: step.sheetId, frozen_rows: step.rows, frozen_cols: step.cols }));
    } else if (step.kind === 'rename') {
      data.push(buildOp('rename_sheet', { sheet_id: step.sheetId, name: step.name }));
    } else if (step.kind === 'added') {
      data.push(buildOp('delete_sheet', { sheet_id: step.sheetId }));
    } else if (step.kind === 'order') {
      data.push(buildOp('reorder_sheets', { order: step.order }));
    }
  }
  return [...structure, ...data];
}

// Two stacks of entries (undo, redo). A new change empties redo. A barrier empties both.
export function createStacks() {
  let undo = [];
  let redo = [];
  const cellCount = (list) => list.reduce((n, e) => n + e.steps.reduce((m, s) => m + (s.cells?.length ?? 0), 0), 0);
  const trim = () => {
    while (undo.length > MAX_STEPS || (undo.length > 1 && cellCount(undo) > MAX_CELLS_KEPT)) undo.shift();
    while (redo.length > MAX_STEPS) redo.shift();
  };
  return {
    push(entry, { redo: toRedo = false, keepRedo = false } = {}) {
      if (toRedo) redo.push(entry);
      else {
        undo.push(entry);
        if (!keepRedo) redo = [];
      }
      trim();
    },
    pop: (fromRedo = false) => (fromRedo ? redo.pop() : undo.pop()) ?? null,
    putBack(entry, toRedo = false) {
      (toRedo ? redo : undo).push(entry);
    },
    clear() {
      undo = [];
      redo = [];
    },
    clearRedo() {
      redo = [];
    },
    // An undo or redo wrote the cell again at `toSeq`. Every other entry whose own write of that cell was at `fromBase` (the write that
    // was just reversed) now has to expect `toSeq`, or it would see its own undo as somebody else's change.
    rebase(sheetId, r, c, fromBase, toSeq) {
      for (const e of [...undo, ...redo]) {
        for (const step of e.steps) {
          if (step.kind !== 'cells' || step.sheetId !== sheetId) continue;
          for (const cell of step.cells) if (cell.r === r && cell.c === c && cell.base === fromBase) cell.base = toSeq;
        }
      }
    },
    canUndo: () => undo.length > 0,
    canRedo: () => redo.length > 0,
    peek: (fromRedo = false) => (fromRedo ? redo : undo)[(fromRedo ? redo : undo).length - 1] ?? null,
    sizes: () => ({ undo: undo.length, redo: redo.length }),
  };
}
