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
import { zipStore } from '../../js/shared/xlsx.js';
import { readXlsx } from '../../js/modules/workspace/domain/xlsxRead.js';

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
    await chooseFromMenu('Import a CSV or Excel file…');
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
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(tabs()).toContain('old'));
    expect(h.ask.mock.calls[0][0].file).toMatchObject({ encoding: 'windows-1252', delimiter: ';' });
    const made = liveSheets(server).find((x) => x.name === 'old');
    expect(made.cells.get('2:1').value).toBe('Ré');
    expect(made.cells.get('2:2').value).toBe('1,5'); // a decimal comma is not guessed
  });

  it('a file over 5 MB is refused before it is read', async () => {
    await open();
    chooses(fakeFile('huge.csv', 'a', 6 * 1024 * 1024));
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(notice()).toContain('The most that can be imported is 5 MB'));
    expect(h.ask).not.toHaveBeenCalled();
    expect(applyCalls()).toHaveLength(0);
  });

  it('a file that is not text, or has too many rows, imports nothing and says why', async () => {
    await open();
    chooses(fakeFile('x.csv', new Uint8Array([0x01, 0x02, 0x00, 0x03])));
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(notice()).toContain('does not look like a CSV text file'));
    chooses(fakeFile('long.csv', 'a\n'.repeat(10001)));
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(notice()).toContain('10,001 rows'));
    expect(h.ask).not.toHaveBeenCalled();
    expect(applyCalls()).toHaveLength(0);
  });

  it('Cancel in the dialog, or no file chosen, sends nothing', async () => {
    await open();
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce(null);
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(h.ask).toHaveBeenCalled());
    chooses(null);
    await chooseFromMenu('Import a CSV or Excel file…');
    await settle();
    expect(h.ask).toHaveBeenCalledTimes(1);
    expect(applyCalls()).toHaveLength(0);
  });

  it('a bad name is refused with the reason, and nothing is sent', async () => {
    await open();
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce({ name: 'stock', dates: 'dmy' });
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(notice()).toContain('Another sheet already has that name.'));
    expect(applyCalls()).toHaveLength(0);
  });

  it('the database refusing the very first step (the new sheet) says so, and no clean-up is needed', async () => {
    await open();
    applyOps(server, [buildOp('add_sheet', { sheet_id: '0a000000-0000-4000-8000-0000000000e2', name: 'Taken' })]); // made by someone else meanwhile
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce({ name: 'Taken', dates: 'dmy' });
    await chooseFromMenu('Import a CSV or Excel file…');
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
    expect(
      menuItem('Import a CSV or Excel file…').disabled || menuItem('Import a CSV or Excel file…').getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    expect(menuItem('Download this sheet as CSV')).toBeDefined();
  });

  it('when the database refuses part of the batch, the new sheet is taken away again', async () => {
    await open();
    findSheet(server, SHEET).filled = 50000 - 1; // the database thinks it is nearly full; this screen does not know
    chooses(fakeFile('a.csv', 'a,b\n1,2'));
    h.ask.mockResolvedValueOnce({ name: 'Partial', dates: 'dmy' });
    await chooseFromMenu('Import a CSV or Excel file…');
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

// ───────── Excel files ─────────
const xmlFile = (name, xml) => ({ name, data: enc(xml) });
function workbookBytes(worksheets, { strings = [] } = {}) {
  const sheetTags = worksheets
    .map((w, i) => `<sheet name="${w.name}" sheetId="${i + 1}"${w.state ? ` state="${w.state}"` : ''} r:id="rId${i + 1}"/>`)
    .join('');
  const rels = worksheets
    .map(
      (w, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('');
  return zipStore([
    xmlFile(
      '_rels/.rels',
      '<Relationships><Relationship Id="r" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    xmlFile('xl/workbook.xml', `<workbook xmlns:r="x"><sheets>${sheetTags}</sheets></workbook>`),
    xmlFile(
      'xl/_rels/workbook.xml.rels',
      `<Relationships>${rels}<Relationship Id="s" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="t" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    xmlFile('xl/sharedStrings.xml', `<sst>${strings.map((x) => `<si><t>${x}</t></si>`).join('')}</sst>`),
    xmlFile('xl/styles.xml', '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
    ...worksheets.map((w, i) => xmlFile(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${w.rows}</sheetData></worksheet>`)),
  ]);
}

describe('Excel import on the screen', () => {
  it('imports the first worksheet with real types: a barcode stored as text stays text, a date is a date, a formula becomes its result', async () => {
    await open();
    const bytes = workbookBytes(
      [
        {
          name: 'Stock',
          rows:
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>' +
            '<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2"><v>10</v></c><c r="C2" s="1"><v>46086</v></c><c r="D2"><f>B2*5</f><v>50</v></c></row>' +
            '<row r="3"><c r="A3" t="inlineStr"><is><t>007</t></is></c><c r="B3"><v>6281001234567</v></c></row>',
        },
      ],
      { strings: ['Item', 'Qty', 'Received', 'Total', 'Panadol'] },
    );
    chooses(fakeFile('stock.xlsx', bytes));
    h.ask.mockResolvedValueOnce({ name: 'FromExcel', dates: 'dmy', sheetIndex: 0 });
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(tabs()).toContain('FromExcel'));
    const ask = h.ask.mock.calls[0][0];
    expect(ask.file).toMatchObject({ name: 'stock.xlsx', kind: 'xlsx', first: 0 });
    expect(ask.file.choices[0]).toMatchObject({ label: 'Stock', formulas: 1, noResult: 0 });
    expect(ask.suggestedName).toBe('Stock 2'); // the worksheet's name, made free (this workbook already has a sheet called Stock)
    const made = liveSheets(server).find((x) => x.name === 'FromExcel');
    expect(made.cells.get('2:1').value).toBe('Panadol');
    expect(made.cells.get('2:2').value).toBe(10);
    expect(made.cells.get('2:3')).toMatchObject({ value: 46086, style_id: 1 });
    expect(made.cells.get('2:4').value).toBe(50); // the result, not the formula
    expect(made.cells.get('2:4').formula).toBeNull();
    expect(made.cells.get('3:1').value).toBe('007');
    expect(made.cells.get('3:2').value).toBe(6281001234567);
    expect(notice()).toContain('Imported "FromExcel": 3 rows, 4 columns. 1 formula was replaced by its result.');
  });

  it('a file with several worksheets: the dialog is told them all, and the one chosen is imported', async () => {
    await open();
    const bytes = workbookBytes([
      { name: 'Empty', rows: '' },
      { name: 'Hidden', state: 'hidden', rows: '<row r="1"><c r="A1"><v>1</v></c></row>' },
      { name: 'Prices', rows: '<row r="1"><c r="A1" t="inlineStr"><is><t>Rs</t></is></c><c r="B1"><v>85.5</v></c></row>' },
    ]);
    chooses(fakeFile('multi.xlsx', bytes));
    h.ask.mockResolvedValueOnce({ name: 'Hidden one', dates: 'dmy', sheetIndex: 1 });
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(tabs()).toContain('Hidden one'));
    const choices = h.ask.mock.calls[0][0].file.choices;
    expect(choices.map((c) => c.label)).toEqual(['Empty', 'Hidden (hidden)', 'Prices']);
    expect(h.ask.mock.calls[0][0].file.first).toBe(2); // the first visible worksheet that has something in it
    expect(
      liveSheets(server)
        .find((x) => x.name === 'Hidden one')
        .cells.get('1:1').value,
    ).toBe(1);
  });

  it('an empty worksheet imports nothing', async () => {
    await open();
    chooses(fakeFile('e.xlsx', workbookBytes([{ name: 'Empty', rows: '' }])));
    h.ask.mockResolvedValueOnce({ name: 'E', dates: 'dmy', sheetIndex: 0 });
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(notice()).toContain('That worksheet has nothing in it'));
    expect(applyCalls()).toHaveLength(0);
  });

  it('a damaged or hostile file imports nothing and says why', async () => {
    await open();
    chooses(
      fakeFile(
        'bad.xlsx',
        new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]),
      ),
    );
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(notice()).toContain('not a valid Excel file'));
    expect(notice()).toContain('Nothing was imported.');
    expect(h.ask).not.toHaveBeenCalled();
    expect(applyCalls()).toHaveLength(0);
  });

  it('too many rows in the worksheet is refused with the limit', async () => {
    await open();
    chooses(fakeFile('tall.xlsx', workbookBytes([{ name: 'Tall', rows: '<row r="10001"><c r="A10001"><v>1</v></c></row>' }])));
    await chooseFromMenu('Import a CSV or Excel file…');
    await vi.waitFor(() => expect(notice()).toContain('10,001'));
    expect(h.ask).not.toHaveBeenCalled();
  });
});

