import { describe, expect, it } from 'vitest';
import { captureInverse, createStacks, MAX_STEPS, settle, undoOps } from '../../js/modules/workspace/domain/history.js';
import { applyOps, buildOp, createWorkbook, findSheet, liveSheets } from '../../js/modules/workspace/domain/spreadsheet.js';

const S1 = '0a000000-0000-4000-8000-0000000000f1';
const S2 = '0a000000-0000-4000-8000-0000000000f2';

function make() {
  const wb = createWorkbook();
  applyOps(wb, [buildOp('add_sheet', { sheet_id: S1, name: 'One' }), buildOp('add_sheet', { sheet_id: S2, name: 'Two' })]);
  applyOps(wb, [
    buildOp('set_styles', { sheet_id: S1, styles: [{ style_id: 1, style: { weight: 'bold' } }] }),
    buildOp('set_cells', {
      sheet_id: S1,
      base_seq: wb.head_seq,
      cells: [
        { r: 1, c: 1, value: 'a' },
        { r: 1, c: 2, value: 5, style_id: 1 },
        { r: 2, c: 1, formula: '=B1*2' },
      ],
    }),
  ]);
  return wb;
}
const cell = (wb, r, c, id = S1) => findSheet(wb, id).cells.get(`${r}:${c}`);
const shown = (wb, r, c) => {
  const x = cell(wb, r, c);
  return x ? { value: x.value, formula: x.formula, style_id: x.style_id } : null;
};

// Sends `ops` the way the screen does: capture, apply, settle into an entry.
function doChange(wb, ops) {
  const cap = captureInverse(wb, ops);
  expect(cap.ok).toBe(true);
  const { results } = applyOps(wb, ops);
  const entry = settle(cap, new Map(results.map((r) => [r.operation_id, r])));
  return { entry, results };
}
const edit = (wb, cells) => buildOp('set_cells', { sheet_id: S1, base_seq: wb.head_seq, cells });

