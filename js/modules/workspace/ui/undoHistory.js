// Undo and redo on the screen. Wraps the operation sender: it looks at every change just before it is queued and at the database's
// answer, and keeps the undo and redo stacks (rules in domain/history.js). It is only a recorder; undo itself is sent through the
// screen's own `run(ops)`, so it gets the same checks, the same retry with the same operation ids, and the same messages.
import { captureInverse, createStacks, settle, undoOps } from '../domain/history.js';

// getWorkbook() -> the workbook as the screen holds it now. onChange() -> called when the stacks change (to refresh the buttons).
export function createHistory({ sender, getWorkbook, onChange = () => {} }) {
  const stacks = createStacks();
  const waiting = new Map(); // operation id -> captured change not yet answered everywhere
  let next = 'normal'; // what the next queued change is: a normal change, an undo or a redo
  let queued = false;
  let source = null; // the entry being undone or redone right now
  let barrier = '';

  function take(answered) {
    for (const answer of answered) {
      if (answer?.status !== 'answered') continue;
      const byId = new Map(answer.results.map((r) => [r.operation.operation_id, r.result]));
      for (const [id, res] of byId) {
        const cap = waiting.get(id);
        if (!cap) continue;
        if (cap.source) rebase(cap, answer.results.find((x) => x.operation.operation_id === id).operation, res);
        cap.answers.set(id, res);
        waiting.delete(id);
        if (cap.answers.size < cap.total) continue;
        const entry = settle(cap, cap.answers);
        if (!entry) continue;
        if (cap.kind === 'undo') stacks.push(entry, { redo: true });
        else if (cap.kind === 'redo') stacks.push(entry, { keepRedo: true });
        else stacks.push(entry);
      }
    }
    onChange();
  }

  // See stacks.rebase: the cells this undo or redo wrote make the older entries expect the new seq instead of the one just reversed.
  function rebase(cap, operation, res) {
    const sorted = operation.operation_type === 'sort_range'; // all or nothing: only an applied one wrote anything
    if ((operation.operation_type !== 'set_cells' && !sorted) || (res.status !== 'applied' && (sorted || res.status !== 'conflict')))
      return;
    const refused = new Set((res.conflicts ?? []).map((x) => `${x.r}:${x.c}`));
    for (const cell of operation.payload.cells) {
      if (refused.has(`${cell.r}:${cell.c}`)) continue;
      const was = cap.source.get(`${operation.payload.sheet_id}:${cell.r}:${cell.c}`);
      if (was !== undefined) stacks.rebase(operation.payload.sheet_id, cell.r, cell.c, was, res.seq);
    }
  }

  const wrapped = {
    ...sender,
    enqueue(ops) {
      const list = Array.isArray(ops) ? ops : [ops];
      const cap = captureInverse(getWorkbook(), list);
      const out = sender.enqueue(ops);
      queued = true;
      if (!cap.ok) {
        // A change that cannot be reversed ends the history. (Undoing "add a sheet" removes the sheet; that is not recorded for redo,
        // but it does not end the history either.)
        if (next === 'normal') {
          barrier = cap.reason;
          stacks.clear();
        }
        next = 'normal';
        onChange();
        return out;
      }
      cap.kind = next;
      cap.source = next === 'normal' ? null : source;
      cap.total = list.length;
      cap.answers = new Map();
      next = 'normal';
      for (const op of list) waiting.set(op.operation_id, cap);
      return out;
    },
    async flush() {
      const r = await sender.flush();
      take([r]);
      return r;
    },
    async drain() {
      const r = await sender.drain();
      take(r.answered ?? []);
      return r;
    },
    discardAll() {
      waiting.clear();
      return sender.discardAll();
    },
  };

  // Sends the reverse of the last change (or, for redo, of the last undo) through run(ops) -> { kind, message }. Returns what happened
  // as { kind: 'empty' | 'blocked' | 'applied' | 'partial' | 'failed' | ..., message, sheetId }.
  async function step(fromRedo, run) {
    const entry = stacks.pop(fromRedo);
    if (!entry) return { kind: 'empty', message: fromRedo ? 'There is nothing to redo.' : 'There is nothing to undo.' };
    next = fromRedo ? 'redo' : 'undo';
    // for each cell this entry will rewrite: the seq the cell had before this entry's change (cell.prev), so older entries can follow on
    source = new Map();
    for (const st of entry.steps) if (st.kind === 'cells') for (const c of st.cells) source.set(`${st.sheetId}:${c.r}:${c.c}`, c.prev);
    queued = false;
    let out;
    try {
      out = await run(undoOps(entry));
    } finally {
      next = 'normal';
      source = null;
    }
    if (!queued) stacks.putBack(entry, fromRedo); // it never left (blocked, view-only...): keep it
    onChange();
    const what = `${fromRedo ? 'Redid' : 'Undid'} ${entry.label}.`;
    return { ...out, message: out.kind === 'applied' ? what : out.message, sheetId: entry.sheetId };
  }

  return {
    sender: wrapped,
    undo: (run) => step(false, run),
    redo: (run) => step(true, run),
    canUndo: () => stacks.canUndo(),
    canRedo: () => stacks.canRedo(),
    // Will the next undo (or redo) change rows, columns or sheets? Then the screen reads the latest first, so it checks against what is really there.
    nextIsStructural(fromRedo = false) {
      const e = stacks.peek(fromRedo);
      return !!e && e.steps.some((st) => ['inserted', 'removed', 'sheetDeleted'].includes(st.kind));
    },
    nextLabel: (fromRedo = false) => stacks.peek(fromRedo)?.label ?? '',
    // Why the history was emptied by the last change that cannot be undone ('' if it was not).
    takeBarrier() {
      const b = barrier;
      barrier = '';
      return b;
    },
    clear() {
      stacks.clear();
      onChange();
    },
  };
}
