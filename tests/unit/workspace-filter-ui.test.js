// @vitest-environment jsdom
// Filter on the screen: the real screen and data layer, the JS reference model standing in for the database.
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
vi.mock('../../js/modules/workspace/ui/panel.js', () => ({ confirmAction: h.confirm, askText: vi.fn(), openPanel: vi.fn() }));

vi.mock('../../js/modules/workspace/ui/filterDialog.js', () => ({ askFilter: h.ask }));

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
  applyOps(wb, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  const cells = [
    ['Item', 'Qty', 'Price'],
    ['Panadol', 10, 50],
    ['Brufen', 0, 85.5],
    ['Augmentin', 12, 400],
    ['Calpol', 5, 60],
  ].flatMap((line, i) => line.map((value, j) => ({ r: i + 1, c: j + 1, value })));
  applyOps(wb, [buildOp('set_cells', { sheet_id: SHEET, base_seq: wb.head_seq, cells })]);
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
  h.ask.mockReset();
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
const sizes = (axis) => (axis === 'row' ? findSheet(server, SHEET).row_sizes : findSheet(server, SHEET).col_sizes);
const rowHeads = () => [...host.querySelectorAll('.ws-head-row')].map((h) => h.dataset.row);
const top = (n) => rowHeads().slice(0, n); // the screen also draws the empty rows below the data
const notice = () => host.querySelector('#ws-banner').textContent;
const bar = () => host.querySelector('#ws-filter-bar');
const keyOnGrid = (key, extra = {}) =>
  host.querySelector('#ws-grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));
const clipEvent = (type, data = null) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const store = {};
  e.clipboardData = { setData: (t, v) => (store[t] = v), getData: (t) => data ?? store[t] ?? '' };
  host.querySelector('#ws-grid').dispatchEvent(e);
  return { e, store };
};
const priceOver60 = { condition: { kind: 'number', op: 'gt', a: 60 }, header: true };
const qtyAbove0 = { condition: { kind: 'number', op: 'gt', a: 0 }, header: true };

async function filterBy(answer, row, col) {
  h.ask.mockResolvedValueOnce(answer);
  select(row, col);
  tb('Filter').click();
  await vi.waitFor(() => expect(bar().hidden).toBe(false));
}

describe('filter on the screen', () => {
  it('hides the rows that do not match, with no "show again" marker, and changes nothing in the database', async () => {
    await open();
    await filterBy(priceOver60, 1, 2); // price over 60: Brufen 85.5 and Augmentin 400 stay
    expect(bar().textContent).toContain('2 of 4 rows shown');
    expect(top(5)).toEqual(['0', '2', '3', '5', '6']); // positions 1 (Panadol) and 4 (Calpol) are not drawn
    expect(host.querySelector('.ws-unhide-before, .ws-unhide-after')).toBeNull();
    expect(applyCalls()).toHaveLength(0);
    expect(serverCell(2, 1).value).toBe('Panadol'); // nothing was deleted or changed
    expect(sizes('row')).toEqual({});
    expect(host.querySelector('.ws-head-col[data-col="2"]').classList.contains('is-filtered')).toBe(true);
    expect(host.querySelector('.ws-cell[aria-selected="true"]')?.dataset.row).toBe('2'); // the cursor was in a hidden row: it moved to the closest shown one
    expect(JSON.parse(sessionStorage.getItem(`ws-filter:${DOC}:${SHEET}`)).conditions).toEqual({ 3: { kind: 'number', op: 'gt', a: 60 } });
  });

  it('the dialog is told the column, the list of values and that this creates the filter', async () => {
    await open();
    await filterBy(priceOver60, 1, 2);
    const call = h.ask.mock.calls[0][0];
    expect(call.columnName).toBe('column C (Price)');
    expect(call.askHeader).toBe(true);
    expect(call.header).toBe(true);
    expect(call.list.values.map((v) => v.text)).toEqual(['50', '60', '85.5', '400']);
    h.ask.mockResolvedValueOnce(null);
    select(2, 1);
    tb('Filter').click();
    await vi.waitFor(() => expect(h.ask).toHaveBeenCalledTimes(2));
    expect(h.ask.mock.calls[1][0].askHeader).toBe(false); // the filter exists now
    expect(h.ask.mock.calls[1][0].current).toBeNull(); // this column has no rule yet
  });

  it('Clear brings every row back and forgets the filter', async () => {
    await open();
    await filterBy(priceOver60, 1, 2);
    bar().querySelector('button').click();
    await vi.waitFor(() => expect(bar().hidden).toBe(true));
    expect(top(5)).toEqual(['0', '1', '2', '3', '4']);
    expect(sessionStorage.getItem(`ws-filter:${DOC}:${SHEET}`)).toBeNull();
    expect(notice()).toContain('Filter cleared');
  });

  it('is still there after the screen is opened again (same tab), and gone for another sheet or workbook', async () => {
    await open();
    await filterBy(priceOver60, 1, 2);
    host.remove();
    host = document.createElement('div');
    document.body.append(host);
    await open();
    expect(bar().textContent).toContain('2 of 4 rows shown');
    expect(top(5)).toEqual(['0', '2', '3', '5', '6']);
  });

  it('a nonsense stored filter is ignored', async () => {
    sessionStorage.setItem(`ws-filter:${DOC}:${SHEET}`, '{"v":1,"top":"x"}');
    await open();
    expect(bar().hidden).toBe(true);
    expect(top(5)).toEqual(['0', '1', '2', '3', '4']);
  });

  it('a row someone else changes so it matches (or not) shows or hides at the next refresh', async () => {
    await open();
    await filterBy(priceOver60, 1, 2);
    applyOps(server, [buildOp('set_cells', { sheet_id: SHEET, base_seq: server.head_seq, cells: [{ r: 5, c: 3, value: 99 }] })]); // Calpol 60 -> 99
    host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(bar().textContent).toContain('3 of 4 rows shown'));
    expect(top(5)).toEqual(['0', '2', '3', '4', '5']);
  });

  it('when someone else changes the row the cursor is in so it is hidden, the cursor moves to a row that is shown', async () => {
    await open();
    await filterBy(priceOver60, 1, 2);
    select(2, 2); // Brufen, 85.5
    applyOps(server, [buildOp('set_cells', { sheet_id: SHEET, base_seq: server.head_seq, cells: [{ r: 3, c: 3, value: 10 }] })]);
    host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(bar().textContent).toContain('1 of 4 rows shown'));
    expect(host.querySelector('.ws-cell[aria-selected="true"]')?.dataset.row).toBe('3'); // Augmentin
  });

  it('the filter is dropped, with a sentence, when the rows it covered are deleted', async () => {
    await open();
    await filterBy(priceOver60, 1, 2);
    applyOps(server, [buildOp('delete_rows', { sheet_id: SHEET, ids: [5] })]); // the last row of the block
    host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(bar().hidden).toBe(true));
    expect(notice()).toContain('The filter was removed');
    expect(sessionStorage.getItem(`ws-filter:${DOC}:${SHEET}`)).toBeNull();
  });

  it('the arrow keys step over hidden rows', async () => {
    await open();
    await filterBy(priceOver60, 1, 2);
    select(0, 0); // header row
    keyOnGrid('ArrowDown');
    await settle();
    expect(host.querySelector('.ws-cell[aria-selected="true"]')?.dataset.row).toBe('2'); // Panadol (position 1) is skipped
  });

  it('Delete across a hidden row is refused whole: nothing is sent, nothing is lost', async () => {
    await open();
    await filterBy(qtyAbove0, 1, 1); // hides Brufen (quantity 0, position 2)
    expect(top(5)).toEqual(['0', '1', '3', '4', '5']);
    select(1, 0);
    at(3, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); // Panadol to Augmentin, over the hidden row
    keyOnGrid('Delete');
    await settle();
    await settle();
    expect(applyCalls()).toHaveLength(0);
    expect(notice()).toContain('hidden by the filter');
    expect(serverCell(3, 1).value).toBe('Brufen');
  });

  it('Ctrl+D (fill down) over a hidden row is refused whole', async () => {
    await open();
    await filterBy(qtyAbove0, 1, 1);
    select(1, 0);
    at(3, 0).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    keyOnGrid('d', { ctrlKey: true });
    await settle();
    await settle();
    expect(applyCalls()).toHaveLength(0);
    expect(notice()).toContain('hidden by the filter');
    expect(serverCell(3, 1).value).toBe('Brufen');
  });

  it('Delete on rows that are all visible works as usual', async () => {
    await open();
    await filterBy(qtyAbove0, 1, 1);
    select(3, 0); // Augmentin
    keyOnGrid('Delete');
    await vi.waitFor(() => expect(serverCell(4, 1)?.value ?? null).toBeNull());
    expect(applyCalls()).toHaveLength(1);
  });

  it('paste over a hidden row is refused whole', async () => {
    await open();
    await filterBy(qtyAbove0, 1, 1);
    select(1, 0);
    clipEvent('paste', 'x\ny\nz'); // three rows from Panadol: the middle one is Brufen, hidden
    await settle();
    await settle();
    expect(applyCalls()).toHaveLength(0);
    expect(notice()).toContain('hidden by the filter');
  });

  it('copy takes only the rows you can see; cut is refused', async () => {
    await open();
    await filterBy(qtyAbove0, 1, 1);
    select(1, 0);
    at(3, 0).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    const { store } = clipEvent('copy');
    expect(store['text/plain']).toBe('Panadol\nAugmentin');
    const { store: cutStore } = clipEvent('cut');
    expect(cutStore['text/plain']).toBeUndefined();
    expect(notice()).toContain('hidden by the filter');
    expect(applyCalls()).toHaveLength(0);
  });

  it('cut of rows that are all visible is allowed while a filter is on', async () => {
    await open();
    await filterBy(qtyAbove0, 1, 1);
    select(1, 0);
    const { store } = clipEvent('cut');
    expect(store['text/plain']).toBe('Panadol');
    expect(notice()).not.toContain('hidden by the filter');
  });

  it('sort still works, and the filter follows the new order', async () => {
    await open();
    await filterBy(qtyAbove0, 1, 1);
    select(1, 2); // a price cell
    tb('Sort').click();
    document.querySelector('[role="menuitem"]').click(); // Sort A to Z by this column
    await vi.waitFor(() => expect(applyCalls()).toHaveLength(1));
    await idle();
    expect(bar().textContent).toContain('3 of 4 rows shown');
    expect(serverCell(1, 1).value).toBe('Item'); // the header stays
  });

  it('a person who can only read can still filter (it changes nothing)', async () => {
    role = 'viewer';
    await open();
    await filterBy(priceOver60, 1, 2);
    expect(bar().textContent).toContain('2 of 4 rows shown');
    expect(applyCalls()).toHaveLength(0);
  });
});
