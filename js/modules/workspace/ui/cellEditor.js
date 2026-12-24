// The edit bar above the grid: shows the selected cell's content and, for people who may edit, lets them change it.
// It owns the draft and the save, and follows these rules (they exist so nothing is lost or overwritten without the person
// knowing):
//  * A draft is never dropped silently. Moving to another cell with unsaved text is refused (the screen says why).
//  * The base for a save is the version the edit STARTED from, not the newest one. If someone else changes the cell while
//    the draft is open and it is pulled in, saving still meets their change as a conflict instead of overwriting it.
//  * A save that got no answer is kept and sent again with the same operation id (D-45) and the box is locked until it is
//    answered, because a reply lost after the server applied the change would otherwise make the person conflict with
//    their own edit. "Discard" is explicit and says what that means.
//  * A conflict shows the other person's value and lets the person choose: use mine (sent again from a current copy) or
//    keep theirs.
// All text is set with textContent / .value, never as markup.
import { buildCellEdit, editState, parseCellInput } from '../domain/cellInput.js';
import { styleOf } from '../domain/toolbarOps.js';
import { cycleAbsolute, formulaRefs, pointRef, pointSlot, pointStep, REF_COLOURS } from '../domain/pointMode.js';

const make = (tag, className, parent, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (parent) parent.append(node);
  return node;
};
const norm = (t) => t.replace(/\r\n?/g, '\n');
// What a formula cell currently shows (its calculated result), or null for any other cell.
const shownOf = (info) => (info.formula !== null && info.formula !== undefined ? info.text : null);
const shorten = (t) => ([...t].length > 80 ? `${[...t].slice(0, 80).join('')}…` : t);

