// @vitest-environment jsdom
// Undo and redo on the screen (feature 2): the real screen and data layer, the JS reference model standing in for the database.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [], handler: null, styleRows: () => [], confirm: vi.fn(), ask: vi.fn() }));

vi.mock('../../js/core/supabase.js', () => ({
  db: () => ({
    rpc: (name, args) => {
      h.calls.push([name, JSON.parse(JSON.stringify(args))]);
      try {
        const data = h.handler(name, args);
        return Promise.resolve({ data: data === undefined ? null : JSON.parse(JSON.stringify(data)), error: null });
      } catch (error) {
        return Promise.resolve({ data: null, error });
      }
    },
    from: () => {
      const q = { filters: {} };
      q.select = () => q;
      q.eq = (k, v) => ((q.filters[k] = v), q);
      q.order = () => q;
      q.then = (res, rej) => Promise.resolve({ data: JSON.parse(JSON.stringify(h.styleRows(q.filters))), error: null }).then(res, rej);
      return q;
    },
  }),
}));
vi.mock('../../js/modules/workspace/ui/panel.js', () => ({ confirmAction: h.confirm, askText: h.ask, openPanel: vi.fn() }));

import { OPEN_KEY } from '../../js/modules/workspace/domain/documents.js';
import {
  applyOps,
  buildOp,
  CallRefused,
  createWorkbook,
  findSheet,
  liveSheets,
  pull as modelPull,
} from '../../js/modules/workspace/domain/spreadsheet.js';
import { mount } from '../../js/modules/workspace/ui/sheet.js';

const DOC = '0a000000-0000-4000-8000-00000000000d';
const SHEET = '0a000000-0000-4000-8000-0000000000e1';
const VIEW = { width: 400, height: 300 };
const filled = (x) => x.value !== null || x.formula !== null || x.style_id !== null;

let server;
let role;
let archived;
let fail; // rpc name -> errors thrown before the call does anything
let afterCall; // rpc name -> function run after the server applied the call (to lose the reply)
let override; // rpc name -> function returning a canned answer

function serve() {
  h.styleRows = (f) => {
    const s = server.sheets.find((x) => x.id === f.sheet_id);
    return [...(s?.styles.entries() ?? [])].map(([style_id, style]) => ({ style_id, style }));
  };
  h.handler = (name, args) => {
    if (fail[name]?.length) throw fail[name].shift();
    if (override[name]) return override[name](args);
    let out;
    if (name === 'workspace_workbook_open') {
      out = {
        id: DOC,
        title: 'Stock take',
        role,
        archived,
        head_version: server.head_seq,
        history_visible_to_viewers: false,
        sheets: liveSheets(server).map((s) => ({
          id: s.id,
          name: s.name,
          position: s.position,
          row_order: s.row_order,
          col_order: s.col_order,
          row_sizes: s.row_sizes,
          col_sizes: s.col_sizes,
          frozen_rows: s.frozen_rows,
          frozen_cols: s.frozen_cols,
        })),
      };
    } else if (name === 'workspace_load_sheet') {
      const s = server.sheets.find((x) => x.id === args.p_sheet);
      out = [...s.cells.values()]
        .filter(filled)
        .sort((a, b) => a.r - b.r || a.c - b.c)
        .filter((x) => args.p_after_row === null || x.r > args.p_after_row || (x.r === args.p_after_row && x.c > args.p_after_col))
        .slice(0, args.p_limit)
        .map((x) => ({ row_id: x.r, col_id: x.c, value: x.value, formula: x.formula, style_id: x.style_id, last_seq: x.last_seq }));
    } else if (name === 'workspace_pull') {
      out = modelPull(server, args.p_since, args.p_limit);
    } else if (name === 'workspace_apply_ops') {
      try {
        out = applyOps(server, args.p_ops, { deviceId: args.p_device });
      } catch (e) {
        if (e instanceof CallRefused) throw { code: 'WS001', message: e.message };
        throw e;
      }
    } else {
      throw new Error(`unexpected call ${name}`);
    }
    afterCall[name]?.(args, out);
    return out;
  };
}

