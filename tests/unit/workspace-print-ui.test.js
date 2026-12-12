// @vitest-environment jsdom
// Print or save as PDF on the screen: the real screen and data layer, the JS reference model standing in for the database.
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [], handler: null, styleRows: () => [], confirm: vi.fn(), ask: vi.fn(), askFilter: vi.fn() }));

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

vi.mock('../../js/modules/workspace/ui/printDialog.js', () => ({ askPrint: h.ask }));
vi.mock('../../js/modules/workspace/ui/filterDialog.js', () => ({ askFilter: h.askFilter }));

import { OPEN_KEY } from '../../js/modules/workspace/domain/documents.js';
import {
  applyOps,
  buildOp,
  CallRefused,
  createWorkbook,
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
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  const cells = [
    ['Item', 'Qty', 'Price'],
    ['Panadol', 10, 50],
    ['007', 0, 85.5],
  ].flatMap((line, i) => line.map((value, j) => ({ r: i + 1, c: j + 1, value })));
  cells.push({ r: 2, c: 4, formula: '=B2*C2' });
  applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
  return wb;
}

let host;
const at = (row, col) => host.querySelector(`.ws-cell[data-row="${row}"][data-col="${col}"]`);
const idle = () => vi.waitFor(() => expect(host.querySelector('[data-act="refresh"]').textContent).toBe('Refresh'));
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
  h.ask.mockReset();
  h.askFilter.mockReset();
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
const menuItem = (text) => [...document.querySelectorAll('[role="menuitem"]')].find((n) => n.textContent === text);
const notice = () => host.querySelector('#ws-banner').textContent;
const root = () => document.getElementById('ws-print-root');
const printed = () => [...root().querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent));
const options = (extra = {}) => ({
  orientation: 'portrait',
  fit: true,
  gridlines: true,
  labels: false,
  title: true,
  repeatFrozen: true,
  ...extra,
});

let printSpy;
let atPrint; // what the page looked like at the moment window.print was called
beforeEach(() => {
  atPrint = null;
  printSpy = vi.spyOn(window, 'print').mockImplementation(() => {
    atPrint = { bodyClass: document.body.classList.contains('ws-printing'), rows: root() ? printed() : null };
  });
  return () => {
    document.getElementById('ws-print-root')?.remove();
    document.body.classList.remove('ws-printing');
    vi.restoreAllMocks();
  };
});
const clickPrint = async () => {
  tb('File').click();
  menuItem('Print or save as PDF…').click();
  await settle();
};