describe('undo of cell changes', () => {
  it('puts back the old value, formula and format of every cell, and empties cells that were empty', () => {
    const wb = make();
    const { entry } = doChange(wb, [
      edit(wb, [
        { r: 1, c: 1, value: 'z' },
        { r: 1, c: 2, value: 9 },
        { r: 3, c: 3, value: 'new' },
        { r: 2, c: 1, value: 4 },
      ]),
    ]);
    expect(entry.label).toBe('a change to 4 cells');
    const { results } = applyOps(wb, undoOps(entry));
    expect(results.every((r) => r.status === 'applied')).toBe(true);
    expect(shown(wb, 1, 1)).toEqual({ value: 'a', formula: null, style_id: null });
    expect(shown(wb, 1, 2)).toEqual({ value: 5, formula: null, style_id: 1 });
    expect(shown(wb, 2, 1)).toEqual({ value: null, formula: '=B1*2', style_id: null });
    expect(shown(wb, 3, 3)).toEqual({ value: null, formula: null, style_id: null });
  });

  it('redo is the undo of the undo, and goes back and forth', () => {
    const wb = make();
    const { entry } = doChange(wb, [edit(wb, [{ r: 1, c: 1, value: 'z' }])]);
    const undoing = undoOps(entry);
    const { entry: redoEntry } = doChange(wb, undoing);
    expect(shown(wb, 1, 1).value).toBe('a');
    doChange(wb, undoOps(redoEntry));
    expect(shown(wb, 1, 1).value).toBe('z');
  });

  it('two changes to the same cell undo one after the other (a later write of your own is not a conflict)', () => {
    const wb = make();
    const first = doChange(wb, [edit(wb, [{ r: 1, c: 1, value: 'one' }])]).entry;
    const second = doChange(wb, [edit(wb, [{ r: 1, c: 1, value: 'two' }])]).entry;
    // undoing the second writes at its own seq; the first entry's base must be moved on, as the screen does by undoing in order
    const u2 = doChange(wb, undoOps(second));
    expect(shown(wb, 1, 1).value).toBe('one');
    expect(u2.results[0].status).toBe('applied');
    const u1 = doChange(
      wb,
      undoOps({ ...first, steps: first.steps.map((s) => ({ ...s, cells: s.cells.map((c) => ({ ...c, base: u2.results[0].seq })) })) }),
    );
    expect(u1.results[0].status).toBe('applied');
    expect(shown(wb, 1, 1).value).toBe('a');
  });

  it('a cell somebody else changed afterwards is NOT overwritten: it is refused as a conflict and left as it is', () => {
    const wb = make();
    const { entry } = doChange(wb, [
      edit(wb, [
        { r: 1, c: 1, value: 'mine' },
        { r: 1, c: 2, value: 77 },
      ]),
    ]);
    applyOps(wb, [buildOp('set_cells', { sheet_id: S1, base_seq: wb.head_seq, cells: [{ r: 1, c: 1, value: 'theirs' }] })]);
    const { results } = applyOps(wb, undoOps(entry));
    expect(results[0].status).toBe('conflict');
    expect(results[0].applied_cells).toBe(1);
    expect(results[0].conflicts).toEqual([expect.objectContaining({ r: 1, c: 1, kind: 'cell' })]);
    expect(shown(wb, 1, 1).value).toBe('theirs'); // theirs stays
    expect(shown(wb, 1, 2)).toEqual({ value: 5, formula: null, style_id: 1 }); // the other cell was undone
  });

  it('only the cells really written are kept: a cell that conflicted when changed is not in the entry', () => {
    const wb = make();
    const stale = wb.head_seq;
    applyOps(wb, [buildOp('set_cells', { sheet_id: S1, base_seq: wb.head_seq, cells: [{ r: 1, c: 1, value: 'theirs' }] })]);
    const op = buildOp('set_cells', {
      sheet_id: S1,
      base_seq: stale,
      cells: [
        { r: 1, c: 1, value: 'mine' },
        { r: 5, c: 5, value: 'ok' },
      ],
    });
    const { entry, results } = doChange(wb, [op]);
    expect(results[0].status).toBe('conflict');
    expect(entry.steps[0].cells.map((c) => `${c.r}:${c.c}`)).toEqual(['5:5']);
    expect(entry.label).toBe('a change to 2 cells');
  });

  it('a change that wrote nothing makes no entry', () => {
    const wb = make();
    const stale = wb.head_seq;
    applyOps(wb, [buildOp('set_cells', { sheet_id: S1, base_seq: wb.head_seq, cells: [{ r: 1, c: 1, value: 'theirs' }] })]);
    const { entry } = doChange(wb, [buildOp('set_cells', { sheet_id: S1, base_seq: stale, cells: [{ r: 1, c: 1, value: 'mine' }] })]);
    expect(entry).toBeNull();
  });

  it('a formula undone after rows or columns changed is refused (it would point at the wrong cells)', () => {
    const wb = make();
    const { entry } = doChange(wb, [edit(wb, [{ r: 2, c: 1, formula: '=B1*3' }])]);
    applyOps(wb, [buildOp('insert_rows', { sheet_id: S1, after: 1, ids: [1001], base_seq: wb.head_seq })]);
    const { results } = applyOps(wb, undoOps(entry));
    expect(results[0].status).toBe('conflict');
    expect(results[0].conflicts[0].kind).toBe('structure');
  });

  it('one entry for a batch of several cell operations undoes them all, last first', () => {
    const wb = make();
    const { entry } = doChange(wb, [
      edit(wb, [{ r: 1, c: 1, value: 'x' }]),
      edit(wb, [
        { r: 1, c: 1, value: 'y' },
        { r: 4, c: 4, value: 1 },
      ]),
    ]);
    expect(entry.steps).toHaveLength(2);
    doChange(wb, undoOps(entry));
    expect(shown(wb, 1, 1).value).toBe('a');
    expect(shown(wb, 4, 4)).toEqual({ value: null, formula: null, style_id: null });
  });

  it('splits a big undo into operations of at most 2,000 cells', () => {
    const wb = make();
    const cells = Array.from({ length: 4500 }, (_, i) => ({ r: 1 + (i % 90), c: 1 + (Math.floor(i / 90) % 26), value: i }));
    const unique = [...new Map(cells.map((c) => [`${c.r}:${c.c}`, c])).values()];
    const { entry } = doChange(wb, [edit(wb, unique.slice(0, 2000)), edit(wb, unique.slice(2000))]);
    const ops = undoOps(entry);
    expect(ops.every((o) => o.payload.cells.length <= 2000)).toBe(true);
  });
});

