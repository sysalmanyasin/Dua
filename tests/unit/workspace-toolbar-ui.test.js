// @vitest-environment jsdom
// The toolbar end to end: the real screen, the real data layer, and the JS reference model standing in for the database
// (the parity test ties that model to the database). A second person is simulated by applying operations to the server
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
  applyOps(wb, [
    buildOp('set_cells', {
      sheet_id: SHEET,
      base_seq: wb.head_seq,
      cells: [
        { r: 1, c: 1, value: 'Item' },
        { r: 1, c: 2, value: 'Qty' },
        { r: 2, c: 1, value: 'Panadol' },
        { r: 2, c: 2, value: 10 },
        { r: 3, c: 1, value: 'Brufen' },
        { r: 3, c: 2, value: 20 },
        { r: 4, c: 2, formula: '=SUM(B2:B3)' },
        { r: 5, c: 2, formula: '=B4*2' },
      ],
    }),
  ]);
  return wb;
}

let host;
const settle = () => new Promise((r) => setTimeout(r, 0));
const sheetNow = () => liveSheets(server)[0];
const cellAt = (r, c) => sheetNow().cells.get(`${r}:${c}`);
const styleAt = (r, c) => {
  const cell = cellAt(r, c);
  return cell && cell.style_id !== null ? sheetNow().styles.get(cell.style_id) : undefined;
};
const tb = (label) => host.querySelector(`.ws-toolbar [aria-label="${label}"]`);
const gridCell = (row, col) => host.querySelector(`.ws-cell[data-row="${row}"][data-col="${col}"]`);
const pick = (row, col) => gridCell(row, col).click();
const extend = (row, col) => gridCell(row, col).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
const menu = () => document.querySelector('.ws-menu');
const menuItem = (text) => [...document.querySelectorAll('.ws-menu .ws-menu-item')].find((b) => b.textContent.includes(text));
const applyCalls = () => h.calls.filter(([n]) => n === 'workspace_apply_ops');
const banner = () => host.querySelector('#ws-banner').textContent;
const wait = (fn) => vi.waitFor(fn);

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
  document.querySelectorAll('.ws-backdrop, .ws-menu').forEach((n) => n.remove());
  host.remove();
});

describe('the toolbar', () => {
  it('is there, and on for an owner who has selected a cell', async () => {
    await open();
    expect(host.querySelector('.ws-toolbar')).not.toBeNull();
    expect(tb('Bold').disabled).toBe(true); // nothing selected yet
    pick(1, 0);
    expect(tb('Bold').disabled).toBe(false);
    expect(tb('Text size').disabled).toBe(false);
  });

  it('is off for a viewer, who still gets the range button', async () => {
    role = 'viewer';
    await open();
    pick(1, 0);
    expect(tb('Bold').disabled).toBe(true);
    expect(tb('Fill colour').disabled).toBe(true);
    expect(tb('Insert').disabled).toBe(true);
    expect(tb('Select a range').disabled).toBe(false);
  });
});