const savedBytes = () =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.readAsArrayBuffer(saved.lastBlob);
  });

describe('Excel export on the screen', () => {
  it('Download this sheet as Excel writes a real workbook that reads back to the same values', async () => {
    await open();
    await chooseFromMenu('Download this sheet as Excel');
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe('Stock take - Stock.xlsx');
    expect(saved.lastBlob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const back = await readXlsx(await savedBytes());
    expect(back.ok).toBe(true);
    expect(back.sheets[0].name).toBe('Stock');
    expect(back.sheets[0].rows.map((r) => r.map((f) => f.value))).toEqual([
      ['Item', 'Qty', 'Price', null],
      ['Panadol', 10, 50, 500],
      ['007', 0, 85.5, null],
    ]);
    expect(notice()).toContain(
      'Saved Stock take - Stock.xlsx: 3 rows, 4 columns (values and formatting; formulas are saved as their results).',
    );
  });

  it('leaves out the rows a filter hides', async () => {
    await open();
    h.askFilter.mockResolvedValueOnce({ condition: { kind: 'number', op: 'gt', a: 5 }, header: true });
    select(1, 1);
    tb('Filter').click();
    await vi.waitFor(() => expect(host.querySelector('#ws-filter-bar').hidden).toBe(false));
    await chooseFromMenu('Download this sheet as Excel');
    const back = await readXlsx(await savedBytes());
    expect(back.sheets[0].rows.map((r) => r[0].value)).toEqual(['Item', 'Panadol']);
    expect(notice()).toContain('1 row hidden by the filter was left out.');
  });

  it('a person who can only read can export to Excel', async () => {
    role = 'viewer';
    await open();
    await chooseFromMenu('Download this sheet as Excel');
    expect(saved).toHaveLength(1);
  });
});
