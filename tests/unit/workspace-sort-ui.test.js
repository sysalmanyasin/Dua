// @vitest-environment jsdom
// Sort on the screen: the real screen and data layer, the JS reference model standing in for the database.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [], handler: null, styleRows: () => [], confirm: vi.fn() }));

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
const applyCalls = () => h.calls.filter(([n]) => n === 'workspace_apply_ops');
const settle = () => new Promise((r) => setTimeout(r, 0));

function select(row, col) {
  at(row, col).click();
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
const notice = () => host.querySelector('#ws-banner').textContent;
const idle = () => vi.waitFor(() => expect(host.querySelector('[data-act="refresh"]').textContent).toBe('Refresh'));
const menuItem = (text) => [...document.querySelectorAll('[role="menuitem"]')].find((n) => n.textContent === text);
const text = (r, c) => serverCell(r, c)?.value ?? null;
const column = (c, rows) => rows.map((r) => text(r, c));
const put = (rows) => rows.forEach(([r, c, v]) => otherEdit(r, c, v));
// a small table in C1:D5: Fruit/Qty on top
const table = () =>
  put([
    [1, 3, 'Fruit'],
    [1, 4, 'Qty'],
    [2, 3, 'pear'],
    [2, 4, 4],
    [3, 3, 'apple'],
    [3, 4, 1],
    [4, 3, 'fig'],
    [4, 4, 3],
    [5, 3, 'banana'],
    [5, 4, 2],
  ]);
const range = (r1, c1, r2, c2) => {
  select(r1, c1);
  at(r2, c2).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
};
const sortMenu = (item) => {
  tb('Sort').click();
  menuItem(item).click();
};

describe('Sort on the screen', () => {
  it('Sort A to Z: the cursor sits in the column, the data around it is found, the header stays, whole rows move', async () => {
    table();
    await open();
    range(0, 2, 4, 3); // C1:D5
    sortMenu('Sort A to Z by this column');
    await vi.waitFor(() => expect(column(3, [2, 3, 4, 5])).toEqual(['apple', 'banana', 'fig', 'pear']));
    expect(column(4, [1, 2, 3, 4, 5])).toEqual(['Qty', 1, 2, 3, 4]);
    expect(text(1, 3)).toBe('Fruit');
    await vi.waitFor(() => expect(notice()).toContain('Sorted 4 rows.'));
  });

  it('Sort Z to A', async () => {
    table();
    await open();
    range(1, 3, 4, 3); // D2:D5, the numbers only
    sortMenu('Sort Z to A by this column');
    await vi.waitFor(() => expect(column(4, [2, 3, 4, 5])).toEqual([4, 3, 2, 1]));
    expect(column(3, [2, 3, 4, 5])).toEqual(['pear', 'apple', 'fig', 'banana']); // only the selected column moved
  });

  it('a block that is selected is sorted by its first column, and only that block', async () => {
    table();
    await open();
    select(1, 2);
    at(3, 3).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); // C2:D4
    sortMenu('Sort A to Z by this column');
    await vi.waitFor(() => expect(column(3, [2, 3, 4])).toEqual(['apple', 'fig', 'pear']));
    expect(text(5, 3)).toBe('banana'); // outside the selection: untouched
  });

  it('rows that are already in order say so and send nothing', async () => {
    table();
    await open();
    range(0, 2, 4, 3);
    sortMenu('Sort A to Z by this column');
    await vi.waitFor(() => expect(notice()).toContain('Sorted 4 rows.'));
    await idle();
    const sent = applyCalls().length;
    sortMenu('Sort A to Z by this column');
    await vi.waitFor(() => expect(notice()).toContain('Already in that order.'));
    expect(applyCalls()).toHaveLength(sent);
  });

  it('Undo puts the old order back in one step, and Redo sorts again', async () => {
    table();
    await open();
    range(0, 2, 4, 3);
    sortMenu('Sort A to Z by this column');
    await vi.waitFor(() => expect(text(2, 3)).toBe('apple'));
    await idle();
    expect(tb('Undo').title).toContain('a sort');
    tb('Undo').click();
    await vi.waitFor(() => expect(column(3, [2, 3, 4, 5])).toEqual(['pear', 'apple', 'fig', 'banana']));
    expect(column(4, [2, 3, 4, 5])).toEqual([4, 1, 3, 2]);
    await idle();
    tb('Redo').click();
    await vi.waitFor(() => expect(text(2, 3)).toBe('apple'));
  });

  it('if somebody changed a cell after this screen last looked, nothing is sorted, and it says so', async () => {
    table();
    await open();
    otherEdit(3, 3, 'theirs'); // changed on the server after this screen loaded
    range(0, 2, 4, 3);
    sortMenu('Sort A to Z by this column');
    await vi.waitFor(() => expect(notice()).toContain('Nothing was sorted.'));
    expect(column(3, [2, 4, 5])).toEqual(['pear', 'fig', 'banana']);
    expect(text(3, 3)).toBe('theirs');
  });

  it('Sort range… offers the columns by their header text, sorts by a column and a tie-breaker, and keeps the header', async () => {
    put([
      [1, 3, 'Fruit'],
      [1, 4, 'Qty'],
      [2, 3, 'pear'],
      [2, 4, 2],
      [3, 3, 'apple'],
      [3, 4, 2],
      [4, 3, 'fig'],
      [4, 4, 1],
    ]);
    await open();
    range(0, 2, 3, 3);
    sortMenu('Sort range…');
    const dialog = document.querySelector('.ws-panel');
    const options = [...dialog.querySelectorAll('select[aria-label="Sort by column"] option')].map((o) => o.textContent);
    expect(options).toEqual(['Column C (Fruit)', 'Column D (Qty)']);
    const first = dialog.querySelector('select[aria-label="Sort by column"]');
    first.value = '3';
    first.dispatchEvent(new Event('change', { bubbles: true }));
    const second = dialog.querySelector('select[aria-label="Then by column 1"]');
    second.value = '2';
    second.dispatchEvent(new Event('change', { bubbles: true }));
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Sort').click();
    await vi.waitFor(() => expect(column(4, [2, 3, 4])).toEqual([1, 2, 2]));
    expect(column(3, [2, 3, 4])).toEqual(['fig', 'apple', 'pear']);
  });

  it('the dialog refuses the same column twice, and Cancel changes nothing', async () => {
    table();
    await open();
    range(0, 2, 4, 3);
    sortMenu('Sort range…');
    const dialog = document.querySelector('.ws-panel');
    const second = dialog.querySelector('select[aria-label="Then by column 1"]');
    second.value = '2';
    second.dispatchEvent(new Event('change', { bubbles: true }));
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Sort').click();
    expect(dialog.querySelector('.note-error').textContent).toBe('Each column can be used once.');
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click();
    await settle();
    expect(applyCalls()).toHaveLength(0);
    expect(column(3, [2, 3, 4, 5])).toEqual(['pear', 'apple', 'fig', 'banana']);
  });

  it('a viewer cannot sort', async () => {
    role = 'viewer';
    table();
    await open();
    expect(tb('Sort').disabled).toBe(true);
  });
});