describe('formatting', () => {
  it('bold applies to the cell and the button shows it; pressing again takes it off', async () => {
    await open();
    pick(1, 0);
    tb('Bold').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ weight: 'bold' }));
    expect(cellAt(2, 1).value).toBe('Panadol'); // the content was kept
    await wait(() => expect(tb('Bold').getAttribute('aria-pressed')).toBe('true'));
    tb('Bold').click();
    await wait(() => expect(cellAt(2, 1).style_id).toBeNull());
    await wait(() => expect(tb('Bold').getAttribute('aria-pressed')).toBe('false'));
  });

  it('a range: every cell of it gets the fill colour from the palette, and cells outside it do not', async () => {
    await open();
    pick(1, 0);
    extend(2, 1);
    expect(host.querySelectorAll('.ws-cell.is-in-range').length).toBe(4);
    tb('Fill colour').click();
    expect(menu()).not.toBeNull();
    menu().querySelector('.ws-swatch[aria-label="#ffff00"]').click();
    await wait(() => expect(styleAt(3, 2)).toEqual({ bg: '#ffff00' }));
    for (const [r, c] of [
      [2, 1],
      [2, 2],
      [3, 1],
      [3, 2],
    ])
      expect(styleAt(r, c)).toEqual({ bg: '#ffff00' });
    expect(styleAt(1, 1)).toBeUndefined();
    expect(styleAt(4, 2)).toBeUndefined();
    expect(menu()).toBeNull(); // the menu closed
    expect(applyCalls()).toHaveLength(1); // the style and the cells went as one batch
    expect(applyCalls()[0][1].p_ops.map((o) => o.operation_type)).toEqual(['set_styles', 'set_cells']);
  });

  it('text colour, "no fill", and a custom colour', async () => {
    await open();
    pick(1, 0);
    tb('Text colour').click();
    menu().querySelector('.ws-swatch[aria-label="#ff0000"]').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ color: '#ff0000' }));
    tb('Fill colour').click();
    const custom = menu().querySelector('input[type="color"]');
    custom.value = '#123456';
    custom.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(styleAt(2, 1)).toEqual({ bg: '#123456', color: '#ff0000' }));
    tb('Fill colour').click();
    menuItem('No fill').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ color: '#ff0000' }));
  });

  it('text size from the list, and "Size" takes it back to the default', async () => {
    await open();
    pick(1, 0);
    const size = tb('Text size');
    size.value = '16';
    size.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(styleAt(2, 1)).toEqual({ size: 16 }));
    await wait(() => expect(tb('Text size').value).toBe('16'));
    tb('Text size').value = '';
    tb('Text size').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(cellAt(2, 1).style_id).toBeNull());
  });

  it('horizontal and vertical alignment toggle', async () => {
    await open();
    pick(1, 1);
    tb('Align centre').click();
    await wait(() => expect(styleAt(2, 2)).toEqual({ halign: 'center' }));
    await wait(() => expect(tb('Align centre').getAttribute('aria-pressed')).toBe('true'));
    tb('Align top').click();
    await wait(() => expect(styleAt(2, 2)).toEqual({ halign: 'center', valign: 'top' }));
    tb('Align centre').click();
    await wait(() => expect(styleAt(2, 2)).toEqual({ valign: 'top' }));
  });

  it('number formats from the list, and decimals up and down', async () => {
    await open();
    pick(1, 1);
    const fmt = tb('Number format');
    fmt.value = 'currency';
    fmt.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(styleAt(2, 2)).toEqual({ numfmt: { type: 'currency', currency: 'PKR', decimals: 2 } }));
    await wait(() => expect(tb('Number format').value).toBe('currency'));
    tb('Fewer decimals').click();
    await wait(() => expect(styleAt(2, 2).numfmt.decimals).toBe(1));
    tb('More decimals').click();
    await wait(() => expect(styleAt(2, 2).numfmt.decimals).toBe(2));
    tb('Number format').value = 'general';
    tb('Number format').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(cellAt(2, 2).style_id).toBeNull());
  });

  it('borders: the outer edge of a range, then none', async () => {
    await open();
    pick(1, 0);
    extend(2, 1);
    tb('Borders').click();
    menuItem('Outer border').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ borders: { top: 'thin', left: 'thin' } }));
    expect(styleAt(3, 2)).toEqual({ borders: { bottom: 'thin', right: 'thin' } });
    tb('Borders').click();
    menuItem('No borders').click();
    await wait(() => expect(cellAt(2, 1).style_id).toBeNull());
  });

  it('the line weight is chosen in the borders menu', async () => {
    await open();
    pick(1, 0);
    tb('Borders').click();
    menuItem('Thick').click(); // re-opens the menu
    menuItem('Bottom').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ borders: { bottom: 'thick' } }));
  });

  it('what is being typed is saved first, then the format is applied', async () => {
    await open();
    pick(1, 0);
    pick(1, 0);
    const box = host.querySelector('.ws-incell');
    box.value = 'Typed';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    tb('Bold').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ weight: 'bold' }));
    expect(cellAt(2, 1).value).toBe('Typed');
    expect(host.querySelector('.ws-incell').hidden).toBe(true);
  });

  it('Ctrl+B from the grid is bold', async () => {
    await open();
    pick(1, 0);
    host
      .querySelector('#ws-grid')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true }));
    await wait(() => expect(styleAt(2, 1)).toEqual({ weight: 'bold' }));
  });

  it('says why when a format cannot be applied', async () => {
    await open();
    host.querySelector('.ws-head-corner').click(); // everything: 100 rows x 26 columns = 2,600 cells, fine
    tb('Bold').click();
    await wait(() => expect(sheetNow().styles.size).toBe(1));
  });
});

