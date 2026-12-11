// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const STOCK_COLS = ['code', 'name', 'qty', 'price', 'company', 'generic', 'supplier', 'pack', 'created', 'received', 'sold', 'packValid'];
const SALES_COLS = ['code', 'n0', 'n30', 'n60', 'n90', 'vi0', 'vi30', 'vi60', 'vi90', 've0', 've30', 've60', 've90', 'tax', 'taxable'];

const srv = vi.hoisted(() => ({
  products: [],
  transit: {},
  retained: [],
  settings: { misc: 0, ho_value: null },
  calls: [],
  history: [],
  requestError: null,
  statusAnswer: { status: 'done' },
  syncAnswer: { ok: true },
  failRetain: false,
  downloads: [],
}));

vi.mock('../../js/modules/inventory/data/feed.js', () => {
  const page = (cols, rows) => ({
    reset: false,
    cols,
    rows,
    removed: [],
    next: rows.length,
    done: true,
    seq: rows.length,
    activeCount: srv.products.length,
  });
  return {
    PAGE: 1000,
    latestSync: async () => ({
      synced_at: '2026-11-14T10:00:00Z',
      item_count: srv.products.length,
      source: 'dropbox',
      seq_stock: srv.products.length,
      seq_sales: srv.products.length,
      active_count: srv.products.length,
      schema_version: 1,
    }),
    changesStock: async () =>
      page(
        STOCK_COLS,
        srv.products.map((p) => STOCK_COLS.map((c) => p[c])),
      ),
    changesSales: async () =>
      page(
        SALES_COLS,
        srv.products.map((p) => SALES_COLS.map((c) => (c === 'code' ? p.code : (p[c] ?? 0)))),
      ),
    inTransit: async () => srv.transit,
    coverSummary: async () => ({}),
    excessState: async () => ({ retained: srv.retained.map((n) => ({ name_key: n.toLowerCase(), name: n })), settings: srv.settings }),
    setRetained: async (name, on) => {
      srv.calls.push(['retain', name, on]);
      if (srv.failRetain) throw new Error('down');
    },
    saveExcessSettings: async (misc, ho) => {
      srv.calls.push(['settings', misc, ho]);
      srv.settings = { misc, ho_value: ho };
    },
    syncHistory: async () => srv.history,
    requestStockUpdate: async (id) => {
      srv.calls.push(['request', id]);
      if (srv.requestError) throw srv.requestError;
      return { id };
    },
    stockUpdateStatus: async () => srv.statusAnswer,
    syncNow: async (body) => {
      srv.calls.push(['sync', body]);
      return srv.syncAnswer;
    },
  };
});
vi.mock('../../js/modules/inventory/data/prefs.js', () => ({ loadSettings: async (_k, d) => ({ ...d }), saveSettings: () => {} }));
vi.mock('../../js/shared/chartjs.js', () => ({
  PALETTE: ['#0e8074', '#2563eb'],
  chartTheme: () => ({ text: '#000', grid: '#ccc', primary: '#123456' }),
  loadChartJs: async () => {
    if (srv.chartGate) await srv.chartGate; // a test can hold the library back, as a slow connection would
    if (srv.chartFail) throw new Error('offline'); // or make it fail to load
    return class FakeChart {
      constructor(canvas, config) {
        if (srv.inUse.has(canvas.id)) throw new Error('Canvas is already in use'); // what Chart.js does
        srv.inUse.add(canvas.id);
        this.id = canvas.id;
        srv.charts.push({ id: canvas.id, type: config.type, labels: config.data.labels, color: config.data.datasets[0].backgroundColor });
      }
      destroy() {
        srv.inUse.delete(this.id);
        srv.destroyed += 1;
      }
    };
  },
}));
srv.charts = [];
srv.destroyed = 0;
srv.inUse = new Set();
srv.chartGate = null;
srv.chartFail = false;

const ago = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const prod = (code, over = {}) => ({
  code,
  name: `Item ${code}`,
  qty: 10,
  price: 10,
  company: 'Acme',
  generic: '',
  supplier: 'Sup A',
  pack: 10,
  created: ago(500),
  received: ago(30),
  sold: ago(5),
  packValid: true,
  n0: 0,
  n30: 0,
  n60: 0,
  n90: 0,
  ...over,
});

const OWNER = { user_id: 'u-owner', permissions: ['inventory.search', 'inventory.view', 'inventory.sync'] };
const STAFF = { user_id: 'u-staff', permissions: ['inventory.search'] };

