// @vitest-environment jsdom
// Point mode: clicking a cell while a formula is typed puts its reference into the formula (bug 1a). Same harness as
// workspace-sheet-edit.test.js: the real screen, the real data layer, the JS reference model standing in for the database.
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
const box = () => host.querySelector('.ws-edit-input');
const btn = (name) => host.querySelector(`[data-edit="${name}"]`);
const msg = () => host.querySelector('.ws-edit-msg').textContent;
const applyCalls = () => h.calls.filter(([n]) => n === 'workspace_apply_ops');
const settle = () => new Promise((r) => setTimeout(r, 0));

function select(row, col) {
  at(row, col).click();
}
function type(text) {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
}
const inCell = () => host.querySelector('.ws-incell');
function typeIn(text) {
  inCell().value = text;
  inCell().dispatchEvent(new Event('input', { bubbles: true }));
}
const pressIn = (key, extra = {}) =>
  inCell().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));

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

const clickAt = (row, col, extra = {}) =>
  at(row, col).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...extra }));
const startFormula = (row, col, first = '=') => {
  select(row, col);
  host.querySelector('#ws-grid').dispatchEvent(new KeyboardEvent('keydown', { key: first, bubbles: true, cancelable: true }));
  typeIn(first);
};
const label = () => host.querySelector('.ws-formula-label').textContent;

describe('point mode: clicking cells while typing a formula', () => {
  it('the owner test: 2 and 2 in A and B, then = click + click Enter gives the formula and its result', async () => {
    await open();
    otherEdit(8, 1, 2); // r8 c1 -> row index 7, column 0
    otherEdit(9, 1, 2);
    await host.querySelector('[data-act="refresh"]').click();
    await vi.waitFor(() => expect(at(7, 0).textContent).toContain('2'));
    startFormula(9, 0); // an empty cell below
    expect(inCell().value).toBe('=');
    clickAt(7, 0);
    expect(inCell().value).toBe('=A8');
    expect(box().value).toBe('=A8'); // the bar shows the same draft
    typeIn('=A8+');
    clickAt(8, 0);
    expect(inCell().value).toBe('=A8+A9');
    expect(applyCalls()).toHaveLength(0); // nothing saved, nothing moved
    expect(label()).toBe('A10');
    pressIn('Enter');
    await vi.waitFor(() => expect(serverCell(10, 1)?.formula).toBe('=A8+A9'));
    await vi.waitFor(() => expect(at(9, 0).textContent).toContain('4'));
  });

  it('clicking another cell replaces the reference just put in', async () => {
    await open();
    startFormula(0, 2);
    clickAt(1, 1);
    clickAt(2, 0);
    expect(inCell().value).toBe('=A3');
  });

  it('a formula that ends in a complete reference: a click moves and saves it, as in any cell', async () => {
    await open();
    startFormula(0, 2);
    typeIn('=B2');
    clickAt(2, 0);
    await vi.waitFor(() => expect(serverCell(1, 3)?.formula).toBe('=B2'));
    await vi.waitFor(() => expect(label()).toBe('A3'));
  });

  it('Shift+click extends to a range', async () => {
    await open();
    startFormula(0, 2, '=');
    typeIn('=SUM(');
    clickAt(1, 1);
    clickAt(2, 2, { shiftKey: true });
    expect(inCell().value).toBe('=SUM(B2:C3');
  });

  it('works from the formula bar too, and both places show one draft', async () => {
    await open();
    select(0, 2);
    box().focus();
    type('=');
    clickAt(1, 1);
    expect(box().value).toBe('=B2');
    expect(applyCalls()).toHaveLength(0);
    type('=B2*');
    clickAt(2, 0);
    expect(box().value).toBe('=B2*A3');
  });

  it('arrow keys point from the keyboard; Shift grows a range', async () => {
    await open();
    startFormula(0, 2);
    pressIn('ArrowDown');
    expect(inCell().value).toBe('=C2');
    pressIn('ArrowRight');
    expect(inCell().value).toBe('=D2');
    pressIn('ArrowDown', { shiftKey: true });
    expect(inCell().value).toBe('=D2:D3');
    expect(applyCalls()).toHaveLength(0);
  });

  it('an arrow key outside point mode still saves and moves', async () => {
    await open();
    startFormula(0, 2);
    typeIn('=B2');
    pressIn('ArrowDown');
    await vi.waitFor(() => expect(serverCell(1, 3)?.formula).toBe('=B2'));
  });

  it('F4 cycles the reference at the caret', async () => {
    await open();
    startFormula(0, 2);
    typeIn('=B2+A3');
    inCell().setSelectionRange(3, 3);
    pressIn('F4');
    expect(inCell().value).toBe('=$B$2+A3');
    pressIn('F4');
    expect(inCell().value).toBe('=B$2+A3');
    pressIn('F4');
    expect(inCell().value).toBe('=$B2+A3');
    pressIn('F4');
    expect(inCell().value).toBe('=B2+A3');
  });

  it('draws the references in colour in the bar and as borders on the cells', async () => {
    await open();
    startFormula(0, 2);
    typeIn('=B2+');
    clickAt(2, 0);
    const spans = [...host.querySelectorAll('.ws-edit-refs .ws-ref')];
    expect(spans.map((s) => s.textContent)).toEqual(['B2', 'A3']);
    expect(spans[0].style.color).not.toBe(spans[1].style.color);
    expect(at(1, 1).classList.contains('is-framed')).toBe(true);
    expect(at(2, 0).classList.contains('is-framed')).toBe(true);
    pressIn('Escape');
    expect(host.querySelectorAll('.is-framed')).toHaveLength(0);
  });

  it('Stop pointing gives taps their normal meaning again (a way out on a phone)', async () => {
    await open();
    startFormula(0, 2);
    typeIn('=B2+');
    expect(host.querySelector('.ws-edit-point').hidden).toBe(false);
    btn('stop-point').click();
    expect(host.querySelector('.ws-edit-point').hidden).toBe(true);
    clickAt(2, 0);
    expect(inCell().value).toBe('=B2+'); // not changed
    await settle();
    expect(msg()).toContain('This formula cannot be read'); // the click tried to save, as before
  });

  it('a header click does nothing while pointing, and plain text is never pointed into', async () => {
    await open();
    startFormula(0, 2);
    typeIn('=B2+');
    host.querySelector('.ws-head-col').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(inCell().value).toBe('=B2+');
    expect(label()).toBe('C1');
    typeIn('hello+');
    clickAt(2, 0);
    expect(inCell().value).toBe('hello+'); // not a formula: the click moves instead
  });

  it('a viewer cannot point (nothing can be edited)', async () => {
    role = 'viewer';
    await open();
    select(0, 2);
    clickAt(1, 1);
    expect(label()).toBe('B2');
  });
});
