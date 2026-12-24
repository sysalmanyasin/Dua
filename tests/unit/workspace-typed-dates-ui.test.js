// @vitest-environment jsdom
// Typing a date on the screen: the real screen and data layer, the JS reference model standing in for the database.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
let fail;
let afterCall;
let override;
let host;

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

const at = (row, col) => host.querySelector(`.ws-cell[data-row="${row}"][data-col="${col}"]`);
const box = () => host.querySelector('#ws-formula textarea');
const message = () => host.querySelector('.ws-edit-msg').textContent;
const button = (name) => host.querySelector(`[data-edit="${name}"]`);
const stored = () => server.sheets[0].cells.get('1:1');
const styleOfStored = () => server.sheets[0].styles.get(stored().style_id);
const sends = () => h.calls.filter(([n]) => n === 'workspace_apply_ops');

const put = (cells, extra = []) =>
  applyOps(server, [...extra, buildOp('set_cells', { sheet_id: SHEET, base_seq: server.head_seq, cells })]);

async function open(cells = [], extra = []) {
  server = createWorkbook();
  applyOps(server, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  if (cells.length) put(cells, extra);
  sessionStorage.setItem(OPEN_KEY, DOC);
  await mount(host, { measure: () => VIEW });
  await vi.waitFor(() => expect(at(0, 0)).not.toBeNull());
}

const type = (value) => {
  at(0, 0).click();
  box().focus();
  box().value = value;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  sessionStorage.clear();
  h.calls = [];
  role = 'owner';
  archived = false;
  fail = {};
  afterCall = {};
  override = {};
  serve();
  location.hash = '#/workspace/sheet';
  await new Promise((r) => setTimeout(r, 0));
});
afterEach(() => {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  host.remove();
});

describe('a typed date on the screen', () => {
  it('is saved as a date number with the date format, and shown as the date', async () => {
    await open();
    type('5/3/2026');
    button('save').click();
    await vi.waitFor(() => expect(at(0, 0).textContent).toBe('05/03/2026'));
    expect(stored().value).toBe(46086);
    expect(styleOfStored()).toEqual({ numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } });
    expect(sends()).toHaveLength(1);
    await vi.waitFor(() => expect(box().value).toBe('05/03/2026'));
    expect(message()).toBe('');
  });

  it('reports a conflict, not success, when someone else changed the cell; "Use mine" then writes the date', async () => {
    await open();
    type('05/03/2026');
    put([{ r: 1, c: 1, value: 'theirs' }]);
    button('save').click();
    await vi.waitFor(() => expect(message()).toContain('Someone else changed'));
    expect(stored().value).toBe('theirs');
    expect(box().value).toBe('05/03/2026');
    button('use-mine').click();
    await vi.waitFor(() => expect(stored().value).toBe(46086));
    expect(styleOfStored().numfmt.type).toBe('date');
  });

  it('shows their date as a date in the conflict message', async () => {
    await open();
    type('hello');
    put(
      [{ r: 1, c: 1, value: 46086, style_id: 1 }],
      [buildOp('set_styles', { sheet_id: SHEET, styles: [{ style_id: 1, style: { numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } } }] })],
    );
    button('save').click();
    await vi.waitFor(() => expect(message()).toContain('Their version: 05/03/2026.'));
  });

  it('keeps the change when there is no answer and sends the same operations again', async () => {
    await open();
    type('05/03/2026');
    fail.workspace_apply_ops = [new TypeError('Failed to fetch')];
    button('save').click();
    await vi.waitFor(() => expect(message()).toContain('offline'));
    button('save').click(); // Try again
    await vi.waitFor(() => expect(at(0, 0).textContent).toBe('05/03/2026'));
    const [first, second] = sends().map(([, args]) => args.p_ops.map((o) => o.operation_id));
    expect(first).toHaveLength(2);
    expect(second).toEqual(first);
  });

  it('is removed by one Undo', async () => {
    await open([{ r: 1, c: 1, value: 'before' }]);
    type('05/03/2026');
    button('save').click();
    await vi.waitFor(() => expect(at(0, 0).textContent).toBe('05/03/2026'));
    host.querySelector('.ws-toolbar [aria-label^="Undo"]').click();
    await vi.waitFor(() => expect(at(0, 0).textContent).toBe('before'));
    expect(stored().style_id).toBeNull();
  });

  it('does not change an old text date that is only opened', async () => {
    await open([{ r: 1, c: 1, value: '05/03/2026' }]);
    at(0, 0).click();
    expect(box().value).toBe("'05/03/2026");
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(sends()).toHaveLength(0);
    expect(stored().value).toBe('05/03/2026');
  });
});