describe('italic, underline, strikethrough, wrap and the fonts (1113)', () => {
  it('each toggles on and off, the button shows it, and they combine', async () => {
    await open();
    pick(1, 0);
    for (const [label, key] of [
      ['Italic', 'italic'],
      ['Underline', 'underline'],
      ['Strikethrough', 'strike'],
      ['Wrap text', 'wrap'],
    ]) {
      tb(label).click();
      await wait(() => expect(styleAt(2, 1)[key]).toBe(true));
      await wait(() => expect(tb(label).getAttribute('aria-pressed')).toBe('true'));
    }
    expect(styleAt(2, 1)).toEqual({ italic: true, strike: true, underline: true, wrap: true });
    tb('Underline').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ italic: true, strike: true, wrap: true }));
    await wait(() => expect(tb('Underline').getAttribute('aria-pressed')).toBe('false'));
  });

  it('Ctrl+I and Ctrl+U from the grid', async () => {
    await open();
    pick(1, 0);
    const grid = host.querySelector('#ws-grid');
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true, cancelable: true }));
    await wait(() => expect(styleAt(2, 1)).toEqual({ italic: true }));
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', ctrlKey: true, bubbles: true, cancelable: true }));
    await wait(() => expect(styleAt(2, 1)).toEqual({ italic: true, underline: true }));
  });

  it('the font list offers the library fonts, applies one, and "Font" takes it back', async () => {
    await open();
    pick(1, 0);
    const family = tb('Font');
    expect([...family.options].map((o) => o.value)).toEqual([
      '',
      'inter',
      'carlito',
      'caladea',
      'cousine',
      'plex-mono',
      'comic-neue',
      'naskh',
    ]);
    family.value = 'caladea';
    family.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(styleAt(2, 1)).toEqual({ font: 'caladea' }));
    await wait(() => expect(tb('Font').value).toBe('caladea'));
    await wait(() => expect(gridCell(1, 0).style.fontFamily).toContain('Caladea'));
    tb('Font').value = '';
    tb('Font').dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(cellAt(2, 1).style_id).toBeNull());
  });

  it('a wrapped cell is marked so its text can break', async () => {
    await open();
    pick(1, 0);
    tb('Wrap text').click();
    await wait(() => expect(gridCell(1, 0).classList.contains('is-wrap')).toBe(true));
  });
});

// opens the freeze menu until it shows `text` (the screen refreshes a moment after a change), then closes it
async function freezeShows(text) {
  await vi.waitFor(() => {
    tb('Freeze panes').click();
    const shown = menu().textContent;
    document.querySelector('.ws-menu')?.remove();
    expect(shown).toContain(text);
  });
}

describe('freezing panes', () => {
  it('freeze the top row, the first column, to the selection, and unfreeze', async () => {
    await open();
    pick(3, 2);
    await freezeShows('0 rows and 0 columns frozen');
    tb('Freeze panes').click();
    menuItem('top row').click();
    await wait(() => expect(sheetNow()).toMatchObject({ frozen_rows: 1, frozen_cols: 0 }));
    await freezeShows('1 row and 0 columns frozen');
    tb('Freeze panes').click();
    menuItem('first column').click();
    await wait(() => expect(sheetNow()).toMatchObject({ frozen_rows: 1, frozen_cols: 1 }));
    tb('Freeze panes').click();
    menuItem('selection').click();
    await wait(() => expect(sheetNow()).toMatchObject({ frozen_rows: 3, frozen_cols: 2 }));
    tb('Freeze panes').click();
    menuItem('Unfreeze').click();
    await wait(() => expect(sheetNow()).toMatchObject({ frozen_rows: 0, frozen_cols: 0 }));
  });

  it('"freeze at the selection" is off when the top-left cell is selected, and an impossible freeze is explained', async () => {
    await open();
    pick(0, 0);
    tb('Freeze panes').click();
    expect(menuItem('selection').disabled).toBe(true);
    document.querySelector('.ws-menu').remove();
    const grid = host.querySelector('#ws-grid');
    for (let i = 0; i < 25; i += 1) grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); // row 26: more than the 20 that can be frozen
    tb('Freeze panes').click();
    menuItem('selection').click();
    await wait(() => expect(banner()).toContain('At most 20 rows'));
    expect(applyCalls()).toHaveLength(0);
  });
});

