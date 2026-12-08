// @vitest-environment jsdom
// Deleting the whole workbook from its own screen (owner only).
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

let host;
const at = (row, col) => host.querySelector(`.ws-cell[data-row="${row}"][data-col="${col}"]`);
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

const del = () => host.querySelector('[data-act="delete-workbook"]');
const notice = () => host.querySelector('#ws-banner').textContent;
const stateCalls = () => h.calls.filter(([n]) => n === 'workspace_document_state');
const answerDelete = () => {
  override.workspace_document_state = (args) => ({ id: args.p_doc, archived: false, deleted: args.p_action === 'delete' });
};

describe('Delete this workbook', () => {
  it('the button is for the owner only', async () => {
    await open();
    expect(del()).not.toBeNull();
    expect(host.querySelector('#ws-owner-actions').hidden).toBe(false);
    host.remove();
    host = document.createElement('div');
    document.body.append(host);
    role = 'editor';
    await open();
    expect(host.querySelector('#ws-owner-actions').hidden).toBe(true);
  });

  it('even a click that reaches the handler as a non-owner sends nothing (the database would refuse it anyway)', async () => {
    role = 'editor';
    answerDelete();
    h.confirm.mockResolvedValue(true);
    await open();
    del().click();
    await settle();
    expect(h.confirm).not.toHaveBeenCalled();
    expect(stateCalls()).toHaveLength(0);
  });

  it('asks first and says how many sheets, then moves it to the Trash and goes back to the list', async () => {
    answerDelete();
    h.confirm.mockResolvedValue(true);
    await open();
    del().click();
    await vi.waitFor(() => expect(stateCalls()).toHaveLength(1));
    const asked = h.confirm.mock.calls[0][0];
    expect(asked).toMatchObject({ title: 'Delete Stock take?', confirmLabel: 'Delete workbook', danger: true });
    expect(asked.message).toContain('1 sheet) moves to the Trash');
    expect(asked.message).toContain('Trash tab');
    expect(stateCalls()[0][1]).toMatchObject({ p_doc: DOC, p_action: 'delete' });
    await vi.waitFor(() => expect(location.hash).toBe('#/workspace'));
    expect(sessionStorage.getItem(OPEN_KEY)).toBeNull();
  });

  it('changing your mind in the dialog sends nothing and stays', async () => {
    answerDelete();
    h.confirm.mockResolvedValue(false);
    await open();
    location.hash = '#/workspace/sheet';
    del().click();
    await settle();
    await settle();
    expect(stateCalls()).toHaveLength(0);
    expect(location.hash).toBe('#/workspace/sheet');
    expect(host.querySelector('.ws-cell')).not.toBeNull();
  });

  it('is refused while something typed is not saved, and says so', async () => {
    answerDelete();
    h.confirm.mockResolvedValue(true);
    await open();
    select(0, 1);
    host.querySelector('.ws-edit-input').value = 'half typed';
    host.querySelector('.ws-edit-input').dispatchEvent(new Event('input', { bubbles: true }));
    del().click();
    await settle();
    expect(h.confirm).not.toHaveBeenCalled();
    expect(stateCalls()).toHaveLength(0);
    expect(notice()).toContain('Save or cancel what you are typing');
  });

  it("shows the database's refusal and stays on the workbook", async () => {
    override.workspace_document_state = () => {
      throw { code: '42501', message: 'not allowed' };
    };
    h.confirm.mockResolvedValue(true);
    await open();
    location.hash = '#/workspace/sheet';
    del().click();
    await vi.waitFor(() => expect(notice()).toContain('The workbook was not deleted'));
    expect(location.hash).toBe('#/workspace/sheet');
    expect(sessionStorage.getItem(OPEN_KEY)).toBe(DOC);
  });
});