describe('print on the screen', () => {
  it('builds the page, prints once, and cleans up after the print window closes', async () => {
    await open();
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(atPrint.bodyClass).toBe(true); // the rest of the app is hidden by css while this class is on
    expect(atPrint.rows).toEqual([
      ['Item', 'Qty', 'Price', ''],
      ['Panadol', '10', '50', '500'],
      ['007', '0', '85.5', ''],
    ]);
    expect(root().querySelector('.ws-print-title').textContent).toMatch(/^Stock take - Stock Printed \d{1,2} \w{3} \d{4}, \d\d:\d\d$/);
    window.dispatchEvent(new Event('afterprint'));
    expect(root()).toBeNull();
    expect(document.body.classList.contains('ws-printing')).toBe(false);
  });

  it('the dialog is told what the sheet and the selection measure', async () => {
    await open();
    h.ask.mockResolvedValueOnce(null);
    select(0, 0);
    at(1, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await clickPrint();
    await vi.waitFor(() => expect(h.ask).toHaveBeenCalled());
    const facts = h.ask.mock.calls[0][0];
    expect(facts).toMatchObject({ sheetName: 'Stock', selectionText: '2 × 2' });
    expect(facts.sheet).toMatchObject({ ok: true, rows: 3, cols: 4, cells: 12, width: 384 });
    expect(facts.selection).toMatchObject({ ok: true, rows: 2, cols: 2 });
    expect(printSpy).not.toHaveBeenCalled(); // Cancel prints nothing
    expect(root()).toBeNull();
  });

  it('a single selected cell offers no selection choice', async () => {
    await open();
    h.ask.mockResolvedValueOnce(null);
    select(1, 1);
    await clickPrint();
    await vi.waitFor(() => expect(h.ask).toHaveBeenCalled());
    expect(h.ask.mock.calls[0][0].selection).toBeNull();
  });

  it('prints only the selected cells when asked', async () => {
    await open();
    select(1, 0);
    at(2, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    h.ask.mockResolvedValueOnce({ scope: 'selection', options: options({ title: false }) });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    expect(atPrint.rows).toEqual([
      ['Panadol', '10'],
      ['007', '0'],
    ]);
    expect(root().querySelector('.ws-print-title')).toBeNull();
  });

  it('the cells carry their look as element styles, and the text goes in as text', async () => {
    await open();
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    const td = root().querySelector('tbody td, thead td');
    expect(td.style.whiteSpace).toBe('nowrap');
    expect(td.style.textAlign).toBe('left');
    const qty = [...root().querySelectorAll('td')].find((c) => c.textContent === '10');
    expect(qty.style.textAlign).toBe('right');
    expect(qty.getAttribute('dir')).toBe('auto');
    const empty = [...root().querySelectorAll('tr')][0].children[3]; // row 1, column D: nothing in it
    expect(empty.textContent).toBe('');
    expect(empty.hasAttribute('dir')).toBe(false);
    expect(root().querySelector('table').classList.contains('ws-print-grid')).toBe(true);
    expect(root().querySelector('table').style.width).toBe('384px');
    expect(root().querySelector('table').style.zoom).toBeFalsy(); // it fits, so no shrinking
    expect(root().classList.contains('ws-print-portrait')).toBe(true);
    expect(root().innerHTML).not.toContain('<script');
  });

  it('with cells selected but "the whole sheet" chosen, the whole sheet prints', async () => {
    await open();
    select(1, 0);
    at(2, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    expect(atPrint.rows).toHaveLength(3);
    expect(atPrint.rows[0]).toHaveLength(4);
  });

  it('landscape, no gridlines and row numbers and column letters', async () => {
    await open();
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options({ orientation: 'landscape', gridlines: false, labels: true }) });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    expect(root().classList.contains('ws-print-landscape')).toBe(true);
    expect(root().querySelector('table').classList.contains('ws-print-grid')).toBe(false);
    expect(atPrint.rows).toEqual([
      ['', 'A', 'B', 'C', 'D'],
      ['1', 'Item', 'Qty', 'Price', ''],
      ['2', 'Panadol', '10', '50', '500'],
      ['3', '007', '0', '85.5', ''],
    ]);
    expect(root().querySelectorAll('col')).toHaveLength(5);
  });

  it('shrinks a wide sheet to the page, with the zoom set from script', async () => {
    await open();
    server_widen();
    host.querySelector('[data-act="refresh"]').click();
    await idle();
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    expect(root().querySelector('table').style.width).toBe('1200px');
    expect(root().querySelector('table').style.zoom).toBe('0.598');
  });

  it('repeats frozen rows in the table head', async () => {
    await open();
    applyOps(server, [buildOp('set_freeze', { sheet_id: SHEET, frozen_rows: 1, frozen_cols: 0 })]);
    host.querySelector('[data-act="refresh"]').click();
    await idle();
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    expect([...root().querySelectorAll('thead tr')].map((tr) => tr.children[0].textContent)).toEqual(['Item']);
    expect(root().querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('leaves out the rows a filter hides and says so', async () => {
    await open();
    h.askFilter.mockResolvedValueOnce({ condition: { kind: 'number', op: 'gt', a: 5 }, header: true });
    select(1, 1);
    tb('Filter').click();
    await vi.waitFor(() => expect(host.querySelector('#ws-filter-bar').hidden).toBe(false));
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    expect(atPrint.rows.map((r) => r[0])).toEqual(['Item', 'Panadol']);
    expect(notice()).toContain('1 row hidden by the filter is not printed.');
  });

  it('rows hidden by hand are not printed', async () => {
    await open();
    applyOps(server, [buildOp('resize', { sheet_id: SHEET, rows: { 2: 0 }, cols: {} })]);
    host.querySelector('[data-act="refresh"]').click();
    await idle();
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
    expect(atPrint.rows.map((r) => r[0])).toEqual(['Item', '007']);
  });

  it('a second print replaces a block left behind by the first (a browser that never says afterprint)', async () => {
    await open();
    h.ask.mockResolvedValue({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalledTimes(2));
    expect(document.querySelectorAll('#ws-print-root')).toHaveLength(1);
  });

  it('a person who can only read can print', async () => {
    role = 'viewer';
    await open();
    h.ask.mockResolvedValueOnce({ scope: 'sheet', options: options() });
    await clickPrint();
    await vi.waitFor(() => expect(printSpy).toHaveBeenCalled());
  });

  it('too many cells is refused with the sentence, and nothing is built', async () => {
    await open();
    // 5,000 rows by 21 columns of used area: 100 rows exist, so add 4,900 more (ids 1000 and up), then fill the last cell
    let after = 100;
    for (let i = 0; i < 5; i += 1) {
      const take = i < 4 ? 1000 : 900;
      const ids = Array.from({ length: take }, (_, k) => 1000 + i * 1000 + k);
      applyOps(server, [buildOp('insert_rows', { sheet_id: SHEET, after, ids })]);
      after = ids[ids.length - 1];
    }
    applyOps(server, [buildOp('set_cells', { sheet_id: SHEET, base_seq: server.head_seq, cells: [{ r: after, c: 21, value: 'far' }] })]);
    host.querySelector('[data-act="refresh"]').click();
    await idle();
    await clickPrint();
    await vi.waitFor(() => expect(notice()).toContain('Printing is limited to 100,000 cells at once'));
    expect(h.ask).not.toHaveBeenCalled();
    expect(printSpy).not.toHaveBeenCalled();
  });
});

function server_widen() {
  applyOps(server, [buildOp('resize', { sheet_id: SHEET, rows: {}, cols: { 1: 300, 2: 300, 3: 300, 4: 300 } })]);
}