async function open(path, ctx = OWNER) {
  const { mount } = await import(`../../js/modules/inventory/ui/${path}.js`);
  const el = document.createElement('div');
  document.body.append(el);
  await mount(el, { ctx, route: {}, modules: [] });
  return el;
}
const names = (el) => [...el.querySelectorAll('.inv-row strong')].map((n) => n.textContent);
const click = (el, sel) => el.querySelector(sel).click();
const tick = () => new Promise((r) => setTimeout(r, 0));
const pick = (el, sel, value) => {
  const n = el.querySelector(sel);
  n.value = value;
  n.dispatchEvent(new Event('change', { bubbles: true }));
};
const typeIn = (el, sel, value) => {
  const n = el.querySelector(sel);
  n.value = value;
  n.dispatchEvent(new Event('input', { bubbles: true }));
};
const readDownload = async () => {
  const blob = srv.downloads.at(-1);
  return new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsText(blob);
  });
};

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '';
  srv.calls = [];
  srv.charts = [];
  srv.destroyed = 0;
  srv.inUse = new Set();
  srv.chartGate = null;
  srv.chartFail = false;
  srv.downloads = [];
  srv.transit = {};
  srv.retained = [];
  srv.settings = { misc: 0, ho_value: null };
  srv.history = [];
  srv.requestError = null;
  srv.statusAnswer = { status: 'done' };
  srv.syncAnswer = { ok: true };
  srv.failRetain = false;
  srv.products = [
    prod('NS1', { sold: '', received: ago(200), qty: 25, pack: 10, price: 4 }), // never sold: 2 whole packs = 20 units
    prod('DS1', { sold: ago(150), received: ago(150), qty: 30, pack: 10, price: 5, n90: 0 }), // dead stock
    prod('EX1', { qty: 400, pack: 10, price: 2, n60: 60, n90: 90, n30: 30 }), // 400 days of cover at 1 a day
    prod('RO1', { qty: 5, n60: 60, n90: 90, n30: 30, supplier: 'Sup A', price: 3 }), // 5 days of cover: reorder
    prod('RO2', { qty: 0, n60: 30, n90: 45, n30: 15, supplier: 'Sup B', price: 7 }), // zero stock that sells
    prod('ZERO', { qty: 0, sold: '' }),
    prod('PK', { qty: 50, pack: 1, packValid: false, sold: '', received: ago(300), price: 2 }), // unusable pack size
    prod('OK', { qty: 50, n60: 60, n90: 90, n30: 30 }), // 50 days of cover: fine
    prod('EXY', { qty: 400, pack: 10, price: 2, n60: 60, n90: 90, n30: 30, created: ago(30) }), // oversupplied but only 30 days old
  ];
  globalThis.URL.createObjectURL = vi.fn((b) => {
    srv.downloads.push(b);
    return 'blob:x';
  });
  globalThis.URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
});

describe('Stock Ledger', () => {
  it('opens on Never sold with the count and the whole-pack value', async () => {
    const el = await open('ledger');
    expect(names(el)).toEqual(['Item NS1']);
    expect(el.querySelector('.inv-total').textContent).toContain('1');
    expect(el.querySelector('.inv-total').textContent).toContain('80'); // 2 whole packs x 10 units x Rs 4
    expect(el.textContent).toContain('2 whole packs + 5 loose');
  });

  it('switches tabs: Dead stock, Excess (standard view), Zero stock, Pack issues', async () => {
    const el = await open('ledger');
    click(el, '[data-tab="deadStock"]');
    expect(names(el)).toEqual(['Item DS1']);
    click(el, '[data-tab="excess"]');
    expect(names(el)).toContain('Item EX1');
    expect(names(el)).not.toContain('Item OK');
    click(el, '[data-tab="zeroStock"]');
    expect(names(el).sort()).toEqual(['Item RO2', 'Item ZERO']);
    click(el, '[data-tab="packIssues"]');
    expect(names(el)).toEqual(['Item PK']);
    expect(el.textContent).toContain('pack size missing or unusable');
  });

  it('the Excess tab has a standard view (old enough, plenty of cover) and an everything view', async () => {
    const el = await open('ledger');
    click(el, '[data-tab="excess"]');
    expect(names(el)).toContain('Item EX1');
    expect(names(el)).not.toContain('Item EXY'); // only 30 days old: left out of the standard view
    pick(el, '#led-ex', 'all');
    expect(names(el)).toContain('Item EXY');
    expect(names(el)).toContain('Item EX1');
  });

  it('the CSV holds only what the search leaves, not the whole tab', async () => {
    const el = await open('ledger');
    click(el, '[data-tab="zeroStock"]');
    typeIn(el, '#led-q', 'zero');
    expect(names(el)).toEqual(['Item ZERO']);
    click(el, '[data-act="csv"]');
    const text = await readDownload();
    expect(text).toContain('ZERO,Item ZERO');
    expect(text).not.toContain('RO2');
  });

  it('a wider window removes products from Never sold', async () => {
    const el = await open('ledger');
    expect(names(el)).toEqual(['Item NS1']);
    pick(el, '#led-win', '365');
    expect(el.querySelector('.inv-list')).toBeNull();
    expect(el.textContent).toContain('Nothing in this list');
    pick(el, '#led-win', '30');
    expect(names(el)).toEqual(['Item NS1']);
  });

  it('searches within the tab and exports exactly what is shown as CSV', async () => {
    const el = await open('ledger');
    typeIn(el, '#led-q', 'zzz nothing');
    expect(el.textContent).toContain('0 match');
    typeIn(el, '#led-q', 'ns1');
    expect(names(el)).toEqual(['Item NS1']);
    click(el, '[data-act="csv"]');
    const text = await readDownload();
    expect(text.startsWith('Code,Name,Supplier,Stock,Pack,Whole packs,Loose,Price,Value,Days since received')).toBe(true);
    const bytes = new Uint8Array(
      await new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.readAsArrayBuffer(srv.downloads.at(-1));
      }),
    );
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // a byte-order mark, so Excel reads names correctly
    expect(text).toContain('NS1,Item NS1,Sup A,25,10,2,5,4,80,200');
  });

  it('a person without sales access gets a clear message, not an empty page', async () => {
    const el = await open('ledger', STAFF);
    expect(el.textContent).toContain('needs permission to see sales figures');
    expect(el.querySelector('.inv-list')).toBeNull();
  });
});

