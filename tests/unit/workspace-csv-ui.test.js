// @vitest-environment jsdom
// CSV import and export on the screen: the real screen and data layer, the JS reference model standing in for the database.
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

vi.mock('../../js/modules/workspace/ui/csvDialog.js', () => ({ askImport: h.ask }));
vi.mock('../../js/modules/workspace/ui/filterDialog.js', () => ({ askFilter: h.askFilter }));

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
import { createCsvControl } from '../../js/modules/workspace/ui/csvControl.js';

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
const tabs = () => [...host.querySelectorAll('.ws-sheet-tabs button')].map((b) => b.textContent);
const enc = (s) => new TextEncoder().encode(s);

// The browser's file chooser, standing in: the next file input that is clicked "chooses" this file (or nothing).
let chosen;
function chooses(file) {
  chosen = file;
}
const fakeFile = (name, text, size) => {
  const bytes = typeof text === 'string' ? enc(text) : text;
  return {
    name,
    size: size ?? bytes.length,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
};

// What was saved: the browser is handed a Blob and a file name.
let saved;
beforeEach(() => {
  chosen = null;
  saved = [];
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click() {
    if (this.type !== 'file') return;
    Object.defineProperty(this, 'files', { value: chosen ? [chosen] : [], configurable: true });
    this.dispatchEvent(new Event(chosen ? 'change' : 'cancel'));
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
    if (this.download) saved.push({ name: this.download, blob: this.__blob });
  });
  const create = URL.createObjectURL;
  URL.createObjectURL = (blob) => {
    saved.lastBlob = blob;
    return 'blob:test';
  };
  URL.revokeObjectURL = () => {};
  return () => {
    URL.createObjectURL = create;
    vi.restoreAllMocks();
  };
});
const savedText = () =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(reader.result)));
    reader.readAsArrayBuffer(saved.lastBlob);
  });

async function chooseFromMenu(text) {
  tb('File').click();
  menuItem(text).click();
}

describe('CSV import on the screen', () => {
  it('makes a new sheet from the file and switches to it; the other sheet is untouched', async () => {
    await open();
    chooses(fakeFile('January sales.csv', 'Product,Qty,Barcode,Received\r\nPanadol,10,6281001234567,05/03/2026\r\nBrufen,1250,007,\r\n'));
    h.ask.mockResolvedValueOnce({ name: 'January', dates: 'dmy' });
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(tabs()).toContain('January'));
    const ask = h.ask.mock.calls[0][0];
    expect(ask.file).toMatchObject({ name: 'January sales.csv', encoding: 'utf-8', delimiter: ',' });
    expect(ask.suggestedName).toBe('January sales');
    expect(applyCalls()).toHaveLength(1);
    const made = liveSheets(server).find((x) => x.name === 'January');
    expect(made.cells.get('1:1').value).toBe('Product');
    expect(made.cells.get('2:2').value).toBe(10);
    expect(made.cells.get('2:3').value).toBe('6281001234567'); // a barcode stays text
    expect(made.cells.get('3:3').value).toBe('007');
    expect(made.cells.get('2:4')).toMatchObject({ value: 46086, style_id: 1 });
    expect(findSheet(server, SHEET).cells.get('2:1').value).toBe('Panadol'); // the old sheet is as it was
    expect(notice()).toContain('Imported "January": 3 rows, 4 columns.');
    expect(notice()).toContain('Undo does not cover an import');
    expect(host.querySelector('.ws-cell[data-row="0"][data-col="0"]').textContent).toBe('Product'); // the new sheet is on screen
  });

  it('reads a semicolon file saved by old Excel (Windows-1252)', async () => {
    await open();
    chooses(fakeFile('old.csv', new Uint8Array([0x4e, 0x61, 0x6d, 0x65, 0x3b, 0x4e, 0x0a, 0x52, 0xe9, 0x3b, 0x31, 0x2c, 0x35])));
    h.ask.mockResolvedValueOnce({ name: 'old', dates: 'text' });
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(tabs()).toContain('old'));
    expect(h.ask.mock.calls[0][0].file).toMatchObject({ encoding: 'windows-1252', delimiter: ';' });
    const made = liveSheets(server).find((x) => x.name === 'old');
    expect(made.cells.get('2:1').value).toBe('Ré');
    expect(made.cells.get('2:2').value).toBe('1,5'); // a decimal comma is not guessed
  });

  it('a file over 5 MB is refused before it is read', async () => {
    await open();
    chooses(fakeFile('huge.csv', 'a', 6 * 1024 * 1024));
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(notice()).toContain('The most that can be imported is 5 MB'));
    expect(h.ask).not.toHaveBeenCalled();
    expect(applyCalls()).toHaveLength(0);
  });

  it('a file that is not text, or has too many rows, imports nothing and says why', async () => {
    await open();
    chooses(fakeFile('x.csv', new Uint8Array([0x50, 0x4b, 0x00, 0x03])));
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(notice()).toContain('does not look like a CSV text file'));
    chooses(fakeFile('long.csv', 'a\n'.repeat(10001)));
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(notice()).toContain('10,001 rows'));
    expect(h.ask).not.toHaveBeenCalled();
    expect(applyCalls()).toHaveLength(0);
  });

  it('Cancel in the dialog, or no file chosen, sends nothing', async () => {
    await open();
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce(null);
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(h.ask).toHaveBeenCalled());
    chooses(null);
    await chooseFromMenu('Import a CSV file…');
    await settle();
    expect(h.ask).toHaveBeenCalledTimes(1);
    expect(applyCalls()).toHaveLength(0);
  });

  it('a bad name is refused with the reason, and nothing is sent', async () => {
    await open();
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce({ name: 'stock', dates: 'dmy' });
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(notice()).toContain('Another sheet already has that name.'));
    expect(applyCalls()).toHaveLength(0);
  });

  it('the database refusing the very first step (the new sheet) says so, and no clean-up is needed', async () => {
    await open();
    applyOps(server, [buildOp('add_sheet', { sheet_id: '0a000000-0000-4000-8000-0000000000e2', name: 'Taken' })]); // made by someone else meanwhile
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce({ name: 'Taken', dates: 'dmy' });
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(notice()).toContain('Nothing was imported.'));
    expect(applyCalls()).toHaveLength(1); // no delete was sent: there was nothing to take away
  });

  it('the control itself refuses to import for a person who cannot edit', async () => {
    const notify = vi.fn();
    const pick = vi.fn();
    const control = createCsvControl({ canEdit: () => false, notify, pick });
    await control.importFile();
    expect(notify).toHaveBeenCalledWith('You can view this workbook but not change it.');
    expect(pick).not.toHaveBeenCalled();
  });

  it('a person who can only read cannot import, but can export', async () => {
    role = 'viewer';
    await open();
    tb('File').click();
    expect(menuItem('Import a CSV file…').disabled || menuItem('Import a CSV file…').getAttribute('aria-disabled') === 'true').toBe(true);
    expect(menuItem('Download this sheet as CSV')).toBeDefined();
  });

  it('when the database refuses part of the batch, the new sheet is taken away again', async () => {
    await open();
    findSheet(server, SHEET).filled = 50000 - 1; // the database thinks it is nearly full; this screen does not know
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce({ name: 'Partial', dates: 'dmy' });
    await chooseFromMenu('Import a CSV file…');
    await vi.waitFor(() => expect(notice()).toContain('Nothing was imported.'));
    expect(liveSheets(server).map((x) => x.name)).toEqual(['Stock']); // the half-made sheet was deleted again
    expect(tabs()).not.toContain('Partial');
    expect(applyCalls()).toHaveLength(2); // the import, then the clean-up
  });
});

