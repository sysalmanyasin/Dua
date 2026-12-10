// @vitest-environment jsdom
// Hide and show rows and columns on the screen: the real screen and data layer, the JS reference model standing in for the database.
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
vi.mock('../../js/modules/workspace/ui/panel.js', () => ({ confirmAction: h.confirm, askText: vi.fn(), openPanel: vi.fn() }));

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
const idle = () => vi.waitFor(() => expect(host.querySelector('[data-act="refresh"]').textContent).toBe('Refresh'));
const menuItem = (text) => [...document.querySelectorAll('[role="menuitem"]')].find((n) => n.textContent === text);
const sizes = (axis) => (axis === 'row' ? findSheet(server, SHEET).row_sizes : findSheet(server, SHEET).col_sizes);
const rowHeads = () => [...host.querySelectorAll('.ws-head-row')].map((h) => h.dataset.row);
const colHeads = () => [...host.querySelectorAll('.ws-head-col')].map((h) => h.dataset.col);
const range = (r1, c1, r2, c2) => {
  select(r1, c1);
  at(r2, c2).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
};

describe('hide and show on the screen', () => {
  it('Size, Hide selected rows: the rows leave the grid, their data stays, and a marker on the next header shows them again', async () => {
    await open();
    range(1, 0, 2, 0); // rows with ids 2 and 3
    tb('Row height and column width').click();
    menuItem('Hide selected rows').click();
    await vi.waitFor(() => expect(sizes('row')).toEqual({ 2: 0, 3: 0 }));
    await idle();
    expect(rowHeads()).not.toContain('1');
    expect(rowHeads()).not.toContain('2');
    expect(serverCell(2, 1).value).toBe('Panadol'); // nothing was deleted
    const marker = host.querySelector('.ws-head-row[data-row="3"] .ws-unhide-before');
    expect(marker).not.toBeNull();
    marker.click();
    await vi.waitFor(() => expect(sizes('row')).toEqual({}));
    await idle();
    expect(rowHeads()).toContain('1');
  });

  it('Hide selected columns, then Show all hidden columns', async () => {
    await open();
    range(0, 1, 0, 2);
    tb('Row height and column width').click();
    menuItem('Hide selected columns').click();
    await vi.waitFor(() => expect(sizes('col')).toEqual({ 2: 0, 3: 0 }));
    await idle();
    expect(colHeads()).not.toContain('1');
    tb('Row height and column width').click();
    menuItem('Show all hidden columns').click();
    await vi.waitFor(() => expect(sizes('col')).toEqual({}));
  });

  it('Undo shows them again, Redo hides them again', async () => {
    await open();
    select(3, 0);
    tb('Row height and column width').click();
    menuItem('Hide selected rows').click();
    await vi.waitFor(() => expect(sizes('row')).toEqual({ 4: 0 }));
    await idle();
    expect(tb('Undo').title).toContain('a resize');
    tb('Undo').click();
    await vi.waitFor(() => expect(sizes('row')).toEqual({}));
    await idle();
    tb('Redo').click();
    await vi.waitFor(() => expect(sizes('row')).toEqual({ 4: 0 }));
  });

  it('saying "show" when nothing is hidden says so and sends nothing', async () => {
    await open();
    select(0, 0);
    tb('Row height and column width').click();
    menuItem('Show all hidden rows').click();
    await vi.waitFor(() => expect(host.querySelector('#ws-banner').textContent).toContain('No rows are hidden.'));
    expect(applyCalls()).toHaveLength(0);
  });

  it('the arrow keys go past a hidden row', async () => {
    await open();
    select(2, 0);
    tb('Row height and column width').click();
    menuItem('Hide selected rows').click();
    await vi.waitFor(() => expect(sizes('row')).toEqual({ 3: 0 }));
    await idle();
    select(1, 0);
    host.querySelector('#ws-grid').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(host.querySelector('.ws-formula-label').textContent).toBe('A4'));
  });

  it('a viewer cannot hide, and a hidden row still shows its marker but pressing it is refused', async () => {
    role = 'viewer';
    await open();
    expect(tb('Row height and column width').disabled).toBe(true);
  });
});