function seed() {
  const wb = createWorkbook();
  applyOps(wb, [
    buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' }),
    buildOp('set_styles', { sheet_id: SHEET, styles: [{ style_id: 1, style: { weight: 'bold', bg: '#ffeecc' } }] }),
  ]);
  applyOps(wb, [
    buildOp('set_cells', {
      sheet_id: SHEET,
      base_seq: wb.head_seq,
      cells: [
        { r: 1, c: 1, value: 'Item', style_id: 1 },
        { r: 2, c: 1, value: 'Panadol' },
        { r: 2, c: 2, value: 1500 },
        { r: 3, c: 1, value: '42' },
        { r: 4, c: 1, value: 'a\nb' },
        { r: 5, c: 1, formula: '=B2*2' },
        { r: 6, c: 1, value: 1e21 },
      ],
    }),
  ]);
  return wb;
}

const serverCell = (r, c) => findSheet(server, SHEET).cells.get(`${r}:${c}`);
const otherEdit = (r, c, value) =>
  applyOps(server, [buildOp('set_cells', { sheet_id: SHEET, base_seq: server.head_seq, cells: [{ r, c, value }] })]);

let host;
const at = (row, col) => host.querySelector(`.ws-cell[data-row="${row}"][data-col="${col}"]`);
const box = () => host.querySelector('.ws-edit-input');
const btn = (name) => host.querySelector(`[data-edit="${name}"]`);
const applyCalls = () => h.calls.filter(([n]) => n === 'workspace_apply_ops');
const settle = () => new Promise((r) => setTimeout(r, 0));

function select(row, col) {
  at(row, col).click();
}
function type(text) {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
}
async function open() {
  sessionStorage.setItem(OPEN_KEY, DOC);
  await mount(host, { measure: () => VIEW });
  await vi.waitFor(() => expect(at(0, 0)).not.toBeNull());
}

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  sessionStorage.clear();
  h.calls = [];
  h.confirm.mockReset();
  server = seed();
  role = 'owner';
  archived = false;
  fail = {};
  afterCall = {};
  override = {};
  serve();
  location.hash = '#/workspace/sheet';
  await settle(); // let jsdom's hash change report pass before anything is mounted
});
afterEach(() => {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  host.remove();
});

const tb = (label) => host.querySelector(`.ws-toolbar [aria-label="${label}"]`);
const tabEl = () => host.querySelector('.ws-tab');
const notice = () => host.querySelector('#ws-banner').textContent;
const cellText = (r, c) => serverCell(r, c)?.value ?? null;
const idle = () => vi.waitFor(() => expect(host.querySelector('[data-act="refresh"]').textContent).toBe('Refresh'));
const grid = () => host.querySelector('#ws-grid');
const key = (k, extra = {}) => grid().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
async function edit(row, col, text) {
  select(row, col);
  type(text);
  btn('save').click();
  await vi.waitFor(() => expect(btn('save').closest('.ws-edit-actions').hidden).toBe(true));
  await settle();
}