describe('undo of sheet-level changes', () => {
  it('resize: puts back the old sizes, and removes a size that was not set before', () => {
    const wb = make();
    doChange(wb, [buildOp('resize', { sheet_id: S1, rows: { 1: 60 }, cols: { 1: 120 } })]);
    const { entry } = doChange(wb, [buildOp('resize', { sheet_id: S1, rows: { 1: 90, 2: 70 }, cols: { 1: null } })]);
    expect(entry.label).toBe('a resize');
    doChange(wb, undoOps(entry));
    const sh = findSheet(wb, S1);
    expect(sh.row_sizes).toEqual({ 1: 60 });
    expect(sh.col_sizes).toEqual({ 1: 120 });
  });
  it('freeze', () => {
    const wb = make();
    const { entry } = doChange(wb, [buildOp('set_freeze', { sheet_id: S1, frozen_rows: 2, frozen_cols: 1 })]);
    expect(findSheet(wb, S1).frozen_rows).toBe(2);
    doChange(wb, undoOps(entry));
    expect(findSheet(wb, S1)).toMatchObject({ frozen_rows: 0, frozen_cols: 0 });
  });
  it('rename a sheet', () => {
    const wb = make();
    const { entry } = doChange(wb, [buildOp('rename_sheet', { sheet_id: S1, name: 'Renamed' })]);
    doChange(wb, undoOps(entry));
    expect(findSheet(wb, S1).name).toBe('One');
  });
  it('add a sheet (undo removes it), move a sheet', () => {
    const wb = make();
    const S3 = '0a000000-0000-4000-8000-0000000000f3';
    const added = doChange(wb, [buildOp('add_sheet', { sheet_id: S3, name: 'Three' })]).entry;
    expect(liveSheets(wb)).toHaveLength(3);
    applyOps(wb, undoOps(added)); // removing a sheet is not recorded for redo (it needs a way to bring a sheet back)
    expect(liveSheets(wb).map((s) => s.name)).toEqual(['One', 'Two']);
    const moved = doChange(wb, [buildOp('reorder_sheets', { order: [S2, S1] })]).entry;
    expect(liveSheets(wb).map((s) => s.name)).toEqual(['Two', 'One']);
    doChange(wb, undoOps(moved));
    expect(liveSheets(wb).map((s) => s.name)).toEqual(['One', 'Two']);
  });
  it('a new format alone has nothing to undo (formats nothing uses are harmless)', () => {
    const wb = make();
    const { entry } = doChange(wb, [buildOp('set_styles', { sheet_id: S1, styles: [{ style_id: 2, style: { italic: true } }] })]);
    expect(entry).toBeNull();
  });
});

describe('what cannot be undone yet', () => {
  it.each([
    ['insert_rows', { sheet_id: S1, after: 0, ids: [2001] }],
    ['delete_rows', { sheet_id: S1, ids: [1] }],
    ['insert_cols', { sheet_id: S1, after: 0, ids: [2001] }],
    ['delete_cols', { sheet_id: S1, ids: [1] }],
    ['delete_sheet', { sheet_id: S2 }],
  ])('%s is a barrier with a reason in words', (type, payload) => {
    const out = captureInverse(make(), [{ operation_id: 'x', operation_type: type, payload }]);
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/cannot be undone yet/);
  });
  it('an unknown kind of change is a barrier too', () => {
    expect(captureInverse(make(), [{ operation_id: 'x', operation_type: 'sort_range', payload: {} }]).ok).toBe(false);
  });
  it('a change to a sheet that is gone cannot be recorded', () => {
    const wb = make();
    const out = captureInverse(wb, [
      buildOp('set_cells', { sheet_id: '0a000000-0000-4000-8000-0000000000ff', base_seq: 0, cells: [{ r: 1, c: 1, value: 1 }] }),
    ]);
    expect(out.ok).toBe(false);
  });
});