describe('Reorder Report', () => {
  it('lists what sold and is short, grouped by supplier, with the quantity and cost to buy', async () => {
    srv.transit = { RO1: 3 };
    const el = await open('reorder');
    expect(names(el).sort()).toEqual(['Item RO1', 'Item RO2']);
    expect(el.textContent).toContain('Sup A');
    expect(el.textContent).toContain('Sup B');
    const ro1 = [...el.querySelectorAll('.inv-row')].find((r) => r.textContent.includes('Item RO1')).textContent;
    expect(ro1).toContain('In stock 5');
    expect(ro1).toContain('On the way: 3 packs');
    expect(ro1).toContain('Buy 25'); // 1 a day for 30 days of cover is 30, minus the 5 in stock
  });

  it('more cover wanted brings more products in; the cover limit is remembered as typed', async () => {
    const el = await open('reorder');
    expect(names(el)).not.toContain('Item OK');
    pick(el, '#ro-cover', '100');
    expect(names(el)).toContain('Item OK'); // 50 days of cover is under 100
  });

  it('can ungroup, switch to All low cover, search, and export CSV', async () => {
    const el = await open('reorder');
    expect(el.querySelector('.inv-group')).not.toBeNull();
    click(el, '#ro-group');
    pick(el, '#ro-group', '');
    el.querySelector('#ro-group').checked = false;
    el.querySelector('#ro-group').dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.querySelector('.inv-group')).toBeNull();
    click(el, '[data-tab="all"]');
    typeIn(el, '#ro-q', 'ro2');
    expect(names(el)).toEqual(['Item RO2']);
    click(el, '[data-act="csv"]');
    const text = await readDownload();
    expect(text).toContain('Code,Name,Supplier,In stock');
    expect(text).toContain('RO2,Item RO2,Sup B,0');
  });

  it('says so when nothing needs reordering', async () => {
    srv.products = [prod('OK', { qty: 500, n60: 60, n90: 90 })];
    const el = await open('reorder');
    expect(el.textContent).toContain('Nothing needs reordering');
  });

  it('keeps working when the units-on-the-way call fails, and says so', async () => {
    const feed = await import('../../js/modules/inventory/data/feed.js');
    const working = feed.inTransit;
    feed.inTransit = async () => {
      throw new Error('down');
    };
    try {
      const el = await open('reorder');
      expect(names(el).length).toBeGreaterThan(0);
      expect(el.textContent).toContain('Units on the way could not be loaded');
    } finally {
      feed.inTransit = working; // the mocked module is shared by the tests that follow
    }
  });
});

describe('Ledger and Reorder in the register look', () => {
  const facts = (row) => [...row.querySelectorAll('.inv-fact')].map((n) => n.textContent);
  const rowOf = (el, name) => [...el.querySelectorAll('.inv-row')].find((r) => r.textContent.includes(name));
  const selected = (el) =>
    [...el.querySelectorAll('[role="tab"]')].filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.dataset.tab);

  it('Ledger: the selected tab is announced with aria-selected and follows a click', async () => {
    const el = await open('ledger');
    expect(selected(el)).toEqual(['neverSold']);
    click(el, '[data-tab="deadStock"]');
    expect(selected(el)).toEqual(['deadStock']);
  });

  it('Ledger: the value is a ledger total with a label for what it sums, and Zero stock has none', async () => {
    const el = await open('ledger');
    expect(el.querySelector('.inv-total .ledger-total').textContent).toBe('₨ 80');
    expect(el.querySelector('.inv-total .ledger-total-label').textContent).toBe('Value');
    click(el, '[data-tab="excess"]');
    expect(el.querySelector('.inv-total .ledger-total-label').textContent).toBe('Excess value');
    click(el, '[data-tab="zeroStock"]');
    expect(el.querySelector('.inv-total .ledger-total')).toBeNull();
    expect(el.querySelector('.inv-total').textContent).toContain('2');
  });

  it('Ledger: each fact is its own item, and the row ends with the value in rupees', async () => {
    const el = await open('ledger');
    const row = rowOf(el, 'Item NS1');
    expect(facts(row)).toEqual(['25 in stock', '2 whole packs + 5 loose (pack of 10)', 'received 200 days ago']);
    expect(row.querySelector('.inv-qty b').textContent).toBe('₨ 80');
    expect(row.querySelector('.inv-meta').textContent).toContain('Sup A');
  });

  it('Reorder: the selected tab is announced with aria-selected and follows a click', async () => {
    const el = await open('reorder');
    expect(selected(el)).toEqual(['top']);
    click(el, '[data-tab="all"]');
    expect(selected(el)).toEqual(['all']);
  });

  it('Reorder: what to buy is a ledger total, and each supplier group keeps its count and value', async () => {
    const el = await open('reorder');
    expect(el.querySelector('.inv-total .ledger-total-label').textContent).toBe('To buy');
    expect(el.querySelector('.inv-total .ledger-total').textContent).toMatch(/^₨ [\d,]+$/);
    expect(el.querySelector('.inv-total').textContent).toContain('2 products to reorder');
    const groupA = [...el.querySelectorAll('.inv-group')].find((g) => g.textContent.includes('Sup A'));
    expect(groupA.textContent).toMatch(/1\s*·?\s*₨ 75/); // RO1: buy 25 at Rs 3
  });

  it('Reorder: facts are separate items, units on the way is a status word, and a grouped row leaves out the supplier', async () => {
    srv.transit = { RO1: 3 };
    const el = await open('reorder');
    const row = rowOf(el, 'Item RO1');
    expect(facts(row)).toEqual(['In stock 5', 'sold 60 in 60 days', '5 days of cover']);
    expect(row.querySelector('.status-word').textContent).toBe('On the way: 3 packs');
    expect(row.querySelector('.inv-meta').textContent).not.toContain('Sup A');
    el.querySelector('#ro-group').checked = false;
    el.querySelector('#ro-group').dispatchEvent(new Event('change', { bubbles: true }));
    expect(rowOf(el, 'Item RO1').querySelector('.inv-meta').textContent).toContain('Sup A');
  });

  it('Reorder: the Top N box is only there on the Top tab', async () => {
    const el = await open('reorder');
    expect(el.querySelector('#ro-topn-box').hidden).toBe(false);
    click(el, '[data-tab="all"]');
    expect(el.querySelector('#ro-topn-box').hidden).toBe(true);
    click(el, '[data-tab="top"]');
    expect(el.querySelector('#ro-topn-box').hidden).toBe(false);
  });

  it('Reorder: "Other windows" opens and lists every window', async () => {
    const el = await open('reorder');
    const details = rowOf(el, 'Item RO1').querySelector('details');
    expect(details.open).toBe(false);
    details.querySelector('summary').click();
    expect(details.open).toBe(true);
    expect(details.querySelectorAll('li')).toHaveLength(3); // 30, 60 and 90 days
    expect(details.textContent).toContain('30 days');
  });
});

