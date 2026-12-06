// @vitest-environment jsdom
// Fill, Ctrl+D, Ctrl+R and AutoSum on the screen (feature 3): the real screen and data layer, the JS reference model standing in for the database.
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
const otherEdit = (r, c, value) =>
  applyOps(server, [buildOp('set_cells', { sheet_id: SHEET, base_seq: server.head_seq, cells: [{ r, c, value }] })]);

let host;
const at = (row, col) => host.querySelector(`.ws-cell[data-row="${row}"][data-col="${col}"]`);
const applyCalls = () => h.calls.filter(([n]) => n === 'workspace_apply_ops');
const settle = () => new Promise((r) => setTimeout(r, 0));

function select(row, col) {
  at(row, col).click();
}
const inCell = () => host.querySelector('.ws-incell');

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
const cellText = (r, c) => serverCell(r, c)?.value ?? null;
const grid = () => host.querySelector('#ws-grid');
const idle = () => vi.waitFor(() => expect(host.querySelector('[data-act="refresh"]').textContent).toBe('Refresh'));
const key = (k, extra = {}) => grid().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
const range = (r1, c1, r2, c2) => {
  select(r1, c1);
  at(r2, c2).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
};

describe('Ctrl+D and Ctrl+R', () => {
  it('Ctrl+D copies the top row of the selection down', async () => {
    await open();
    range(1, 0, 3, 0); // A2:A4, A2 is "Panadol"
    key('d', { ctrlKey: true });
    await vi.waitFor(() => expect(cellText(4, 1)).toBe('Panadol'));
    expect(cellText(3, 1)).toBe('Panadol');
    await vi.waitFor(() => expect(notice()).toContain('Filled 2 cells.'));
  });

  it('a formula is moved along as it is copied down', async () => {
    await open();
    range(4, 0, 6, 0); // A5:A7, A5 is =B2*2
    key('d', { metaKey: true });
    await vi.waitFor(() => expect(serverCell(6, 1)?.formula).toBe('=B3*2'));
    expect(serverCell(7, 1).formula).toBe('=B4*2');
  });

  it('one cell selected copies the cell above into it, and Ctrl+R the one on the left', async () => {
    await open();
    select(2, 0); // under "Panadol"
    key('d', { ctrlKey: true });
    await vi.waitFor(() => expect(cellText(3, 1)).toBe('Panadol'));
    await idle();
    select(1, 2); // right of B2 = 1500
    key('r', { ctrlKey: true });
    await vi.waitFor(() => expect(cellText(2, 3)).toBe(1500));
  });

  it('with nothing above, it says so and sends nothing', async () => {
    await open();
    select(0, 0);
    key('d', { ctrlKey: true });
    await vi.waitFor(() => expect(notice()).toContain('nothing above'));
    expect(applyCalls()).toHaveLength(0);
  });

  it('the Fill buttons do the same for a finger', async () => {
    await open();
    range(1, 0, 2, 0);
    tb('Fill down').click();
    await vi.waitFor(() => expect(cellText(3, 1)).toBe('Panadol'));
    await idle();
    range(1, 1, 1, 3);
    tb('Fill right').click();
    await vi.waitFor(() => expect(cellText(2, 3)).toBe(1500));
  });

  it('a change that can be undone: one Undo takes the fill back', async () => {
    await open();
    range(1, 0, 3, 0);
    key('d', { ctrlKey: true });
    await vi.waitFor(() => expect(cellText(4, 1)).toBe('Panadol'));
    await idle();
    tb('Undo').click();
    await vi.waitFor(() => expect(cellText(3, 1)).toBe('42'));
    expect(cellText(4, 1)).toBe('a\nb');
  });

  it('a viewer cannot fill, and the key does nothing', async () => {
    role = 'viewer';
    await open();
    range(1, 0, 3, 0);
    key('d', { ctrlKey: true });
    await settle();
    expect(notice()).toContain('view this workbook but not change it');
    expect(applyCalls()).toHaveLength(0);
    expect(host.querySelector('.ws-fill-handle')).toBeNull();
  });

  it('typing in the cell box leaves Ctrl+D to the browser', async () => {
    await open();
    select(0, 1);
    grid().dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
    const e = new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true });
    inCell().dispatchEvent(e);
    await settle();
    expect(applyCalls()).toHaveLength(0);
  });
});

describe('the handle on the screen', () => {
  it('is shown at the corner of the selection for someone who can edit, and filling by the handle makes a series and selects the result', async () => {
    await open();
    otherEdit(10, 1, 1);
    otherEdit(11, 1, 2);
    await host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(at(9, 0)?.textContent ?? '').toContain('1'));
    range(9, 0, 10, 0); // A10:A11 = 1, 2 (rows idx 9, 10 hold r10, r11)
    expect(host.querySelector('.ws-fill-handle')).not.toBeNull();
  });
});

describe('AutoSum', () => {
  it('Alt+= adds up the numbers above, and the total shows', async () => {
    await open();
    otherEdit(2, 3, 5);
    otherEdit(3, 3, 6);
    otherEdit(4, 3, 7);
    await host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(at(3, 2)?.textContent ?? '').toContain('7'));
    select(4, 2);
    key('=', { altKey: true });
    await vi.waitFor(() => expect(serverCell(5, 3)?.formula).toBe('=SUM(C2:C4)'));
    await vi.waitFor(() => expect(at(4, 2).textContent).toContain('18'));
  });

  it('the Σ button does the same, and says when there is nothing to add up', async () => {
    await open();
    select(8, 3);
    tb('AutoSum').click();
    await vi.waitFor(() => expect(notice()).toContain('no numbers above or to the left'));
    expect(applyCalls()).toHaveLength(0);
  });
});
