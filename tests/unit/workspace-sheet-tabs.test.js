// @vitest-environment jsdom
// Rename and delete from the sheet tab itself (bug 1b): double-click, right-click, long-press, the keyboard. Same harness as
// workspace-sheet-manage-ui.test.js: the real screen and data layer, the JS reference model standing in for the database.
// directly. The panel's two small dialogs (a name, a confirmation) are answered by the test.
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
vi.mock('../../js/modules/workspace/ui/panel.js', async (orig) => ({
  ...(await orig()),
  confirmAction: h.confirm,
  askText: h.ask,
}));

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
const net = () => ({ message: 'TypeError: Failed to fetch' });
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

const S2 = '0a000000-0000-4000-8000-0000000000e2';
const S3 = '0a000000-0000-4000-8000-0000000000e3';

function seed() {
  const wb = createWorkbook();
  applyOps(wb, [
    buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' }),
    buildOp('add_sheet', { sheet_id: S2, name: 'Sales' }),
    buildOp('add_sheet', { sheet_id: S3, name: 'Archive' }),
  ]);
  applyOps(wb, [
    buildOp('set_cells', {
      sheet_id: SHEET,
      base_seq: wb.head_seq,
      cells: [
        { r: 1, c: 1, value: 'Item' },
        { r: 2, c: 1, value: 'Panadol' },
      ],
    }),
  ]);
  return wb;
}

const names = () => liveSheets(server).map((s) => s.name);
const otherOp = (type, payload) => applyOps(server, [buildOp(type, payload)]);

let host;
const settle = () => new Promise((r) => setTimeout(r, 0));
const tabs = () => [...host.querySelectorAll('.ws-tab')].map((b) => b.textContent);
const banner = () => host.querySelector('#ws-banner').textContent;
const applyCalls = () => h.calls.filter(([n]) => n === 'workspace_apply_ops');

async function open() {
  sessionStorage.setItem(OPEN_KEY, DOC);
  await mount(host, { measure: () => VIEW });
  await vi.waitFor(() => expect(host.querySelector('.ws-cell')).not.toBeNull());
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
  await settle();
});
afterEach(() => {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  document.querySelectorAll('.ws-backdrop').forEach((n) => n.remove());
  host.remove();
});

const tabEl = (name) => [...host.querySelectorAll('.ws-tab')].find((b) => b.textContent === name);
const menu = () => document.querySelector('.ws-tab-menu');
const item = (act) => menu().querySelector(`[data-tab-act="${act}"]`);
const rightClick = (name) =>
  tabEl(name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 500 }));
