// @vitest-environment jsdom
// TODAY and NOW on the screen: the real screen and data layer, the JS reference model standing in for the database.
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
const text = () => at(0, 0).textContent;

async function open(formula, more = []) {
  server = createWorkbook();
  applyOps(server, [buildOp('add_sheet', { sheet_id: SHEET, name: 'Stock' })]);
  applyOps(server, [buildOp('set_cells', { sheet_id: SHEET, base_seq: server.head_seq, cells: [{ r: 1, c: 1, formula }, ...more] })]);
  sessionStorage.setItem(OPEN_KEY, DOC);
  await mount(host, { measure: () => VIEW });
  await vi.waitFor(() => expect(at(0, 0)).not.toBeNull());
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
  location.hash = '#/workspace/sheet';
  await new Promise((r) => setTimeout(r, 0));
  // 23:59:30 on 4 March 2026 in Pakistan
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-03-04T18:59:30Z'));
});
afterEach(() => {
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  host.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const startTyping = (value) => {
  at(0, 1).click();
  const box = host.querySelector('#ws-formula textarea, #ws-formula input');
  box.focus();
  box.value = value;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  return box;
};

describe('TODAY and NOW on the screen', () => {
  it('follows the clock into the next day without any change to the sheet', async () => {
    await open('=TODAY()');
    expect(text()).toBe('46085');
    vi.advanceTimersByTime(45000); // now 00:00:15 on 5 March
    expect(text()).toBe('46086');
    expect(h.calls.filter(([n]) => n === 'workspace_apply_ops')).toHaveLength(0); // nothing is saved
  });

  it('leaves a sheet without TODAY or NOW alone', async () => {
    await open('=1+1');
    const seen = new MutationObserver(() => {});
    seen.observe(host, { subtree: true, childList: true, characterData: true, attributes: true });
    vi.advanceTimersByTime(180000);
    expect(seen.takeRecords()).toHaveLength(0);
    seen.disconnect();
  });

  it('waits while something typed is not saved, and catches up afterwards', async () => {
    await open('=TODAY()');
    const box = startTyping('half a note');
    vi.advanceTimersByTime(60000);
    expect(text()).toBe('46085');
    expect(box.value).toBe('half a note');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(15000);
    expect(text()).toBe('46086');
  });

  it('is up to date at once on coming back to the app', async () => {
    await open('=TODAY()');
    vi.setSystemTime(new Date('2026-03-04T19:00:10Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(text()).toBe('46086');
  });

  it('does nothing while the app is not visible', async () => {
    await open('=TODAY()');
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.advanceTimersByTime(60000);
    expect(text()).toBe('46085');
  });

  it('applies a filter to the new values', async () => {
    await open('="Day"', [{ r: 2, c: 1, formula: '=TODAY()' }]);
    h.ask.mockResolvedValueOnce({ condition: { kind: 'number', op: 'gt', a: 46085 }, header: true });
    at(1, 0).click();
    host.querySelector('.ws-toolbar [aria-label="Filter"]').click();
    await vi.waitFor(() => expect(at(1, 0)).toBeNull()); // today is 46085, so the row is filtered out
    vi.advanceTimersByTime(45000);
    expect(at(1, 0).textContent).toBe('46086');
  });

  it('stops the timer when the screen is left', async () => {
    await open('=TODAY()');
    expect(vi.getTimerCount()).toBe(1);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(vi.getTimerCount()).toBe(0);
  });
});