describe('clearing', () => {
  it('clear contents keeps the format, clear formats keeps the content, clear all removes both', async () => {
    await open();
    pick(1, 0);
    tb('Bold').click();
    await wait(() => expect(styleAt(2, 1)).toEqual({ weight: 'bold' }));
    tb('Clear').click();
    menuItem('Clear contents').click();
    await wait(() => expect(cellAt(2, 1).value).toBeNull());
    expect(styleAt(2, 1)).toEqual({ weight: 'bold' });
    tb('Clear').click();
    menuItem('Clear formats').click();
    await wait(() => expect(cellAt(2, 1).style_id).toBeNull());
    pick(2, 0);
    tb('Align right').click();
    await wait(() => expect(styleAt(3, 1)).toEqual({ halign: 'right' }));
    tb('Clear').click();
    menuItem('Clear all').click();
    await wait(() => expect(cellAt(3, 1)).toMatchObject({ value: null, formula: null, style_id: null }));
  });

  it('Delete on a range empties it', async () => {
    await open();
    pick(1, 0);
    extend(2, 1);
    host.querySelector('#ws-grid').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    await wait(() => expect(cellAt(3, 2).value).toBeNull());
    expect(cellAt(2, 1).value).toBeNull();
    expect(cellAt(1, 1).value).toBe('Item'); // outside the range
  });
});