describe('Excess Working', () => {
  it('shows the corrected excess in whole packs and the list behind it', async () => {
    const el = await open('excess');
    expect(el.querySelector('#ex-summary').textContent).toContain('Excess (whole packs)');
    expect(names(el)).toContain('Item EX1');
    expect(el.textContent).toMatch(/whole pack/);
  });

  it('retaining a product moves its value out of the excess, shared through the database', async () => {
    const el = await open('excess');
    const before = el.querySelector('#ex-summary .inv-kpi b').textContent;
    el.querySelector('[data-retain="Item EX1"]').click();
    await tick();
    expect(srv.calls).toContainEqual(['retain', 'Item EX1', true]);
    expect(el.querySelector('#ex-summary .inv-kpi b').textContent).not.toBe(before);
    expect(el.textContent).toContain('Stop retaining');
  });

  it('puts the screen back and says so when the change could not be saved', async () => {
    srv.failRetain = true;
    const el = await open('excess');
    el.querySelector('[data-retain="Item EX1"]').click();
    await tick();
    await tick();
    expect(el.textContent).toContain('Could not save that change');
    expect(el.textContent).not.toContain('Stop retaining');
  });

  it('shows retained names that were saved on another device', async () => {
    srv.retained = ['Item EX1'];
    const el = await open('excess');
    expect(el.textContent).toContain('Stop retaining');
  });

  it('saves misc and the head-office value, and shows the variance', async () => {
    const el = await open('excess');
    el.querySelector('#ex-misc').value = '500';
    el.querySelector('#ex-ho').value = '12000';
    click(el, '[data-act="save"]');
    await tick();
    expect(srv.calls).toContainEqual(['settings', 500, 12000]);
    expect(el.textContent).toContain('Saved.');
    expect(el.querySelector('#ex-summary').textContent).toContain('Head office minus this list');
  });

  it('refuses a negative amount without calling the server', async () => {
    const el = await open('excess');
    el.querySelector('#ex-misc').value = '-5';
    click(el, '[data-act="save"]');
    await tick();
    expect(srv.calls.some((c) => c[0] === 'settings')).toBe(false);
    expect(el.textContent).toContain('amounts of zero or more');
  });

  it('exports the working list', async () => {
    const el = await open('excess');
    click(el, '[data-act="csv"]');
    const text = await readDownload();
    expect(text).toContain('Code,Name,Company,Excess units,Pack size');
    expect(text).toContain('EX1,Item EX1');
  });
});