describe('undo and redo on the screen', () => {
  it('Undo and Redo buttons start greyed out, light up after a change, and say what they would do', async () => {
    await open();
    expect(tb('Undo').disabled).toBe(true);
    expect(tb('Redo').disabled).toBe(true);
    await edit(1, 1, '99');
    expect(tb('Undo').disabled).toBe(false);
    expect(tb('Undo').title).toContain('a cell change');
    expect(tb('Redo').disabled).toBe(true);
  });

  it('undo puts the old value back, redo puts the new one back again', async () => {
    await open();
    await edit(1, 1, '99'); // B2 was 1500
    expect(cellText(2, 2)).toBe(99);
    tb('Undo').click();
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(1500));
    await vi.waitFor(() => expect(notice()).toContain('Undid a cell change.'));
    expect(tb('Redo').disabled).toBe(false);
    tb('Redo').click();
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(99));
    await vi.waitFor(() => expect(notice()).toContain('Redid a cell change.'));
  });

  it('Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z work from the grid', async () => {
    await open();
    await edit(1, 1, '99');
    key('z', { ctrlKey: true });
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(1500));
    await idle();
    key('y', { ctrlKey: true });
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(99));
    await idle();
    key('z', { metaKey: true });
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(1500));
    await idle();
    key('z', { metaKey: true, shiftKey: true });
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(99));
  });

  it('several changes to one cell undo one at a time, newest first, and redo in order', async () => {
    await open();
    await edit(1, 1, '10');
    await edit(1, 1, '20');
    await edit(1, 1, '30');
    for (const want of [20, 10, 1500]) {
      tb('Undo').click();
      await vi.waitFor(() => expect(cellText(2, 2)).toBe(want));
      await idle();
    }
    expect(tb('Undo').disabled).toBe(true);
    for (const want of [10, 20, 30]) {
      tb('Redo').click();
      await vi.waitFor(() => expect(cellText(2, 2)).toBe(want));
      await idle();
    }
  });

  it('a new change after an undo ends the redo', async () => {
    await open();
    await edit(1, 1, '10');
    tb('Undo').click();
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(1500));
    await settle();
    expect(tb('Redo').disabled).toBe(false);
    await edit(3, 1, 'other');
    expect(tb('Redo').disabled).toBe(true);
  });

  it('undoes a format (bold) change', async () => {
    await open();
    select(1, 0); // "Panadol"
    tb('Bold').click();
    await vi.waitFor(() => expect(serverCell(2, 1).style_id).not.toBeNull());
    await settle();
    tb('Undo').click();
    await vi.waitFor(() => expect(serverCell(2, 1).style_id ?? null).toBeNull());
  });

  it('undoes a paste of text from outside', async () => {
    await open();
    select(10, 0);
    const e = new Event('paste', { bubbles: true, cancelable: true });
    e.clipboardData = { getData: () => 'p\tq\nr\ts', setData: () => {} };
    grid().dispatchEvent(e);
    await vi.waitFor(() => expect(cellText(11, 1)).toBe('p'));
    await settle();
    await settle();
    expect(tb('Undo').title).toContain('4 cells');
    tb('Undo').click();
    await vi.waitFor(() => expect(cellText(11, 1)).toBeNull());
    expect(cellText(12, 2)).toBeNull();
  });

  it('a cell somebody else changed in the meantime is NOT overwritten, and the person is told', async () => {
    await open();
    await edit(1, 1, '99');
    await edit(3, 1, 'mine too');
    otherEdit(2, 2, 'theirs'); // somebody else writes B2 after this person did
    tb('Undo').click(); // undoes "mine too" (A4)
    await vi.waitFor(() => expect(cellText(4, 1)).toBe('a\nb'));
    await idle();
    await settle();
    tb('Undo').click(); // would undo B2
    await vi.waitFor(() => expect(notice()).toMatch(/someone else|another person|changed by/i));
    expect(cellText(2, 2)).toBe('theirs');
  });

  it('a viewer has no undo', async () => {
    role = 'viewer';
    await open();
    expect(tb('Undo').disabled).toBe(true);
    key('z', { ctrlKey: true });
    await settle();
    expect(applyCalls()).toHaveLength(0);
  });

  it('typing in the cell box leaves Ctrl+Z to the browser', async () => {
    await open();
    await edit(1, 1, '99');
    select(0, 1);
    const e = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
    box().dispatchEvent(e);
    await settle();
    expect(cellText(2, 2)).toBe(99);
  });

  it('Insert row can be undone: the row goes, and redo puts it back', async () => {
    await open();
    const rows = () => findSheet(server, SHEET).row_order.length;
    const before = rows();
    select(2, 0);
    tb('Insert').click();
    [...document.querySelectorAll('[role="menuitem"]')].find((n) => n.textContent === 'Row above').click();
    await vi.waitFor(() => expect(rows()).toBe(before + 1));
    await idle();
    expect(tb('Undo').title).toContain('inserting row');
    tb('Undo').click();
    await vi.waitFor(() => expect(rows()).toBe(before));
    await idle();
    tb('Redo').click();
    await vi.waitFor(() => expect(rows()).toBe(before + 1));
  });

  it('Delete row can be undone: the row and what was typed in it come back', async () => {
    await open();
    const rows = () => findSheet(server, SHEET).row_order.length;
    const before = rows();
    h.confirm.mockResolvedValue(true);
    select(1, 0); // the row with "Panadol"
    tb('Delete').click();
    [...document.querySelectorAll('[role="menuitem"]')].find((n) => /Delete row/.test(n.textContent)).click();
    await vi.waitFor(() => expect(rows()).toBe(before - 1));
    await idle();
    expect(cellText(2, 1)).toBeNull();
    tb('Undo').click();
    await vi.waitFor(() => expect(rows()).toBe(before));
    await vi.waitFor(() => expect(cellText(2, 1)).toBe('Panadol'));
  });

  it('before undoing a change of rows, columns or sheets the screen reads what is really there first', async () => {
    await open();
    h.confirm.mockResolvedValue(true);
    select(1, 0);
    tb('Delete').click();
    [...document.querySelectorAll('[role="menuitem"]')].find((n) => /Delete row/.test(n.textContent)).click();
    await vi.waitFor(() => expect(applyCalls()).toHaveLength(1));
    await idle();
    const mark = h.calls.length;
    tb('Undo').click();
    await vi.waitFor(() => expect(applyCalls()).toHaveLength(2));
    const after = h.calls.slice(mark).map(([n]) => n);
    expect(after.indexOf('workspace_pull')).toBeGreaterThanOrEqual(0);
    expect(after.indexOf('workspace_pull')).toBeLessThan(after.indexOf('workspace_apply_ops'));
  });

  it('Delete a sheet from its tab can be undone: the sheet comes back with its cells', async () => {
    await open();
    h.ask.mockResolvedValue('Extra');
    host.querySelector('#ws-add-sheet').click();
    await vi.waitFor(() => expect(host.querySelectorAll('.ws-tab').length).toBe(2), { timeout: 4000 });
    await idle();
    h.confirm.mockResolvedValue(true);
    const extra = [...host.querySelectorAll('.ws-tab')].find((t) => t.textContent === 'Extra');
    extra.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 500 }));
    document.querySelector('[data-tab-act="delete"]').click();
    await vi.waitFor(() => expect(host.querySelectorAll('.ws-tab').length).toBe(1), { timeout: 4000 });
    await idle();
    expect(tb('Undo').title).toContain('deleting a sheet');
    tb('Undo').click();
    await vi.waitFor(() => expect(host.querySelectorAll('.ws-tab').length).toBe(2), { timeout: 4000 });
    expect([...host.querySelectorAll('.ws-tab')].map((t) => t.textContent)).toContain('Extra');
  });

  it('an undo that is blocked (a sheet change is still waiting to be sent) is kept for later, not lost', async () => {
    await open();
    await edit(1, 1, '99');
    fail.workspace_apply_ops = [{ message: 'TypeError: Failed to fetch' }];
    tabEl().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    host.querySelector('.ws-tab-input').value = 'Renamed';
    host.querySelector('.ws-tab-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(notice()).toContain('has not been sent yet'));
    const sent = applyCalls().length;
    tb('Undo').click();
    await settle();
    await settle();
    expect(notice()).not.toContain('Undid');
    expect(applyCalls().length).toBe(sent);
    expect(tb('Undo').disabled).toBe(false);
  });

  it('one undo reverses a paste that went out in several operations', async () => {
    await open();
    select(0, 0);
    const big = Array.from({ length: 100 }, (_, i) => Array.from({ length: 26 }, (_, j) => `${i}x${j}`).join('\t')).join('\n');
    const e = new Event('paste', { bubbles: true, cancelable: true });
    e.clipboardData = { getData: () => big, setData: () => {} };
    grid().dispatchEvent(e);
    await vi.waitFor(() => expect(cellText(100, 26)).toBe('99x25'), { timeout: 4000 });
    await idle();
    expect(applyCalls()[applyCalls().length - 1][1].p_ops.length).toBeGreaterThan(1);
    tb('Undo').click();
    await vi.waitFor(() => expect(cellText(100, 26)).toBeNull(), { timeout: 4000 });
    expect(cellText(1, 1)).toBe('Item'); // the original content came back
    await idle();
    expect(tb('Undo').disabled).toBe(true); // it was ONE step, not one per operation
    expect(tb('Redo').disabled).toBe(false);
  });

  it('adding a sheet can be undone, and that does not end the history of the cell changes before it', async () => {
    await open();
    await edit(1, 1, '99');
    h.ask.mockResolvedValue('Extra');
    host.querySelector('#ws-add-sheet').click();
    await vi.waitFor(() => expect(host.querySelectorAll('.ws-tab').length).toBe(2), { timeout: 4000 });
    await idle();
    tb('Undo').click(); // the new sheet goes
    await vi.waitFor(() => expect(host.querySelectorAll('.ws-tab').length).toBe(1), { timeout: 4000 });
    await idle();
    expect(tb('Undo').disabled).toBe(false); // the cell change is still undoable
    tb('Undo').click();
    await vi.waitFor(() => expect(cellText(2, 2)).toBe(1500));
  });
});