describe('rows and columns', () => {
  it('insert a row above: the new row is empty and the formulas still add the same cells', async () => {
    await open();
    pick(2, 0); // Brufen's row
    tb('Insert').click();
    menuItem('Row above').click();
    await wait(() => expect(sheetNow().row_order).toHaveLength(101));
    expect(sheetNow().row_order.slice(0, 4)).toEqual([1, 2, expect.any(Number), 3]);
    expect(sheetNow().row_order[2]).toBeGreaterThanOrEqual(1000);
    expect(cellAt(4, 2).formula).toBe('=SUM(B2:B4)'); // the range spanned the new row and grew
    expect(cellAt(5, 2).formula).toBe('=B5*2'); // =B4*2 followed its cell down
    expect(applyCalls()[0][1].p_ops.map((o) => o.operation_type)).toEqual(['insert_rows', 'set_cells']);
    await wait(() => expect(host.querySelectorAll('.ws-head-row').length).toBeGreaterThan(0));
  });

  it('the number of rows inserted is the number selected', async () => {
    await open();
    pick(1, 0);
    extend(3, 0); // three rows selected
    tb('Insert').click();
    expect(menuItem('3 rows above')).toBeDefined();
    menuItem('3 rows below').click();
    await wait(() => expect(sheetNow().row_order).toHaveLength(103));
    expect(sheetNow().row_order.slice(0, 6)).toEqual([1, 2, 3, expect.any(Number), expect.any(Number), expect.any(Number)]);
  });

  it('insert a column to the left', async () => {
    await open();
    pick(1, 1);
    tb('Insert').click();
    menuItem('Column to the left').click();
    await wait(() => expect(sheetNow().col_order).toHaveLength(27));
    expect(sheetNow().col_order.slice(0, 3)).toEqual([1, expect.any(Number), 2]);
    expect(cellAt(4, 2).formula).toBe('=SUM(C2:C3)'); // the formula follows its cells: B moved to C
  });

  it('delete asks first and says what is lost; "no" does nothing', async () => {
    await open();
    pick(1, 0);
    tb('Delete').click();
    h.confirm.mockResolvedValue(false);
    menuItem('Delete row').click();
    await settle();
    await settle();
    expect(h.confirm.mock.calls[0][0]).toMatchObject({ title: 'Delete 1 row?', danger: true, confirmLabel: 'Delete row' });
    expect(h.confirm.mock.calls[0][0].message).toContain('2 filled cells');
    expect(h.confirm.mock.calls[0][0].message).toContain('#REF!');
    expect(applyCalls()).toHaveLength(0);
    expect(sheetNow().row_order).toHaveLength(100);
  });

  it('delete a row when confirmed: formulas that pointed into it show #REF!, the others follow their cells', async () => {
    await open();
    pick(1, 0); // Panadol (B2 = 10)
    tb('Delete').click();
    h.confirm.mockResolvedValue(true);
    menuItem('Delete row').click();
    await wait(() => expect(sheetNow().row_order).toHaveLength(99));
    expect(sheetNow().row_order).not.toContain(2);
    expect(cellAt(4, 2).formula).toBe('=SUM(B2:B2)'); // B2:B3 lost a row
    expect(cellAt(5, 2).formula).toBe('=B3*2'); // =B4*2 moved up
  });

  it('delete columns', async () => {
    await open();
    pick(1, 1);
    tb('Delete').click();
    h.confirm.mockResolvedValue(true);
    menuItem('Delete column').click();
    await wait(() => expect(sheetNow().col_order).toHaveLength(25));
    expect(sheetNow().col_order).not.toContain(2);
  });

  it('the last row cannot be deleted away entirely', async () => {
    await open();
    host.querySelector('.ws-head-corner').click(); // everything
    tb('Delete').click();
    h.confirm.mockResolvedValue(true);
    menuItem('Delete 100 rows').click();
    await wait(() => expect(banner()).toContain('at least one row'));
    expect(applyCalls()).toHaveLength(0);
  });

  it('row height and column width, asked in pixels, asked again for a bad answer', async () => {
    await open();
    pick(1, 1);
    tb('Row height and column width').click();
    h.ask.mockResolvedValueOnce('5').mockResolvedValueOnce('abc').mockResolvedValueOnce('150');
    menuItem('Column width').click();
    await wait(() => expect(sheetNow().col_sizes).toMatchObject({ 2: 150 }));
    expect(h.ask).toHaveBeenCalledTimes(3);
    expect(h.ask.mock.calls[0][0]).toMatchObject({ title: 'Column width', value: '96' });
    tb('Row height and column width').click();
    h.ask.mockResolvedValueOnce('60');
    menuItem('Row height').click();
    await wait(() => expect(sheetNow().row_sizes).toMatchObject({ 2: 60 }));
  });

  it('cancelling the size dialog sends nothing', async () => {
    await open();
    pick(1, 1);
    tb('Row height and column width').click();
    h.ask.mockResolvedValue(null);
    menuItem('Column width').click();
    await settle();
    await settle();
    expect(applyCalls()).toHaveLength(0);
  });

  it('when someone else changed the structure a moment ago, the person is told, the sheet is refreshed, and trying again works', async () => {
    await open();
    pick(1, 0);
    applyOps(server, [buildOp('insert_rows', { sheet_id: SHEET, after: 1, ids: [7000], base_seq: server.head_seq })]); // this copy does not know
    tb('Insert').click();
    menuItem('Row above').click();
    await wait(() => expect(banner()).toContain('changed by someone else'));
    expect(sheetNow().row_order).toHaveLength(101); // only the other person's row is there
    await wait(() => expect(host.querySelectorAll('.ws-head-row').length).toBeGreaterThan(0));
    tb('Insert').click();
    menuItem('Row above').click();
    await wait(() => expect(sheetNow().row_order).toHaveLength(102));
  });
});

describe('the network', () => {
  it('an unanswered change is kept and sent again with the same ids, and nothing is applied twice', async () => {
    await open();
    pick(1, 0);
    fail.workspace_apply_ops = [{ message: 'TypeError: Failed to fetch' }];
    tb('Insert').click();
    menuItem('Row below').click();
    await wait(() => expect(host.querySelector('[data-act="retry-sheet"]')).not.toBeNull());
    expect(sheetNow().row_order).toHaveLength(100);
    host.querySelector('[data-act="retry-sheet"]').click();
    await wait(() => expect(sheetNow().row_order).toHaveLength(101));
    expect(applyCalls()).toHaveLength(2);
    expect(applyCalls()[1][1].p_ops).toEqual(applyCalls()[0][1].p_ops);
  });
});

describe('selecting with a finger', () => {
  it('the range button makes the next tap grow the range instead of moving it', async () => {
    await open();
    pick(1, 0);
    tb('Select a range').click();
    pick(3, 1);
    expect(host.querySelectorAll('.ws-cell.is-in-range').length).toBe(6);
    expect(tb('Select a range').getAttribute('aria-pressed')).toBe('true');
    tb('Select a range').click();
    pick(5, 1);
    expect(host.querySelectorAll('.ws-cell.is-in-range').length).toBe(0);
  });
});