describe('Excess Working in the register look', () => {
  it('the headline is a ledger total, and the retain action moves it', async () => {
    const el = await open('excess');
    const total = () => el.querySelector('#ex-summary .ledger-total').textContent;
    expect(el.querySelector('#ex-summary .ledger-total-label').textContent).toBe('Excess (whole packs)');
    expect(total()).toMatch(/^₨ [\d,]+$/);
    const before = total();
    el.querySelector('[data-retain="Item EX1"]').click();
    await tick();
    expect(total()).not.toBe(before);
  });

  it('the other figures are ruled lines, each with its figure in a <b>', async () => {
    const el = await open('excess');
    const lines = [...el.querySelectorAll('#ex-summary .inv-kpi')];
    expect(lines.map((l) => l.querySelector('span').textContent)).toEqual(['After misc', 'Retained', 'Loose / small', 'Top 10 products']);
    for (const l of lines) expect(l.querySelector('b').textContent).toMatch(/^₨ [\d,]+$/);
  });

  it('a negative head-office variance is written in brackets and red', async () => {
    const el = await open('excess');
    el.querySelector('#ex-ho').value = '0';
    click(el, '[data-act="save"]');
    await tick();
    const line = [...el.querySelectorAll('#ex-summary .inv-kpi')].find((l) => l.textContent.includes('Head office minus this list'));
    expect(line.querySelector('b').textContent).toMatch(/^\(₨ [\d,]+\)$/);
    expect(line.classList.contains('neg')).toBe(true);
  });

  it('shows the status as a status word: Excess is attention, Retained is open', async () => {
    const el = await open('excess');
    const word = (name) => [...el.querySelectorAll('.inv-row')].find((r) => r.textContent.includes(name)).querySelector('.status-word');
    expect(word('Item EX1').textContent).toBe('Excess');
    expect(word('Item EX1').classList.contains('is-attention')).toBe(true);
    el.querySelector('[data-retain="Item EX1"]').click();
    await tick();
    expect(word('Item EX1').textContent).toBe('Retained');
    expect(word('Item EX1').classList.contains('is-open')).toBe(true);
    expect(el.querySelector('.inv-badge')).toBeNull();
  });

  it('the status tabs announce the selected one and follow a click', async () => {
    const el = await open('excess');
    const selected = () =>
      [...el.querySelectorAll('#ex-status [role="tab"]')]
        .filter((b) => b.getAttribute('aria-selected') === 'true')
        .map((b) => b.dataset.status);
    expect(selected()).toEqual(['All']);
    click(el, '[data-status="Excess"]');
    expect(selected()).toEqual(['Excess']);
  });

  it('the two filter numbers are labelled controls of their own, not buried in the checkbox sentence', async () => {
    const el = await open('excess');
    for (const [box, num] of [
      ['#ex-age-on', '#ex-age'],
      ['#ex-cover-on', '#ex-cover'],
    ]) {
      expect(el.querySelector(box)).not.toBeNull();
      expect(el.querySelector(num).closest('label')).toBeNull();
      expect(el.querySelector(num).getAttribute('aria-label')).toMatch(/days/i);
    }
    const shown = () => el.querySelector('.inv-total-count b').textContent;
    expect(Number(shown())).toBeGreaterThan(0);
    el.querySelector('#ex-age-on').checked = true;
    el.querySelector('#ex-age-on').dispatchEvent(new Event('change', { bubbles: true }));
    el.querySelector('#ex-age').value = '3650'; // no product is ten years old
    el.querySelector('#ex-age').dispatchEvent(new Event('change', { bubbles: true }));
    expect(shown()).toBe('0'); // the list was redrawn with the new number
  });

  it('each Retain button names its product, so a list of them is not a list of identical buttons', async () => {
    const el = await open('excess');
    const b = el.querySelector('[data-retain="Item EX1"]');
    expect(b.getAttribute('aria-label')).toBe('Retain Item EX1');
  });

  it('each fact is its own item', async () => {
    const el = await open('excess');
    const row = [...el.querySelectorAll('.inv-row')].find((r) => r.textContent.includes('Item EX1'));
    const facts = [...row.querySelectorAll('.inv-fact')].map((n) => n.textContent);
    expect(facts).toHaveLength(3);
    expect(facts[1]).toMatch(/whole packs? \(pack of 10\)/);
    expect(facts[2]).toMatch(/days of cover$/);
  });
});

describe('Health', () => {
  it('shows the four headline numbers and draws two bar charts', async () => {
    const el = await open('health');
    await vi.waitFor(() => expect(srv.charts.length).toBe(2));
    expect(srv.destroyed).toBe(0);
    click(el, '[data-act="refresh"]'); // a second draw: the first charts must be destroyed, not piled up
    await vi.waitFor(() => expect(srv.charts.length).toBe(4));
    expect(srv.destroyed).toBe(2);
    expect(el.querySelector('#hl-kpis').textContent).toContain('Stock value');
    expect(el.querySelector('#hl-kpis').textContent).toContain('To reorder');
    expect(el.querySelector('#hl-kpis').textContent).toContain('Not sold (whole packs)');
    expect(el.querySelector('#hl-kpis').textContent).toContain('Excess');
    expect(srv.charts.slice(2).map((c) => c.type)).toEqual(['bar', 'bar']);
  });

  it('the Negative stock button lists only below-zero products, most negative value first', async () => {
    srv.products.push(prod('NEG1', { qty: -2, price: 10 }), prod('NEG2', { qty: -5, price: 100 }));
    const el = await open('health');
    await vi.waitFor(() => expect(el.querySelector('[data-act="negative"]').textContent).toContain('(2)'));
    click(el, '[data-act="negative"]');
    expect(names(el)).toEqual(['Item NEG2', 'Item NEG1']);
    click(el, '[data-flag="all"]');
    expect(names(el).length).toBeGreaterThan(2);
  });

  it('filters the product list by class and by search', async () => {
    const el = await open('health');
    click(el, '[data-flag="reorder"]');
    expect(names(el).sort()).toEqual(['Item RO1']); // RO2 has no stock, so it is "zero stock", the more urgent class
    click(el, '[data-flag="zeroStock"]');
    expect(names(el)).toContain('Item RO2');
    click(el, '[data-flag="all"]');
    typeIn(el, '#hl-q', 'ex1');
    expect(names(el)).toEqual(['Item EX1']);
  });

  it('loads the chart library only on this page', async () => {
    await open('overview');
    expect(srv.charts).toEqual([]);
  });
});

