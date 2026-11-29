// @vitest-environment jsdom
// Home "Quick product search": who sees it, what it matches, what it shows, and that it reuses Inventory's one local copy.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const STOCK_COLS = ['code', 'name', 'qty', 'price', 'company', 'generic', 'supplier', 'pack', 'created', 'received', 'sold', 'packValid'];
const SALES_COLS = ['code', 'n0', 'n30', 'n60', 'n90', 'vi0', 'vi30', 'vi60', 'vi90', 've0', 've30', 've60', 've90', 'tax', 'taxable'];
const server = vi.hoisted(() => ({ products: [], calls: [], mode: 'ok' }));

vi.mock('../../js/modules/inventory/data/feed.js', () => {
  const page = (cols, rows) => ({
    reset: false,
    cols,
    rows,
    removed: [],
    next: rows.length,
    done: true,
    seq: rows.length,
    activeCount: server.products.length,
  });
  return {
    PAGE: 1000,
    latestSync: async () => {
      server.calls.push('latest');
      if (server.mode === 'down') throw new TypeError('Failed to fetch');
      if (server.mode === 'denied') throw Object.assign(new Error('not allowed'), { code: '42501' });
      const n = server.products.length;
      return {
        synced_at: '2026-11-12T12:00:00Z',
        item_count: n,
        source: 'dropbox',
        seq_stock: n,
        seq_sales: n,
        active_count: n,
        schema_version: 1,
      };
    },
    changesStock: async () => {
      server.calls.push('stock');
      return page(
        STOCK_COLS,
        server.products.map((p) => STOCK_COLS.map((c) => p[c])),
      );
    },
    changesSales: async () => {
      server.calls.push('sales');
      return page(
        SALES_COLS,
        server.products.map((p) => SALES_COLS.map((c) => (c === 'code' ? p.code : (p[c] ?? 0)))),
      );
    },
  };
});
vi.mock('../../js/core/supabase.js', () => ({ db: () => ({ auth: { onAuthStateChange: () => {} } }) }));

const product = (code, name, over = {}) => ({
  code,
  name,
  qty: 10,
  price: 25,
  company: 'Acme',
  generic: '',
  supplier: 'Sup One',
  pack: 10,
  created: '2025-01-01',
  received: '2026-10-01',
  sold: '2026-11-01',
  n30: 4,
  n90: 12,
  ...over,
});

const OWNER = { user_id: 'u-owner', permissions: ['inventory.search', 'inventory.view'] };
const STAFF = { user_id: 'u-staff', permissions: ['inventory.search'] };
const NONE = { user_id: 'u-none', permissions: ['inventory.view'] }; // can view reports but not search: must not get the Home search

async function open(ctx) {
  const { startQuickSearch } = await import('../../js/modules/home/ui/quick-search.js');
  const host = document.createElement('div');
  document.body.append(host);
  const handle = startQuickSearch({ host, ctx });
  if (handle) await vi.waitFor(() => expect(host.querySelector('#qs-status').textContent).toMatch(/products|No product/));
  return host;
}
const type = (host, text) => {
  const input = host.querySelector('#qs-q');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const names = (host) => [...host.querySelectorAll('.qs-item strong')].map((n) => n.textContent);
const pick = (host, code) => host.querySelector(`[data-qs-pick="${code}"]`).click();

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '';
  server.calls = [];
  server.mode = 'ok';
  server.products = [
    product('P1', 'Panadol Tablet', { generic: 'Paracetamol', company: 'GSK', supplier: 'Alpha Traders' }),
    product('P2', 'Brufen Syrup <script>alert(1)</script>', { generic: 'Ibuprofen', company: 'Abbott' }),
    product('P3', 'Zinc Drops', { qty: 0, supplier: 'Beta Distribution' }),
    product('P4', 'Pana Cream', { qty: 7, company: 'GSK' }),
  ];
});

describe('Home quick search: permissions', () => {
  it('draws nothing and downloads nothing without inventory.search', async () => {
    const host = await open(NONE);
    expect(host.innerHTML).toBe('');
    expect(server.calls).toEqual([]);
    const { startQuickSearch } = await import('../../js/modules/home/ui/quick-search.js');
    expect(startQuickSearch({ host, ctx: { user_id: 'x', permissions: [] } })).toBeNull();
    expect(startQuickSearch({ host, ctx: { user_id: 'x' } })).toBeNull();
    expect(server.calls).toEqual([]);
  });

  it('a person with inventory.search but not inventory.view sees product details and never sales, and never downloads them', async () => {
    const host = await open(STAFF);
    type(host, 'panadol');
    pick(host, 'P1');
    const card = host.querySelector('.qs-detail').textContent;
    expect(card).toContain('Panadol Tablet');
    expect(card).not.toMatch(/Sold|Last sold/);
    expect(host.querySelector('.qs-sales')).toBeNull();
    expect(server.calls).not.toContain('sales');
  });

  it('a person with inventory.view also sees the sales figures', async () => {
    const host = await open(OWNER);
    type(host, 'panadol');
    pick(host, 'P1');
    const sales = host.querySelector('.qs-sales').textContent.replace(/\s+/g, ' ');
    expect(sales).toContain('Sold, last 30 days 4');
    expect(sales).toContain('Sold, last 90 days 12');
    expect(sales).toContain('Last sold 01 Nov 2026');
    expect(server.calls).toContain('sales');
  });
});

