// @vitest-environment jsdom
// Renaming a workbook from its screen: the real screen and data layer, the JS reference model standing in for the database.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [], handler: null, styleRows: () => [], confirm: vi.fn(), ask: vi.fn(), askText: vi.fn() }));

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
vi.mock('../../js/modules/workspace/ui/panel.js', () => ({ confirmAction: h.confirm, askText: h.askText, openPanel: vi.fn() }));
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

const button = () => host.querySelector('[data-act="rename-workbook"]');
const title = () => host.querySelector('#ws-sheet-title').textContent;
const banner = () => host.querySelector('#ws-banner').textContent;
const renames = () => h.calls.filter(([n]) => n === 'workspace_document_rename').map(([, args]) => args);
const accept = () => (override.workspace_document_rename = (a) => ({ id: a.p_doc, title: a.p_title }));

async function open() {
  server = createWorkbook();
  applyOps(server, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  sessionStorage.setItem(OPEN_KEY, DOC);
  await mount(host, { measure: () => VIEW });
  await vi.waitFor(() => expect(title()).toBe('Stock take'));
}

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
  h.askText.mockReset();
  location.hash = '#/workspace/sheet';
  await new Promise((r) => setTimeout(r, 0));
});
afterEach(() => {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  host.remove();
});

describe('renaming a workbook', () => {
  it('saves the tidied name and shows it', async () => {
    await open();
    accept();
    h.askText.mockResolvedValue('  Shop   stock ');
    button().click();
    await vi.waitFor(() => expect(title()).toBe('Shop stock'));
    expect(renames()).toMatchObject([{ p_doc: DOC, p_title: 'Shop stock' }]);
    expect(document.title).toBe('Shop stock · Dua');
    expect(h.askText.mock.calls[0][0]).toMatchObject({ value: 'Stock take' });
  });
  it('sends nothing when cancelled or unchanged', async () => {
    await open();
    for (const answer of [null, 'Stock take']) {
      h.askText.mockResolvedValueOnce(answer);
      button().click();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(h.askText).toHaveBeenCalledTimes(2);
    expect(renames()).toHaveLength(0);
  });
  it('keeps the old name, says why, and retries the same name with the same key', async () => {
    await open();
    accept();
    fail.workspace_document_rename = [new TypeError('Failed to fetch')];
    h.askText.mockResolvedValue('Shop stock');
    button().click();
    await vi.waitFor(() => expect(banner()).toContain('was not renamed'));
    expect(title()).toBe('Stock take');
    button().click();
    await vi.waitFor(() => expect(title()).toBe('Shop stock'));
    expect(h.askText.mock.calls[1][0]).toMatchObject({ value: 'Shop stock' });
    const [first, second] = renames();
    expect(second.p_key).toBe(first.p_key);
    expect(banner()).not.toContain('was not renamed');
  });
  it('is offered only to the owner, and not on an archived workbook', async () => {
    role = 'editor';
    await open();
    expect(button().hidden).toBe(true);
  });
  it('is hidden when archived', async () => {
    archived = true;
    await open();
    expect(button().hidden).toBe(true);
  });
});