describe('Health in the register look', () => {
  const rowOf = (el, name) => [...el.querySelectorAll('.inv-row')].find((r) => r.textContent.includes(name));

  it('has no doughnut, and both bar charts read their colour from the theme at draw time', async () => {
    const el = await open('health');
    await vi.waitFor(() => expect(srv.charts.length).toBe(2));
    expect(el.querySelector('#hl-flags')).toBeNull();
    expect(srv.charts.map((c) => c.color)).toEqual(['#123456', '#123456']); // chartTheme().primary, not a literal
  });

  it('gives each chart an image role with its name, so a screen reader reads it', async () => {
    const el = await open('health');
    await vi.waitFor(() => expect(srv.charts.length).toBe(2));
    expect([...el.querySelectorAll('canvas')].map((n) => [n.getAttribute('role'), !!n.getAttribute('aria-label')])).toEqual([
      ['img', true],
      ['img', true],
    ]);
  });

  it('keeps the chart canvases when the library fails to load, so a later Refresh brings the charts back', async () => {
    srv.chartFail = true;
    const el = await open('health');
    await vi.waitFor(() => expect(el.querySelector('.inv-chart-note:not([hidden])')).not.toBeNull());
    expect(el.querySelectorAll('canvas')).toHaveLength(2);
    srv.chartFail = false;
    click(el, '[data-act="refresh"]');
    await vi.waitFor(() => expect(srv.charts).toHaveLength(2));
    expect(el.querySelector('.inv-chart-note:not([hidden])')).toBeNull();
  });

  it('writes no style attribute anywhere on the page', async () => {
    const el = await open('health');
    await vi.waitFor(() => expect(srv.charts.length).toBe(2));
    click(el, '[data-flag="reorder"]');
    expect(el.querySelector('[style]')).toBeNull();
  });

  it('draws one set of charts when two draws overlap while the library is still loading', async () => {
    let release;
    srv.chartGate = new Promise((r) => (release = r));
    const el = await open('health');
    click(el, '[data-act="refresh"]');
    await vi.waitFor(() => expect(el.querySelector('[data-act="refresh"]').disabled).toBe(false));
    release();
    await vi.waitFor(() => expect(srv.charts.length).toBeGreaterThan(0));
    await tick();
    await tick();
    expect(srv.charts).toHaveLength(2);
    expect(srv.inUse.size).toBe(2);
  });

  it('Stock value is the ledger total; the other three are ruled lines with their product counts', async () => {
    const el = await open('health');
    expect(el.querySelector('#hl-kpis .ledger-total-label').textContent).toBe('Stock value');
    expect(el.querySelector('#hl-kpis .ledger-total').textContent).toMatch(/^₨ [\d,]+$/);
    const lines = [...el.querySelectorAll('#hl-kpis .inv-kpi')];
    expect(lines.map((l) => l.querySelector('span').textContent)).toEqual(['To reorder', 'Not sold (whole packs)', 'Excess']);
    for (const l of lines) expect(l.querySelector('small').textContent).toMatch(/\d+ products?/);
  });

  it('class words are status words: Reorder and Excess are attention, Healthy is ok, Zero stock is plain', async () => {
    const el = await open('health');
    const word = (name) => rowOf(el, name).querySelector('.status-word');
    expect(word('Item RO1').textContent).toBe('Reorder');
    expect(word('Item RO1').classList.contains('is-attention')).toBe(true);
    expect(word('Item EX1').classList.contains('is-attention')).toBe(true);
    expect(word('Item OK').textContent).toBe('Healthy');
    expect(word('Item OK').classList.contains('is-ok')).toBe(true);
    expect(word('Item ZERO').textContent).toBe('Zero stock');
    expect([...word('Item ZERO').classList].some((x) => x.startsWith('is-'))).toBe(false);
    expect(el.querySelector('.inv-badge')).toBeNull();
  });

  it('the class tabs announce the selected one and follow a click', async () => {
    const el = await open('health');
    const selected = () =>
      [...el.querySelectorAll('#hl-chips [role="tab"]')]
        .filter((b) => b.getAttribute('aria-selected') === 'true')
        .map((b) => b.dataset.flag);
    expect(selected()).toEqual(['all']);
    click(el, '[data-flag="reorder"]');
    expect(selected()).toEqual(['reorder']);
  });

  it('a negative stock value is written in brackets and red, with fractional stock kept', async () => {
    srv.products.push(prod('NEG2', { qty: -5, price: 100 }), prod('FR', { qty: 0.125, price: 8, pack: 1 }));
    const el = await open('health');
    click(el, '[data-act="negative"]');
    const fig = rowOf(el, 'Item NEG2').querySelector('.inv-qty');
    expect(fig.querySelector('b').textContent).toBe('(₨ 500)');
    expect(fig.classList.contains('neg')).toBe(true);
    click(el, '[data-flag="all"]');
    expect(rowOf(el, 'Item FR').textContent).toContain('0.125 in stock');
  });
});