describe('Home quick search: matching', () => {
  it('matches name, generic, code, company and supplier, best first, with no network call per keystroke', async () => {
    const host = await open(OWNER);
    server.calls.length = 0;
    type(host, 'pana');
    expect(names(host)).toEqual(['Panadol Tablet', 'Pana Cream']);
    type(host, 'paracetamol');
    expect(names(host)).toEqual(['Panadol Tablet']); // generic
    type(host, 'P3');
    expect(names(host)).toContain('Zinc Drops'); // code
    type(host, 'abbott');
    expect(names(host)[0]).toContain('Brufen'); // company
    type(host, 'beta distribution');
    expect(names(host)).toEqual(['Zinc Drops']); // supplier
    type(host, 'no such thing');
    expect(host.textContent).toContain('Nothing matches');
    expect(server.calls).toEqual([]);
  });

  it('stays quiet until something is typed, and shows at most 8 with a link to the rest', async () => {
    server.products = Array.from({ length: 30 }, (_, i) => product(`C${String(i).padStart(2, '0')}`, `Cough ${i}`));
    const host = await open(OWNER);
    expect(host.querySelector('#qs-out').innerHTML).toBe('');
    type(host, 'cough');
    expect(host.querySelectorAll('.qs-item')).toHaveLength(8);
    expect(host.querySelector('#qs-out a').getAttribute('href')).toBe('#/inventory');
    expect(host.querySelector('#qs-out').textContent).toContain('30 match');
  });

  it('shows product text as text, never as markup', async () => {
    const host = await open(OWNER);
    type(host, 'brufen');
    expect(names(host)[0]).toBe('Brufen Syrup <script>alert(1)</script>');
    pick(host, 'P2');
    expect(host.querySelector('.qs-detail h3').textContent).toBe('Brufen Syrup <script>alert(1)</script>');
    expect(host.querySelector('script')).toBeNull();
  });
});

describe('Home quick search: details', () => {
  it('shows name, code, generic, company, supplier, stock and retail price, and can be closed', async () => {
    const host = await open(OWNER);
    type(host, 'panadol');
    pick(host, 'P1');
    const t = host.querySelector('.qs-detail').textContent;
    for (const want of ['Panadol Tablet', 'P1', 'Paracetamol', 'GSK', 'Alpha Traders', '10', 'in stock', 'retail price', '25'])
      expect(t).toContain(want);
    host.querySelector('[data-qs-close]').click();
    expect(host.querySelector('.qs-detail')).toBeNull();
    expect(names(host)).toContain('Panadol Tablet'); // back to the matches, still typed
  });

  it('leaves out fields a product does not have', async () => {
    const host = await open(OWNER);
    type(host, 'zinc');
    pick(host, 'P3');
    expect(host.querySelector('.qs-detail').textContent).not.toContain('Generic');
  });
});

describe('Home quick search: the one local copy', () => {
  it('uses Inventory’s copy: a second open makes one small call and no data download', async () => {
    await open(OWNER);
    document.body.innerHTML = '';
    server.calls = [];
    const host = await open(OWNER);
    type(host, 'zinc');
    expect(names(host)).toEqual(['Zinc Drops']);
    expect(server.calls.filter((c) => c !== 'latest')).toEqual([]);
  });

  it('works offline from the saved copy', async () => {
    await open(OWNER);
    document.body.innerHTML = '';
    server.mode = 'down';
    const host = await open(OWNER);
    type(host, 'zinc');
    expect(names(host)).toEqual(['Zinc Drops']);
  });

  it('removes the copy and says so when access is withdrawn', async () => {
    const host = await open(OWNER);
    server.mode = 'denied';
    host.querySelector('[data-qs-refresh]').click();
    await vi.waitFor(() => expect(host.querySelector('#qs-status').textContent).toContain('no longer have access'));
    type(host, 'zinc');
    expect(host.querySelectorAll('.qs-item')).toHaveLength(0);
  });

  it('another person on the same phone never sees the first person’s copy', async () => {
    await open(OWNER);
    document.body.innerHTML = '';
    server.mode = 'down';
    const host = await open(STAFF);
    type(host, 'zinc');
    expect(host.querySelectorAll('.qs-item')).toHaveLength(0);
  });
});