describe('the stacks', () => {
  const entry = (n) => ({ label: `e${n}`, steps: [{ kind: 'cells', cells: [{}] }] });
  it('a new change empties redo; undo and redo move entries across', () => {
    const st = createStacks();
    st.push(entry(1));
    st.push(entry(2));
    const e = st.pop();
    st.push(e, { redo: true });
    expect(st.sizes()).toEqual({ undo: 1, redo: 1 });
    st.push(entry(3)); // a new change
    expect(st.sizes()).toEqual({ undo: 2, redo: 0 });
    st.push(entry(4), { redo: true });
    st.push(entry(5), { keepRedo: true }); // a redo keeps what is left to redo
    expect(st.sizes()).toEqual({ undo: 3, redo: 1 });
  });
  it('putBack returns an entry that never left; clear empties both', () => {
    const st = createStacks();
    st.push(entry(1));
    const e = st.pop();
    expect(st.canUndo()).toBe(false);
    st.putBack(e);
    expect(st.canUndo()).toBe(true);
    st.clear();
    expect(st.sizes()).toEqual({ undo: 0, redo: 0 });
  });
  it(`keeps at most ${MAX_STEPS} steps, dropping the oldest`, () => {
    const st = createStacks();
    for (let i = 0; i < MAX_STEPS + 5; i += 1) st.push(entry(i));
    expect(st.sizes().undo).toBe(MAX_STEPS);
    expect(st.peek().label).toBe(`e${MAX_STEPS + 4}`);
  });
  it('an empty stack pops null', () => {
    expect(createStacks().pop()).toBeNull();
    expect(createStacks().pop(true)).toBeNull();
  });
});

describe('rebase: older entries follow when a newer one is undone', () => {
  const cellEntry = (base, prev) => ({
    label: 'x',
    steps: [{ kind: 'cells', sheetId: S1, cells: [{ r: 1, c: 1, value: 1, formula: null, style_id: null, base, prev }] }],
  });
  const baseOf = (e) => e.steps[0].cells[0].base;
  it('moves only the entries whose own write was the one just reversed, on that cell and sheet', () => {
    const st = createStacks();
    const older = cellEntry(5, 0);
    const other = cellEntry(9, 0); // somebody else's seq: a different write of the cell
    st.push(older);
    st.push(other);
    st.rebase(S1, 1, 1, 5, 12);
    expect(baseOf(older)).toBe(12);
    expect(baseOf(other)).toBe(9);
    st.rebase(S2, 1, 1, 12, 20); // another sheet: untouched
    st.rebase(S1, 2, 2, 12, 20); // another cell: untouched
    expect(baseOf(older)).toBe(12);
  });
  it('reaches entries in the redo stack too', () => {
    const st = createStacks();
    const e = cellEntry(5, 0);
    st.push(e, { redo: true });
    st.rebase(S1, 1, 1, 5, 8);
    expect(baseOf(e)).toBe(8);
  });
  it('captured cells remember the seq the cell had before the change (prev), and keep it after settling', () => {
    const wb = make();
    const before = findSheet(wb, S1).cells.get('1:1').last_seq;
    const { entry } = doChange(wb, [
      edit(wb, [
        { r: 1, c: 1, value: 'z' },
        { r: 7, c: 7, value: 'n' },
      ]),
    ]);
    const byKey = Object.fromEntries(entry.steps[0].cells.map((c) => [`${c.r}:${c.c}`, c]));
    expect(byKey['1:1'].prev).toBe(before);
    expect(byKey['7:7'].prev).toBe(0);
    expect(byKey['1:1'].base).toBeGreaterThan(before);
  });
});