describe('Sync', () => {
  it('shows the last check and the recent runs', async () => {
    srv.history = [
      {
        synced_at: '2026-11-14T10:00:00Z',
        status: 'ok',
        result: 'changed',
        item_count: 8,
        added_count: 0,
        changed_count: 3,
        removed_count: 0,
        unchanged_count: 5,
        source: 'dropbox',
        error: null,
      },
      {
        synced_at: '2026-11-14T09:00:00Z',
        status: 'failed',
        result: 'failed',
        item_count: 0,
        added_count: 0,
        changed_count: 0,
        removed_count: 0,
        unchanged_count: 0,
        source: 'dropbox',
        error: 'Dropbox fetch failed: status 500',
      },
    ];
    const el = await open('sync');
    expect(el.textContent).toContain('Last checked');
    expect(el.textContent).toContain('Updated');
    expect(el.textContent).toContain('Failed');
    expect(el.textContent).toContain('Dropbox fetch failed');
  });

  it('shows each run with a status word: Updated and No change are ok, Failed and Refused are bad', async () => {
    const run = (result, hour) => ({
      synced_at: `2026-11-14T0${hour}:00:00Z`,
      status: result === 'failed' || result === 'refused' ? 'failed' : 'ok',
      result,
      item_count: 8,
      added_count: 0,
      changed_count: 3,
      removed_count: 0,
      unchanged_count: 5,
      source: 'dropbox',
      error: result === 'refused' ? 'Would remove 30%' : null,
    });
    srv.history = [run('changed', 4), run('unchanged', 3), run('failed', 2), run('refused', 1)];
    const el = await open('sync');
    const words = [...el.querySelectorAll('.inv-row .status-word')].map((w) => [
      w.textContent,
      w.classList.contains('is-ok') ? 'ok' : w.classList.contains('is-bad') ? 'bad' : '',
    ]);
    expect(words).toEqual([
      ['Updated', 'ok'],
      ['No change', 'ok'],
      ['Failed', 'bad'],
      ['Refused', 'bad'],
    ]);
    expect(el.querySelector('.inv-row .inv-fact').textContent).toContain('8 products');
    expect(el.textContent).toContain('Would remove 30%');
    expect(el.querySelector('[style]')).toBeNull();
  });

  const GATEWAY_RUN = {
    synced_at: '2026-11-14T10:00:00Z',
    source: 'gateway',
    result: 'changed',
    status: 'ok',
    item_count: 5900,
    added_count: 1,
    changed_count: 2,
    removed_count: 0,
  };

  it('under the Gateway there is one live Sync now and no Dropbox buttons', async () => {
    srv.history = [GATEWAY_RUN];
    const el = await open('sync');
    expect(el.querySelectorAll('[data-act="sync"]').length).toBe(1);
    expect(el.querySelector('[data-act="recheck"]')).toBeNull();
    expect(el.textContent).not.toContain('Dropbox');
  });

  it('Sync now asks the shop computer and reports when it is done', async () => {
    srv.history = [GATEWAY_RUN];
    const el = await open('sync');
    click(el, '[data-act="sync"]');
    await vi.waitFor(() => expect(el.textContent).toContain('Done. 5,900 products: 1 added, 2 changed, 0 removed.'), { timeout: 6000 });
    expect(srv.calls.filter((c) => c[0] === 'request').length).toBe(1);
    expect(srv.calls.some((c) => c[0] === 'sync')).toBe(false);
  });

  it('shows a plain message when it is switched off, not allowed or too soon', async () => {
    srv.history = [GATEWAY_RUN];
    const el = await open('sync');
    for (const [code, text] of [
      ['55000', 'switched off'],
      ['42501', 'not available to you'],
      ['53400', 'Wait up to 5 minutes'],
    ]) {
      srv.requestError = { code };
      click(el, '[data-act="sync"]');
      await vi.waitFor(() => expect(el.textContent).toContain(text));
    }
  });

  it('a failed or expired request says the old data is still in place', async () => {
    srv.statusAnswer = { status: 'failed', error: 'BUSY: another run' };
    srv.history = [GATEWAY_RUN];
    const el = await open('sync');
    click(el, '[data-act="sync"]');
    await vi.waitFor(() => expect(el.textContent).toContain('previous stock data is still in place'), { timeout: 6000 });
    srv.statusAnswer = { status: 'expired' };
    click(el, '[data-act="sync"]');
    await vi.waitFor(() => expect(el.textContent).toContain('did not answer'), { timeout: 6000 });
  });

  it('on Dropbox it says so and Sync now reads the Dropbox file, not the shop computer', async () => {
    srv.history = [
      { ...GATEWAY_RUN, status: 'failed', result: 'failed' },
      { ...GATEWAY_RUN, source: 'dropbox' },
    ];
    srv.syncAnswer = { ok: true, result: 'changed', added: 1, changed: 2, removed: 0, unchanged: 5 };
    const el = await open('sync');
    expect(el.textContent).toContain('Source: Dropbox.');
    click(el, '[data-act="sync"]');
    await vi.waitFor(() => expect(el.textContent).toContain('1 added, 2 changed'));
    expect(srv.calls).toEqual([['sync', {}]]);
  });

  it('re-reads the whole Dropbox file, and says so when it has not changed', async () => {
    srv.syncAnswer = { ok: true, skipped: true, result: 'unchanged' };
    const el = await open('sync');
    click(el, '[data-act="recheck"]');
    await vi.waitFor(() => expect(el.textContent).toContain('has not changed since the last sync'));
    expect(srv.calls).toEqual([['sync', { recheck: true }]]);
  });

  it('a refused removal only syncs anyway after an explicit confirmation', async () => {
    srv.syncAnswer = { ok: false, status: 422, refused: true, wouldRemove: 2000, active: 5900 };
    const el = await open('sync');
    click(el, '[data-act="sync"]');
    await vi.waitFor(() => expect(el.textContent).toContain('would remove 2,000 of 5,900'));
    expect(srv.calls).toEqual([['sync', {}]]);
    srv.syncAnswer = { ok: true, result: 'changed', added: 0, changed: 0, removed: 2000, unchanged: 3900 };
    click(el, '[data-act="force"]');
    await vi.waitFor(() => expect(srv.calls).toContainEqual(['sync', { recheck: true, confirmRemoval: true }]));
  });

  it('a busy answer and an error from Dropbox are shown plainly', async () => {
    srv.syncAnswer = { ok: false, status: 409, error: 'busy' };
    const el = await open('sync');
    click(el, '[data-act="sync"]');
    await vi.waitFor(() => expect(el.textContent).toContain('already running'));
    srv.syncAnswer = { ok: false, status: 500, error: 'Sync failed; previous data kept' };
    click(el, '[data-act="sync"]');
    await vi.waitFor(() => expect(el.textContent).toContain('Sync failed; previous data kept'));
  });
});