const dbl = (name) => tabEl(name).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
const renameBox = () => host.querySelector('.ws-tab-input');
function typeName(text) {
  renameBox().value = text;
  renameBox().dispatchEvent(new Event('input', { bubbles: true }));
}
const key = (el, k, extra = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
const touch = (type, el, x = 10, y = 10) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(e, 'pointerType', { value: 'touch' });
  el.dispatchEvent(e);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

describe('rename in place', () => {
  it.each([['Stock'], ['Sales'], ['Archive']])('double-click renames the %s tab (first, middle, last; open or not)', async (name) => {
    await open();
    dbl(name);
    expect(renameBox().value).toBe(name);
    typeName('Renamed');
    key(renameBox(), 'Enter');
    await vi.waitFor(() => expect(names()).toContain('Renamed'));
    await vi.waitFor(() => expect(tabs()).toContain('Renamed'));
    expect(renameBox()).toBeNull();
    expect(names()).toHaveLength(3);
  });

  it('Esc leaves the name alone and sends nothing', async () => {
    await open();
    dbl('Sales');
    typeName('Whatever');
    key(renameBox(), 'Escape');
    expect(renameBox()).toBeNull();
    expect(tabs()).toEqual(['Stock', 'Sales', 'Archive']);
    expect(applyCalls()).toHaveLength(0);
  });

  it('a name another sheet has is refused before sending, the box stays open with what was typed, and a good name then works', async () => {
    await open();
    dbl('Stock');
    typeName('sales');
    key(renameBox(), 'Enter');
    await settle();
    expect(renameBox()).not.toBeNull();
    expect(renameBox().value).toBe('sales');
    expect(banner()).toContain('Another sheet already has that name.');
    expect(applyCalls()).toHaveLength(0);
    typeName('Shop');
    key(renameBox(), 'Enter');
    await vi.waitFor(() => expect(names()).toContain('Shop'));
  });

  it('leaving the box with a bad name drops back to the old name and says why', async () => {
    await open();
    dbl('Stock');
    typeName('   ');
    renameBox().dispatchEvent(new FocusEvent('blur'));
    await vi.waitFor(() => expect(renameBox()).toBeNull());
    expect(tabs()).toEqual(['Stock', 'Sales', 'Archive']);
    expect(banner()).toContain('not renamed');
  });

  it('a refresh while the box is open does not take it away or lose what was typed', async () => {
    await open();
    dbl('Sales');
    typeName('Typed so far');
    host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(host.querySelector('[data-act="refresh"]').textContent).toBe('Refresh'));
    expect(renameBox()).not.toBeNull();
    expect(renameBox().value).toBe('Typed so far');
    expect(applyCalls()).toHaveLength(0);
  });

  it('F2 on a focused tab renames it too', async () => {
    await open();
    key(tabEl('Archive'), 'F2');
    expect(renameBox().value).toBe('Archive');
  });

  it('a viewer cannot rename from the tab', async () => {
    role = 'viewer';
    await open();
    dbl('Stock');
    expect(renameBox()).toBeNull();
    rightClick('Stock');
    expect(menu()).toBeNull();
  });

  it('a lost connection keeps the rename, blocks other saves, and resends it with the SAME operation id', async () => {
    await open();
    fail.workspace_apply_ops = [net()];
    dbl('Sales');
    typeName('Takings');
    key(renameBox(), 'Enter');
    await vi.waitFor(() => expect(banner()).toContain('has not been sent yet'));
    host.querySelector('[data-act="retry-sheet"]').click();
    await vi.waitFor(() => expect(names()).toContain('Takings'));
    const ids = applyCalls().map(([, a]) => a.p_ops[0].operation_id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });
});

describe('the tab menu', () => {
  it('right-click opens it with Rename, Move left, Move right and Delete', async () => {
    await open();
    rightClick('Sales');
    expect([...menu().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Rename',
      'Duplicate',
      'Move left',
      'Move right',
      'Delete',
    ]);
    expect(item('earlier').disabled).toBe(false);
    expect(item('later').disabled).toBe(false);
  });

  it('the first tab cannot move left and the last cannot move right, and it says so', async () => {
    await open();
    rightClick('Stock');
    expect(item('earlier').disabled).toBe(true);
    expect(menu().textContent).toContain('already the first sheet');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu()).toBeNull();
    rightClick('Archive');
    expect(item('later').disabled).toBe(true);
  });

  it('Duplicate asks for a name (offering "<name> copy") and adds a copy with the same cells at the end', async () => {
    await open();
    h.ask.mockImplementation(async (o) => o.value);
    rightClick('Stock');
    item('duplicate').click();
    await vi.waitFor(() => expect(tabs()).toEqual(['Stock', 'Sales', 'Archive', 'Stock copy']));
    expect(h.ask.mock.calls[0][0]).toMatchObject({ title: 'Duplicate sheet', value: 'Stock copy' });
    expect(names()).toContain('Stock copy');
  });

  it('a second copy is offered the next free name', async () => {
    await open();
    h.ask.mockImplementation(async (o) => o.value);
    rightClick('Stock');
    item('duplicate').click();
    await vi.waitFor(() => expect(tabs()).toContain('Stock copy'));
    await vi.waitFor(() => expect(host.querySelector('[data-act="refresh"]').textContent).toBe('Refresh'));
    rightClick('Stock');
    item('duplicate').click();
    await vi.waitFor(() => expect(tabs()).toContain('Stock copy 2'));
  });

  it('cancelling the name dialog adds nothing', async () => {
    await open();
    h.ask.mockResolvedValue(null);
    rightClick('Stock');
    item('duplicate').click();
    await settle();
    await settle();
    expect(applyCalls()).toHaveLength(0);
  });

  it('with 20 sheets Duplicate is greyed out and says why', async () => {
    for (let n = 4; n <= 20; n += 1)
      otherOp('add_sheet', { sheet_id: `0a000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`, name: `S${n}` });
    await open();
    rightClick('Stock');
    expect(item('duplicate').disabled).toBe(true);
    expect(menu().textContent).toContain('at most 20 sheets');
  });

  it('Rename in the menu opens the box on that tab', async () => {
    await open();
    rightClick('Archive');
    item('rename').click();
    expect(menu()).toBeNull();
    expect(renameBox().value).toBe('Archive');
  });

  it('Move right and Move left reorder the tabs', async () => {
    await open();
    rightClick('Stock');
    item('later').click();
    await vi.waitFor(() => expect(tabs()).toEqual(['Sales', 'Stock', 'Archive']));
    rightClick('Archive');
    item('earlier').click();
    await vi.waitFor(() => expect(tabs()).toEqual(['Sales', 'Archive', 'Stock']));
  });

  it('Delete asks first and says what is lost (the cells on the sheet), and does nothing if the person says no', async () => {
    await open();
    h.confirm.mockResolvedValue(false);
    rightClick('Stock');
    item('delete').click();
    await settle();
    const asked = h.confirm.mock.calls[0][0];
    expect(asked).toMatchObject({ title: 'Delete Stock?', danger: true });
    expect(asked.message).toContain('2 cells with content or formatting');
    expect(applyCalls()).toHaveLength(0);
    expect(names()).toHaveLength(3);
  });

  it.each([['Stock'], ['Sales'], ['Archive']])('Delete removes the %s tab when confirmed (first, middle, last)', async (name) => {
    await open();
    h.confirm.mockResolvedValue(true);
    rightClick(name);
    item('delete').click();
    await vi.waitFor(() => expect(names()).not.toContain(name));
    await vi.waitFor(() => expect(tabs()).not.toContain(name));
    expect(names()).toHaveLength(2);
    expect(host.querySelectorAll('.ws-tab.is-active')).toHaveLength(1);
  });

  it('the last sheet cannot be deleted: Delete is greyed out and the menu says why in plain words', async () => {
    await open();
    otherOp('delete_sheet', { sheet_id: S2 });
    otherOp('delete_sheet', { sheet_id: S3 });
    await host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(tabs()).toEqual(['Stock']));
    rightClick('Stock');
    expect(item('delete').disabled).toBe(true);
    expect(menu().textContent).toContain('A workbook needs at least one sheet');
  });

  it('a sheet with unsaved typed text cannot be deleted, and the menu says so', async () => {
    await open();
    host.querySelector('.ws-cell[data-row="0"][data-col="0"]').click();
    const box = host.querySelector('.ws-edit-input');
    box.value = 'half typed';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    rightClick('Stock');
    expect(item('delete').disabled).toBe(true);
    expect(menu().textContent).toContain('Save or cancel your change');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    rightClick('Sales'); // another sheet is fine to delete
    expect(item('delete').disabled).toBe(false);
  });

  it('a click elsewhere closes the menu', async () => {
    await open();
    rightClick('Sales');
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(menu()).toBeNull();
  });

  it('the context-menu key and Shift+F10 open it from the keyboard', async () => {
    await open();
    key(tabEl('Sales'), 'ContextMenu');
    expect(menu()).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    key(tabEl('Sales'), 'F10', { shiftKey: true });
    expect(menu()).not.toBeNull();
  });

  it('works with 20 sheets (rename the last, delete one in the middle)', async () => {
    for (let n = 4; n <= 20; n += 1)
      otherOp('add_sheet', { sheet_id: `0a000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`, name: `S${n}` });
    await open();
    expect(tabs()).toHaveLength(20);
    dbl('S20');
    typeName('Last');
    key(renameBox(), 'Enter');
    await vi.waitFor(() => expect(names()).toContain('Last'));
    await vi.waitFor(() => expect(tabs()).toContain('Last')); // the refresh after the rename has finished
    h.confirm.mockResolvedValue(true);
    rightClick('S10');
    item('delete').click();
    await vi.waitFor(() => expect(names()).toHaveLength(19));
  });

  it('an archived workbook has no menu', async () => {
    archived = true;
    await open();
    rightClick('Stock');
    expect(menu()).toBeNull();
  });
});