describe('CSV export on the screen', () => {
  it('Download this sheet writes the used part, with a BOM, CRLF and the results of formulas', async () => {
    await open();
    await chooseFromMenu('Download this sheet as CSV');
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe('Stock take - Stock.csv');
    expect(await savedText()).toBe('\ufeffItem,Qty,Price,\r\nPanadol,10,50,500\r\n007,0,85.5,\r\n');
    expect(notice()).toContain('Saved Stock take - Stock.csv: 3 rows, 4 columns');
    expect(notice()).toContain('values only');
  });

  it('Download the selected cells writes just those', async () => {
    await open();
    select(1, 1);
    at(2, 2).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await chooseFromMenu('Download the selected cells as CSV');
    expect(await savedText()).toBe('\ufeff10,50\r\n0,85.5\r\n');
  });

  it('leaves out the rows a filter hides, and says how many', async () => {
    await open();
    h.askFilter.mockResolvedValueOnce({ condition: { kind: 'number', op: 'gt', a: 5 }, header: true });
    select(1, 1); // the Qty column
    tb('Filter').click();
    await vi.waitFor(() => expect(host.querySelector('#ws-filter-bar').hidden).toBe(false));
    await chooseFromMenu('Download this sheet as CSV');
    expect(await savedText()).toBe('\ufeffItem,Qty,Price,\r\nPanadol,10,50,500\r\n');
    expect(notice()).toContain('1 row hidden by the filter was left out.');
    select(0, 0);
    at(3, 1).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); // across the hidden row
    await chooseFromMenu('Download the selected cells as CSV');
    expect(await savedText()).toBe('\ufeffItem,Qty\r\nPanadol,10\r\n,\r\n'); // the hidden row (007) is not in it
    expect(notice()).toContain('1 row hidden by the filter was left out.');
  });

  it('a person who can only read can export', async () => {
    role = 'viewer';
    await open();
    await chooseFromMenu('Download this sheet as CSV');
    expect(saved).toHaveLength(1);
  });
});