describe('overview menu', () => {
  it('the owner sees links to every screen, a person with search only sees none', async () => {
    const owner = await open('overview');
    expect([...owner.querySelectorAll('.inv-menu a')].map((a) => a.getAttribute('href'))).toEqual([
      '#/inventory/ledger',
      '#/inventory/reorder',
      '#/inventory/excess',
      '#/inventory/health',
      '#/inventory/deactivated',
      '#/inventory/sync',
    ]);
    vi.resetModules();
    document.body.innerHTML = '';
    const staff = await open('overview', STAFF);
    expect(staff.querySelector('.inv-menu')).toBeNull();
  });
});

describe('Excel and PDF reports', () => {
  it('Ledger: the Excel file holds only what the tab and search leave, in a workbook with an About sheet', async () => {
    const el = await open('ledger');
    click(el, '[data-tab="deadStock"]');
    click(el, '[data-act="xlsx"]');
    const blob = srv.downloads.at(-1);
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const text = await readDownload(); // a stored zip: the XML inside is readable
    expect(text).toContain('Item DS1');
    expect(text).not.toContain('Item NS1');
    expect(text).toContain('name="Stock Ledger Dead stock"');
    expect(text).toContain('name="About"');
    expect(text).toContain('Stock data as of');
    expect(text).toContain('60-day window');
  });

  it('Reorder: Excel follows the search, and the CSV button still works next to it', async () => {
    const el = await open('reorder');
    typeIn(el, '#ro-q', 'ro2');
    click(el, '[data-act="xlsx"]');
    const text = await readDownload();
    expect(text).toContain('Item RO2');
    expect(text).not.toContain('Item RO1');
    expect(text).toContain('days of cover');
    click(el, '[data-act="csv"]');
    expect(await readDownload()).toContain('RO2,Item RO2,Sup B,0');
  });

  it('Excess Working: Excel is offered and holds the products', async () => {
    const el = await open('excess');
    click(el, '[data-act="xlsx"]');
    expect(await readDownload()).toContain('Item EX1');
  });

  it('PDF opens the print dialog with only the report, then puts the app back', async () => {
    const print = vi.fn();
    window.print = print;
    const el = await open('reorder');
    typeIn(el, '#ro-q', 'ro2');
    click(el, '[data-act="pdf"]');
    expect(print).toHaveBeenCalledTimes(1);
    const root = document.getElementById('inv-print-root');
    expect(root).not.toBeNull();
    expect(root.querySelector('h1').textContent).toBe('Reorder');
    expect(root.textContent).toContain('Item RO2');
    expect(root.textContent).not.toContain('Item RO1');
    expect(root.querySelector('.inv-print-sub').textContent).toContain('days of cover');
    expect(document.body.classList.contains('inv-printing')).toBe(true);
    expect(document.getElementById('inv-print-page').textContent).toContain('landscape');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.getElementById('inv-print-root')).toBeNull();
    expect(document.getElementById('inv-print-page')).toBeNull();
    expect(document.body.classList.contains('inv-printing')).toBe(false);
  });

  it('Excel and PDF are switched off when there is nothing to export', async () => {
    srv.products = [prod('OK', { qty: 500, n60: 60, n90: 90 })];
    const el = await open('reorder');
    for (const act of ['xlsx', 'pdf', 'csv']) expect(el.querySelector(`[data-act="${act}"]`).disabled).toBe(true);
  });
});