// deps: getSheet() -> the sheet shown; getHeadSeq() -> how far the local copy is current; sender -> createOperationSender;
// canEdit() -> boolean; refresh() -> pulls and redraws (async); notify(text) -> a message for the screen;
// blocked() -> a reason a NEW save cannot start now (a sheet change is still waiting in the shared sender), or '';
// getInCell() -> the text box laid over the selected cell (gridView's inCell), or null;
// afterMove(dir) -> called after Enter, Tab or an arrow saved the cell: the screen moves the selection ('down', 'up', 'right', 'left').
// Point mode (clicking cells while typing a formula puts their references in): gridSize() -> { rows, cols }; revealCell(row, col) scrolls
// a cell (indexes) into view; showRefs(list) draws the formula's references on the grid ([] clears).
export function createCellEditor(
  bar,
  {
    getSheet,
    getHeadSeq,
    sender,
    canEdit,
    refresh,
    notify = () => {},
    blocked = () => '',
    afterMove = () => {},
    getInCell = () => null,
    gridSize = () => ({ rows: 0, cols: 0 }),
    revealCell = () => {},
    showRefs = () => {},
  },
) {
  bar.classList.add('ws-formula');
  const label = make('span', 'ws-formula-label', bar, '—');
  const box = make('textarea', 'ws-edit-input', bar);
  box.rows = 1;
  box.autocomplete = 'off';
  box.autocapitalize = 'off';
  box.spellcheck = false;
  box.setAttribute('aria-label', 'Cell content');
  const actions = make('div', 'ws-edit-actions', bar);
  const save = make('button', 'btn btn-primary btn-sm', actions, 'Save');
  save.type = 'button';
  save.dataset.edit = 'save';
  const cancel = make('button', 'btn btn-sm', actions, 'Cancel');
  cancel.type = 'button';
  cancel.dataset.edit = 'cancel';
  const result = make('p', 'ws-edit-result', bar); // what a formula cell currently shows
  const refsLine = make('p', 'ws-edit-refs', bar); // the formula with each reference in its own colour
  refsLine.hidden = true;
  const pointBar = make('div', 'ws-edit-point', bar); // shown while a click on a cell would add its reference
  pointBar.hidden = true;
  make('span', 'ws-edit-point-text', pointBar, 'Tap a cell to add it to the formula.');
  const stopPoint = make('button', 'btn btn-sm', pointBar, 'Stop pointing');
  stopPoint.type = 'button';
  stopPoint.dataset.edit = 'stop-point';
  const msg = make('p', 'ws-edit-msg', bar);
  msg.setAttribute('role', 'status');
  const choice = make('div', 'ws-edit-choice', bar);
  const mine = make('button', 'btn btn-primary btn-sm', choice, 'Use mine');
  mine.type = 'button';
  mine.dataset.edit = 'use-mine';
  const theirs = make('button', 'btn btn-sm', choice, 'Keep theirs');
  theirs.type = 'button';
  theirs.dataset.edit = 'keep-theirs';

  let cell = null; // { rowId, colId, label }
  let ed = null; // { original, draft, editable, reason, baseSeq, locked, conflict, busy, message, pointOff }
  let lastFocus = null; // 'cell' (the box over the grid) or 'bar': where the person is typing; reset when the cell changes
  let point = null; // the reference the last click put in: { start, end, text, anchor, to } (indexes); null after any typing

  const key = () => `${cell.rowId}:${cell.colId}`;
  const stored = () => getSheet()?.cells.get(key()) ?? null;
  const dirty = () => ed !== null && ed.draft !== ed.original;
  // What the box shows for the stored cell; the cell's format decides whether a number is edited as a date.
  const storedState = () => {
    const sheet = getSheet();
    return editState(stored(), sheet ? styleOf(sheet, stored()) : {});
  };
  const unsaved = () => ed !== null && (dirty() || ed.locked || ed.conflict !== null || ed.busy);

  function begin() {
    const st = storedState();
    ed = {
      original: norm(st.text),
      draft: norm(st.text),
      editable: st.editable && canEdit(),
      reason: canEdit() && !st.editable ? st.reason : '',
      baseSeq: getHeadSeq(),
      locked: false,
      conflict: null,
      busy: false,
      message: '',
      pointOff: false,
    };
    point = null;
    box.value = ed.draft;
  }

  function paint() {
    if (!cell || !ed) {
      label.textContent = '—';
      box.value = '';
      box.placeholder = 'Tap a cell to see what it holds';
      box.disabled = true;
      box.readOnly = false;
      actions.hidden = true;
      msg.textContent = '';
      msg.hidden = true;
      result.hidden = true;
      choice.hidden = true;
      box.rows = 1;
      syncInCell();
      pointUi();
      return;
    }
    label.textContent = cell.label;
    box.disabled = false;
    box.placeholder = '';
    box.readOnly = !ed.editable || ed.locked || ed.busy || ed.conflict !== null;
    // typed in the cell over the grid: the bar follows (never while the bar itself is being typed in: that would move the caret)
    if (box.value !== ed.draft && document.activeElement !== box) box.value = ed.draft;
    box.rows = Math.min(Math.max(box.value.split('\n').length, 1), 4);
    // in a conflict the choice buttons below replace Save and Cancel
    const showActions = ed.editable && (dirty() || ed.locked || ed.conflict !== null) && ed.conflict?.kind !== 'cell';
    actions.hidden = !showActions;
    save.disabled = ed.busy || ed.conflict !== null || (!dirty() && !ed.locked);
    save.textContent = ed.locked ? 'Try again' : ed.busy ? 'Saving…' : 'Save';
    cancel.disabled = ed.busy;
    cancel.textContent = ed.locked ? 'Discard' : 'Cancel';
    msg.textContent = ed.message || ed.reason;
    msg.hidden = msg.textContent === '';
    result.hidden = cell.shown === null || cell.shown === undefined;
    if (!result.hidden) result.textContent = `Shows: ${cell.shown === '' ? '(empty)' : cell.shown}`;
    choice.hidden = ed.conflict === null || ed.conflict.kind !== 'cell';
    mine.disabled = ed.busy;
    theirs.disabled = ed.busy;
    syncInCell();
    pointUi();
  }

  // ── point mode ──
  // The element the person is typing in, or null when no edit is open.
  function surfaceEl() {
    const ic = getInCell();
    if (lastFocus === 'cell' && ic?.isOpen()) return ic.el;
    if (lastFocus === 'bar') return box;
    return null;
  }
  // Where a click would put a reference now ({ start, end }), or null when a click must move the selection as usual.
  function slotNow() {
    if (!ed || !cell || !ed.editable || ed.locked || ed.busy || ed.conflict !== null || ed.pointOff) return null;
    const el = surfaceEl();
    if (!el) return null;
    const from = el.selectionStart ?? ed.draft.length;
    const to = el.selectionEnd ?? from;
    return pointSlot(ed.draft, from, to, point);
  }
  // The formula in colours under the bar, the borders on the grid, and the "tap a cell" hint with its way out.
  function pointUi() {
    const formula = ed !== null && cell !== null && ed.draft.startsWith('=') && (surfaceEl() !== null || dirty());
    const refs = formula ? formulaRefs(ed.draft) : [];
    showRefs(refs.map(({ r1, c1, r2, c2, colour }) => ({ r1, c1, r2, c2, colour })));
    refsLine.hidden = !formula || refs.length === 0;
    if (!refsLine.hidden) {
      const nodes = [];
      let at = 0;
      for (const r of refs) {
        if (r.start > at) nodes.push(ed.draft.slice(at, r.start));
        const span = make('span', 'ws-ref');
        span.style.color = REF_COLOURS[r.colour % REF_COLOURS.length];
        span.textContent = ed.draft.slice(r.start, r.end);
        nodes.push(span);
        at = r.end;
      }
      nodes.push(ed.draft.slice(at));
      refsLine.replaceChildren(...nodes);
    }
    pointBar.hidden = slotNow() === null;
  }

  // Puts the reference for the cell (or the range from the anchor) at the caret, replacing the one the last click put in.
  // at = { row, col } indexes; extend = keep the anchor of the last click and grow the range to `at` (Shift, or the extend button).
  function pointTo(at, extend = false) {
    const slot = slotNow();
    if (!slot) return false;
    const anchor = extend && point ? point.anchor : at;
    const text = pointRef(anchor, at);
    const el = surfaceEl();
    ed.draft = ed.draft.slice(0, slot.start) + text + ed.draft.slice(slot.end);
    ed.message = '';
    point = { start: slot.start, end: slot.start + text.length, text, anchor, to: at };
    paint();
    if (el) {
      if (el.value !== ed.draft) el.value = ed.draft;
      el.focus({ preventScroll: true });
      el.setSelectionRange(point.end, point.end);
    }
    getInCell()?.fit();
    pointUi();
    return true;
  }

  // An arrow key while pointing moves the pointed cell (Shift grows the range). Returns true when it did.
  function pointArrow(dRow, dCol, grow) {
    if (!slotNow()) return false;
    const from = point?.to ?? { row: cell.rowIndex, col: cell.colIndex };
    const size = gridSize();
    const at = pointStep(from, dRow, dCol, size.rows, size.cols);
    pointTo(at, grow && point !== null);
    revealCell(at.row, at.col);
    return true;
  }

  // F4 on a reference cycles A1, $A$1, A$1, $A1. Returns true when it changed something.
  function cycleRef() {
    const el = surfaceEl();
    if (!ed || !ed.editable || !el || !ed.draft.startsWith('=')) return false;
    const r = cycleAbsolute(ed.draft, el.selectionStart ?? ed.draft.length);
    if (!r) return false;
    ed.draft = r.text;
    ed.message = '';
    point = null;
    paint();
    if (el.value !== ed.draft) el.value = ed.draft;
    el.setSelectionRange(r.end, r.end);
    pointUi();
    return true;
  }

  // The box over the cell and the bar show ONE draft. Whichever is not being typed in follows the other.
  function syncInCell() {
    const ic = getInCell();
    if (!ic?.isOpen()) return;
    if (!ed) return ic.close({ focusGrid: false });
    ic.el.readOnly = !ed.editable || ed.locked || ed.busy || ed.conflict !== null;
    if (ic.el.value !== ed.draft) ic.el.value = ed.draft;
    ic.fit();
  }

  const closeIn = (focusGrid = false) => getInCell()?.close({ focusGrid });

  // The screen tells the editor which cell is selected (info = null for none). Returns false when it must stay on the cell
  // being edited because there is unsaved text.
  function select(info) {
    const same = info && cell && info.rowId === cell.rowId && info.colId === cell.colId;
    if (!same && !unsaved()) closeIn(false);
    if (unsaved() && !same) {
      if (info) return false;
      const lost = ed.draft;
      const where = cell.label;
      ed = null;
      cell = null;
      paint();
      notify(`Your change to ${where} was not saved because that cell no longer exists. You had typed: ${shorten(lost)}`);
      return true;
    }
    if (!info) {
      cell = null;
      ed = null;
    } else if (!same) {
      cell = {
        rowId: info.rowId,
        colId: info.colId,
        label: info.label,
        shown: shownOf(info),
        rowIndex: info.rowIndex,
        colIndex: info.colIndex,
      };
      lastFocus = null;
      begin();
    } else {
      cell.label = info.label;
      cell.rowIndex = info.rowIndex;
      cell.colIndex = info.colIndex;
      cell.shown = shownOf(info);
      if (ed) refreshContent();
      else begin(); // the same cell again after its change was saved: show what it holds now
    }
    paint();
    return true;
  }

  // The cell's stored content may have changed (a refresh). Untouched drafts follow it; a draft in progress is left alone.
  function refreshContent() {
    if (!ed || unsaved()) return;
    const was = ed.original;
    begin();
    if (ed.original === was) box.value = ed.draft;
  }

  // Resolves true when the change was applied, false for anything else (the reason is shown in the bar).
  async function doSave() {
    if (!ed || ed.busy) return false;
    if (!ed.locked) {
      const why = blocked();
      if (why) {
        ed.message = why;
        paint();
        return false;
      }
      const parsed = parseCellInput(ed.draft);
      if (parsed.kind === 'invalid') {
        ed.message = parsed.reason;
        paint();
        return false;
      }
      const sheet = getSheet();
      if (!sheet) return false;
      try {
        sender.enqueue(buildCellEdit(sheet, cell.rowId, cell.colId, parsed, ed.baseSeq));
      } catch (e) {
        ed.message = e.message;
        paint();
        return false;
      }
    }
    ed.busy = true;
    ed.message = '';
    paint();
    let r;
    try {
      r = await sender.flush();
    } catch (e) {
      r = { status: 'refused', error: e };
    }
    ed.busy = false;

    if (r.status === 'answered') {
      // a typed date can send its new format first: the answer about the cell is the one that counts
      const res = r.results.find((x) => x.operation.operation_type === 'set_cells').result;
      const outcome = res.status === 'duplicate' ? res.original_status : res.status;
      ed.locked = false;
      if (outcome === 'applied') {
        ed = null;
        closeIn(false);
        await refresh(); // pulls the person's own change like anyone else's and redraws (which re-selects this cell)
        if (ed === null && cell) {
          begin();
          paint();
        }
        return true;
      }
      if (outcome === 'conflict') {
        closeIn(false); // the bar shows what happened and the choices
        const kind = res.conflicts?.[0]?.kind ?? 'cell';
        await refresh(); // brings in what the other person did
        if (!ed) return false; // the cell is gone: select() already told the person and kept their text in the message
        if (kind === 'structure') {
          // Rows or columns changed since this copy was current, so a formula typed here may point at the wrong cells. The copy was
          // just refreshed: keep what was typed, rebase on the new version, and let the person check it and save again.
          ed.baseSeq = getHeadSeq();
          ed.conflict = null;
          ed.message =
            'Rows or columns of this sheet changed while you were typing, so your formula was not saved: it could point at the wrong cells. The sheet was refreshed. Check the formula against it, then save again.';
          paint();
          return false;
        }
        if (kind === 'cell') {
          const their = shorten(storedState().text) || 'nothing (the cell is empty)';
          ed.conflict = { kind };
          ed.message = `Someone else changed ${cell.label} while you were editing. Their version: ${their}. Your version: ${shorten(ed.draft) || 'nothing'}.`;
        } else {
          ed.conflict = { kind };
          ed.message = 'Someone deleted this row or column, so your change was not saved. Cancel to continue.';
        }
        paint();
        return false;
      }
      closeIn(false);
      ed.message = res.reason ?? 'The change was not accepted.';
      paint();
      return false;
    }
    if (r.status === 'offline') {
      closeIn(false);
      ed.locked = true; // the same change is resent when the person taps Try again
      ed.message = 'You seem to be offline, so your change is not saved yet. Try again when you are back online.';
      paint();
      return false;
    }
    sender.takeRefused();
    closeIn(false);
    ed.locked = false;
    ed.message = r.error?.message ?? 'Your change was not saved.';
    paint();
    return false;
  }

  // True when there is typed text that can be saved right now (moving to another cell saves it, as in Excel).
  const canCommit = () => ed !== null && ed.editable && dirty() && !ed.locked && ed.conflict === null && !ed.busy;

  // Puts the cursor in the BAR (used when the cell cannot be edited, or has a message or a choice to show).
  function focusBox() {
    if (!cell || !ed) return;
    paint();
    lastFocus = 'bar';
    box.focus();
    if (!box.readOnly) box.setSelectionRange(box.value.length, box.value.length);
  }

  // Starts editing IN the cell, as a spreadsheet does (tap the selected cell again, F2, Enter, or just type). `replaceWith`
  // starts the text afresh: typing on a selected cell replaces what it held. A cell that cannot be edited right now (read-only,
  // a change waiting to be sent, a conflict) puts the cursor in the bar instead, where the reason and the buttons are.
  function startInCell(replaceWith) {
    const ic = getInCell();
    if (!cell || !ed) return;
    if (!ic || !ed.editable || ed.locked || ed.busy || ed.conflict !== null) return focusBox();
    if (replaceWith !== undefined) {
      ed.draft = replaceWith;
      ed.message = '';
    }
    ic.open(ed.draft);
    lastFocus = 'cell';
    ed.pointOff = false;
    paint(); // after opening: the box takes over the editor's state (read-only or not)
    return undefined;
  }

  // Saves what was typed (if anything), then asks the screen to move the selection.
  async function commitAndMove(dir) {
    if (!ed) return;
    if (!dirty() && !ed.locked) {
      closeIn(false);
      afterMove(dir);
      return;
    }
    if (await doSave()) afterMove(dir);
  }

  // Delete empties the selected cell.
  function clearCell() {
    if (!ed || !ed.editable || ed.locked || ed.busy || ed.conflict !== null) return focusBox();
    if (ed.original === '') return undefined;
    ed.draft = '';
    ed.message = '';
    paint();
    doSave();
    return undefined;
  }

  function doCancel() {
    if (!ed || ed.busy) return;
    const wasLocked = ed.locked;
    if (wasLocked) {
      sender.discardAll();
      notify('Discarded. If that change had already reached the server, Refresh will show it.');
    }
    ed = null;
    begin();
    closeIn(true);
    paint();
  }

  function useMine() {
    if (!ed || ed.conflict?.kind !== 'cell') return;
    ed.conflict = null;
    ed.baseSeq = getHeadSeq(); // they have now seen the other person's version and chose to replace it
    ed.message = '';
    doSave();
  }

  box.addEventListener('input', () => {
    if (!ed) return;
    ed.draft = norm(box.value);
    ed.message = '';
    ed.pointOff = false;
    point = null;
    paint();
  });
  box.addEventListener('focus', () => {
    lastFocus = 'bar';
    pointUi();
  });
  // moving the caret changes whether a click would point
  for (const type of ['keyup', 'click', 'select']) box.addEventListener(type, () => pointUi());
  // The box over the cell: wired once, when the screen has created it.
  let wired = false;
  function wireInCell() {
    const ic = getInCell();
    if (wired || !ic) return;
    wired = true;
    ic.el.addEventListener('input', () => {
      if (!ed) return;
      ed.draft = norm(ic.el.value);
      ed.message = '';
      ed.pointOff = false;
      point = null;
      paint();
    });
    ic.el.addEventListener('focus', () => {
      lastFocus = 'cell';
      pointUi();
    });
    for (const type of ['keyup', 'click', 'select']) ic.el.addEventListener(type, () => pointUi());
    ic.el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      if (e.key === 'F4' && plain) {
        if (cycleRef()) e.preventDefault();
      } else if (arrow && plain && pointArrow(arrow[0], arrow[1], e.shiftKey)) {
        e.preventDefault(); // pointing: the arrow moves the reference, not the caret or the selection
      } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        commitAndMove('down');
      } else if (e.key === 'Tab' && plain) {
        e.preventDefault();
        commitAndMove(e.shiftKey ? 'left' : 'right');
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && plain && !e.shiftKey) {
        e.preventDefault();
        commitAndMove(e.key === 'ArrowDown' ? 'down' : 'up');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        doCancel();
      }
    });
  }
  box.addEventListener('keydown', (e) => {
    const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (e.key === 'F4' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (cycleRef()) e.preventDefault();
    } else if (arrow && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && pointArrow(arrow[0], arrow[1], e.shiftKey)) {
      e.preventDefault();
    } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      commitAndMove('down');
    } else if (e.key === 'Escape' && ed && ed.editable) {
      e.preventDefault();
      doCancel();
    }
    return undefined;
  });
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-edit]');
    if (!b) return;
    if (b.dataset.edit === 'save') doSave();
    else if (b.dataset.edit === 'cancel') doCancel();
    else if (b.dataset.edit === 'use-mine') useMine();
    else if (b.dataset.edit === 'keep-theirs') doCancel();
    else if (b.dataset.edit === 'stop-point') {
      // a way out on a phone: taps move the selection again (and save what was typed) until the person types something
      if (ed) ed.pointOff = true;
      pointUi();
      surfaceEl()?.focus({ preventScroll: true });
    }
  });

  paint();
  return {
    select,
    hasUnsaved: unsaved,
    canCommit,
    commit: () => (canCommit() ? doSave() : Promise.resolve(false)),
    // startInCell(text?) edits in the cell; focus() puts the cursor in the bar.
    startInCell: (text) => {
      wireInCell();
      return startInCell(text);
    },
    clear: clearCell,
    focus: focusBox,
    // point mode: pointing() -> would a click on a cell put its reference in the formula now? pointTo({ row, col }, extend) does it.
    pointing: () => slotNow() !== null,
    pointTo,
    where: () => cell?.label ?? '',
    cell: () => (cell ? { ...cell } : null),
  };
}