describe('long-press on a phone', () => {
  it('holding a tab opens the menu, and lifting the finger does not also open that sheet', async () => {
    await open();
    expect(host.querySelector('.ws-tab.is-active').textContent).toBe('Stock');
    touch('pointerdown', tabEl('Sales'));
    await wait(560);
    expect(menu()).not.toBeNull();
    touch('pointerup', tabEl('Sales'));
    tabEl('Sales').click();
    expect(host.querySelector('.ws-tab.is-active').textContent).toBe('Stock');
  });

  it('a short tap just opens the sheet, and no menu appears', async () => {
    await open();
    touch('pointerdown', tabEl('Sales'));
    touch('pointerup', tabEl('Sales'));
    await wait(560);
    expect(menu()).toBeNull();
    tabEl('Sales').click();
    expect(host.querySelector('.ws-tab.is-active').textContent).toBe('Sales');
  });

  it('a finger that moves is scrolling the tabs, not holding', async () => {
    await open();
    touch('pointerdown', tabEl('Sales'), 10, 10);
    touch('pointermove', tabEl('Sales'), 60, 12);
    await wait(560);
    expect(menu()).toBeNull();
  });

  it('a viewer holding a tab gets no menu', async () => {
    role = 'viewer';
    await open();
    touch('pointerdown', tabEl('Sales'));
    await wait(560);
    expect(menu()).toBeNull();
  });
});
