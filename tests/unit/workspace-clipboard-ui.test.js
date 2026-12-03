// @vitest-environment jsdom
// Copy, cut and paste on the screen (feature 1): the real screen and data layer, the JS reference model standing in for the database.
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
function typeIn(text) {
  inCell().value = text;
  inCell().dispatchEvent(new Event('input', { bubbles: true }));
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

const clipEvent = (type, data = null) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const store = {};
  e.clipboardData = { setData: (t, v) => (store[t] = v), getData: (t) => data ?? store[t] ?? '' };
  host.querySelector('#ws-grid').dispatchEvent(e);
  return { e, store };
};
const tb = (label) => host.querySelector(`.ws-toolbar [aria-label="${label}"]`);
const notice = () => host.querySelector('#ws-banner').textContent;
const keyOnGrid = (key, extra = {}) =>
  host.querySelector('#ws-grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));

describe('copy, cut and paste on the screen', () => {
  it('Ctrl+C then Ctrl+V: a formula is translated, its format comes along, and the text for other apps is the shown result', async () => {
    await open();
    select(4, 0); // A5 = B2*2 = 3000
    const { store, e } = clipEvent('copy');
    expect(e.defaultPrevented).toBe(true);
    expect(store['text/plain']).toBe('3000');
    expect(notice()).toContain('Copied.');
    select(7, 2); // C8
    const { e: pe } = clipEvent('paste', store['text/plain']);
    expect(pe.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(serverCell(8, 3)?.formula).toBe('=D5*2'));
    expect(applyCalls()).toHaveLength(1);
  });

  it('a copied cell with a format pastes with the format', async () => {
    await open();
    select(0, 0); // "Item", bold on a coloured background (style 1)
    const { store } = clipEvent('copy');
    select(8, 3);
    clipEvent('paste', store['text/plain']);
    await vi.waitFor(() => expect(serverCell(9, 4)?.value).toBe('Item'));
    expect(serverCell(9, 4).style_id).not.toBeNull();
  });

  it('draws a frame round the copied cells, and Esc takes it away', async () => {
    await open();
    select(4, 0);
    clipEvent('copy');
    expect(at(4, 0).classList.contains('is-framed')).toBe(true);
    keyOnGrid('Escape');
    expect(host.querySelectorAll('.is-framed')).toHaveLength(0);
  });

  it('Cut and paste moves the cell, empties the old place and keeps the formulas that point at it working', async () => {
    await open();
    select(1, 1); // B2 = 1500, read by A5 (=B2*2)
    clipEvent('cut');
    expect(notice()).toContain('Cut.');
    select(8, 4);
    clipEvent('paste', '1500'); // the same text the cut put on the clipboard: so it is the cut cells that move
    await vi.waitFor(() => expect(serverCell(9, 5)?.value).toBe(1500));
    expect(serverCell(2, 2)?.value ?? null).toBeNull();
    expect(serverCell(5, 1).formula).toBe('=E9*2'); // A5 followed the moved cell
    await vi.waitFor(() => expect(host.querySelectorAll('.is-framed')).toHaveLength(0));
    // a second paste has nothing left to move
    select(10, 4);
    clipEvent('paste', '');
    await settle();
    expect(notice()).toContain('nothing to paste');
  });

  it('text from outside (a tab and line-break table, as Excel and Google Sheets send) is typed in cell by cell', async () => {
    await open();
    select(10, 0);
    clipEvent('paste', '42\t00123\n=A11+1\tTRUE');
    await vi.waitFor(() => expect(serverCell(11, 1)?.value).toBe(42));
    expect(serverCell(11, 2).value).toBe('00123');
    expect(serverCell(12, 1).formula).toBe('=A11+1');
    expect(serverCell(12, 2).value).toBe(true);
    await vi.waitFor(() => expect(notice()).toContain('Pasted 4 cells.'));
  });

  it('a paste that does not fit is refused whole, with the reason, and nothing is sent', async () => {
    await open();
    select(0, 0);
    const wide = Array.from({ length: 3 }, () => 'x\t'.repeat(30)).join('\n');
    clipEvent('paste', wide);
    await settle();
    expect(applyCalls()).toHaveLength(0);
    expect(notice()).toContain('Nothing was pasted');
  });

  it('text that is not what was copied is typed in as outside text, even when something was cut a moment ago', async () => {
    await open();
    select(1, 1);
    clipEvent('cut');
    select(8, 4);
    clipEvent('paste', 'something else');
    await vi.waitFor(() => expect(serverCell(9, 5)?.value).toBe('something else'));
    expect(serverCell(2, 2).value).toBe(1500); // nothing was moved
  });

  it('Ctrl+C inside the cell box is left to the browser (it copies the typed text, not the cells)', async () => {
    await open();
    select(0, 1);
    host.querySelector('#ws-grid').dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
    const e = new Event('copy', { bubbles: true, cancelable: true });
    e.clipboardData = { getData: () => '', setData: () => {} };
    inCell().dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(host.querySelectorAll('.is-framed')).toHaveLength(0);
  });

  it('typing in the cell box leaves Ctrl+C and Ctrl+V to the browser', async () => {
    await open();
    select(0, 1);
    host.querySelector('#ws-grid').dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
    typeIn('hello');
    const e = new Event('paste', { bubbles: true, cancelable: true });
    e.clipboardData = { getData: () => 'nope', setData: () => {} };
    inCell().dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(applyCalls()).toHaveLength(0);
  });

  it('the toolbar has Copy, Cut, Paste and Paste special for a finger; Paste uses what was copied in the page when the browser will not share the clipboard', async () => {
    await open();
    expect(['Copy', 'Cut', 'Paste', 'Paste special'].every((l) => tb(l) !== null)).toBe(true);
    select(1, 0); // A2 = "Panadol"
    tb('Copy').click();
    await vi.waitFor(() => expect(notice()).toContain('Copied.'));
    expect(notice()).toContain('did not share it with other apps'); // jsdom has no clipboard
    select(9, 0);
    tb('Paste').click();
    await vi.waitFor(() => expect(serverCell(10, 1)?.value).toBe('Panadol'));
  });

  it('Paste special pastes only the values: a formula arrives as its result', async () => {
    await open();
    select(4, 0);
    tb('Copy').click();
    await vi.waitFor(() => expect(notice()).toContain('Copied.'));
    select(9, 2);
    tb('Paste special').click();
    const item = [...document.querySelectorAll('[role="menuitem"]')].find((n) => n.textContent === 'Values only');
    item.click();
    await vi.waitFor(() => expect(serverCell(10, 3)?.value).toBe(3000));
    expect(serverCell(10, 3).formula ?? null).toBeNull();
  });

  it('a viewer can copy but not cut or paste', async () => {
    role = 'viewer';
    await open();
    select(1, 0);
    clipEvent('copy');
    expect(notice()).toContain('Copied.');
    clipEvent('cut');
    expect(notice()).toContain('view this workbook but not change it');
    select(9, 0);
    clipEvent('paste', 'text');
    await settle();
    expect(notice()).toContain('view this workbook but not change it');
    expect(applyCalls()).toHaveLength(0);
    expect(tb('Copy').disabled).toBe(false);
    expect(tb('Paste').disabled).toBe(true);
  });

  it('pasting over a cell someone else changed after the page loaded does not overwrite it', async () => {
    await open();
    select(1, 0);
    const { store } = clipEvent('copy');
    otherEdit(10, 1, 'theirs'); // someone else writes A10 after this page loaded
    select(9, 0);
    clipEvent('paste', store['text/plain']);
    await settle();
    await settle();
    expect(serverCell(10, 1).value).toBe('theirs');
  });
});
