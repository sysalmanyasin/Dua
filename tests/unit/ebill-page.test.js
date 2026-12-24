// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import manifest from '../../js/modules/ebill/manifest.js';

const products = [
  {
    code: 'P001',
    name: 'Panadol Tablet',
    generic: 'Paracetamol',
    company: 'GSK',
    supplier: 'Sup One',
    qty: 50,
    pack: 10,
    price: 5,
    received: '2026-10-01',
    sold: '2026-11-10',
    created: '2025-01-05',
  },
  {
    code: 'P002',
    name: 'Calpol Syrup',
    generic: 'Paracetamol',
    company: 'GSK',
    supplier: 'Sup Two',
    qty: 0,
    pack: 1,
    price: 120,
    received: '2026-09-15',
    sold: '',
    created: '2025-03-01',
  },
  {
    code: 'A100',
    name: 'Augmentin 625',
    generic: 'Amoxicillin',
    company: 'Beecham',
    supplier: 'Sup One',
    qty: 8,
    pack: 6,
    price: 90,
    received: '',
    sold: '',
    created: '2024-06-30',
  },
];
vi.mock('../../js/modules/ebill/data/products.js', () => ({
  readCopy: vi.fn(async () => ({ products, meta: { syncedAt: '2026-11-15T09:00:00Z' } })),
  refreshCopy: vi.fn(async () => ''),
  clock: () => '02:00 pm',
}));

vi.mock('../../js/modules/ebill/data/offline.js', () => ({
  registerServiceWorker: vi.fn(async () => ({ supported: false })),
  shellReady: vi.fn(async () => true),
}));
vi.mock('../../js/modules/ebill/data/api.js', () => ({
  currentUserId: vi.fn(async () => 'u1'),
  holdBill: vi.fn(async () => ({ ok: true, code: 'held' })),
  releaseHeld: vi.fn(async () => ({ ok: true })),
  listHeld: vi.fn(async () => []),
  getHeldState: vi.fn(async () => null),
  myLimits: vi.fn(async () => ({ max_pct: 10, max_amount: 1000, override: false, pin_required: true, has_pin: true })),
  offlineGrant: vi.fn(async () => ({ ok: true, secret: 'S3CRET', pin_set_at: '2026-11-01T00:00:00Z' })),
  registerDevice: vi.fn(async () => ({ ok: true, status: 'active' })),
  saveInvoice: vi.fn(async () => ({ ok: true, code: 'saved', invoice_no: 'EB-261115-00001' })),
  getReceipt: vi.fn(async () => ({
    shop_name: 'Test Pharmacy',
    tax_no: '0870213-3',
    pos_no: '99',
    footer: 'Terms apply',
    copies: 1,
    auto_print: false,
  })),
  history: vi.fn(async () => ({ rows: [], total: 0 })),
  invoiceDetail: vi.fn(async () => ({ ok: false })),
}));
vi.mock('../../js/modules/ebill/data/device.js', () => ({
  getDeviceId: () => '20000000-0000-0000-0000-000000000001',
  deviceLabel: () => 'Test device',
}));

const ctx = { user_id: 'u1', full_name: 'Test Staff', permissions: ['inventory.search'] };
const tick = () => new Promise((r) => setTimeout(r, 0));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits until `find()` returns something (not null/false), however long a busy machine takes; returns it.
const until = (find) =>
  vi.waitFor(
    () => {
      const v = find();
      if (!v) throw new Error('not there yet');
      return v;
    },
    { timeout: 5000, interval: 10 },
  );
const type = (el, v) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const key = (el, k, init = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
let el;
const leavers = []; // the function each mount returns; calling it is how the shell leaves the page
afterEach(async () => {
  // Leave the page after every test, so a draw that is still waiting for data cannot run after the test environment is closed.
  leavers.splice(0).forEach((leave) => typeof leave === 'function' && leave());
  await tick();
});
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory(); // a fresh local database per test: a late write from the previous page cannot change this one
  document.body.replaceChildren();
  el = document.createElement('div');
  document.body.append(el);
  const { mount } = await import('../../js/modules/ebill/ui/pos.js');
  leavers.push(await mount(el, { ctx }));
  await tick();
});

describe('registration', () => {
  it('is a valid, permission-gated manifest', () => {
    expect(manifest.id).toBe('ebill');
    expect(manifest.routes[0].path).toBe('/ebill');
    expect(manifest.routes[0].permission).toBe('ebill.use');
    expect(manifest.routes.map((r) => r.path)).toEqual(['/ebill', '/ebill/history', '/ebill/settings']);
    const by = Object.fromEntries(manifest.routes.map((r) => [r.path, r]));
    expect(by['/ebill/history'].anyOf).toEqual(['ebill.use', 'ebill.history_all', 'ebill.manage']);
    expect(by['/ebill/settings'].anyOf).toEqual(['ebill.set_pin', 'ebill.manage']);
  });
});

describe('billing screen', () => {
  it('shows the desktop layout: header, grid, totals and bottom controls', () => {
    for (const s of [
      '#eb-sku',
      '#eb-qty',
      '#eb-customer',
      '#eb-lines',
      '#eb-net',
      '#eb-cash',
      'input[name="eb-mode"]',
      '[data-act="help"]',
    ])
      expect(el.querySelector(s), s).not.toBeNull();
    expect(el.querySelector('#eb-sp-name').value).toBe('Test Staff');
    expect(el.querySelector('#eb-status').textContent).toBe('');
    expect(el.querySelector('.eb-bar').textContent).not.toContain('Stock copy:');
    expect(el.querySelector('.eb-sync-why')).toBeNull();
    expect(el.querySelector('.eb-top [data-act="hold"]')).toBeNull();
    expect(el.querySelector('.eb-hold [data-act="hold"]')).not.toBeNull();
    expect(el.querySelector('.eb-hold [data-act="cancel"]')).not.toBeNull();
    expect(el.querySelectorAll('.eb-lines tbody .eb-filler')).toHaveLength(8);
    expect(el.querySelector('.eb-lines thead th:last-child').textContent).toContain('Delete');
    expect(el.querySelector('#eb-sku').placeholder).toContain('F2');
  });
  it('adds a scanned or typed code and totals it', () => {
    type(el.querySelector('#eb-qty'), '3');
    const sku = el.querySelector('#eb-sku');
    sku.value = 'p001';
    key(sku, 'Enter');
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(1);
    expect(el.querySelector('#eb-net').textContent).toBe('15.00');
    expect(sku.value).toBe('');
  });
  it('warns when stock is short or missing, from the saved copy', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'P002';
    key(sku, 'Enter');
    expect(el.querySelector('.eb-warn').textContent).toMatch(/No stock on this device/);
  });
  it('calculates discounts, adjustment, cash received and change', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'A100';
    key(sku, 'Enter'); // 90
    type(el.querySelector('#eb-cdisc'), '10'); // -9
    type(el.querySelector('#eb-adj'), '-1');
    expect(el.querySelector('#eb-net').textContent).toBe('80.00');
    type(el.querySelector('#eb-cash'), '100');
    expect(el.querySelector('[data-out="change"]').textContent).toBe('20.00');
    type(el.querySelector('#eb-cash'), '50');
    expect(el.querySelector('[data-out="due"]').textContent).toBe('30.00');
  });
  it('edits a quantity in place and removes a line', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'P001';
    key(sku, 'Enter');
    const qty = el.querySelector('[data-edit="qty"]');
    type(qty, '4');
    expect(el.querySelector('#eb-net').textContent).toBe('20.00');
    expect(el.querySelector('[data-edit="qty"]')).toBe(qty); // same element: focus is not lost
    el.querySelector('[data-del]').click();
    expect(el.querySelector('#eb-net').textContent).toBe('0.00');
  });
  it('F9 focuses and selects the active row quantity, or the top quantity when no row is active', () => {
    key(document, 'F9');
    expect(document.activeElement).toBe(el.querySelector('#eb-qty'));
    const sku = el.querySelector('#eb-sku');
    sku.value = 'P001';
    key(sku, 'Enter');
    const qty = el.querySelector('[data-edit="qty"]');
    key(sku, 'F9');
    expect(document.activeElement).toBe(qty);
    expect(qty.selectionStart).toBe(0);
    expect(qty.selectionEnd).toBe(qty.value.length);
  });
  it('Enter leaves a quantity or discount box and returns to the code box, keeping what was typed', () => {
    const sku = el.querySelector('#eb-sku');
    key(document, 'F9');
    key(el.querySelector('#eb-qty'), 'Enter');
    expect(document.activeElement).toBe(sku);
    sku.value = 'P001';
    key(sku, 'Enter');
    key(sku, 'F9');
    type(document.activeElement, '4');
    key(document.activeElement, 'Enter');
    expect(document.activeElement).toBe(sku);
    expect(el.querySelector('[data-edit="qty"]').value).toBe('4');
    expect(el.querySelector('#eb-net').textContent).toBe('20.00');
    const disc = el.querySelector('[data-edit="disc"]');
    disc.focus();
    key(disc, 'Enter');
    expect(document.activeElement).toBe(sku);
  });
  it('F11 is intercepted, toggles the active pack unit and focuses its quantity', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'P001';
    key(sku, 'Enter');
    const event = new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true });
    sku.dispatchEvent(event);
    const nextQty = el.querySelector('[data-edit="qty"]');
    expect(event.defaultPrevented).toBe(true);
    expect(el.querySelector('[data-edit="unit"]').value).toBe('pack');
    expect(el.querySelector('#eb-net').textContent).toBe('50.00');
    expect(document.activeElement).toBe(nextQty);
    expect(nextQty.selectionEnd).toBe(nextQty.value.length);
  });
  it('Delete removes a focused billing row', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'P001';
    key(sku, 'Enter');
    const row = el.querySelector('tr[data-id]');
    row.focus();
    key(row, 'Delete');
    expect(el.querySelectorAll('tr[data-id]')).toHaveLength(0);
  });
  it('switching a line to pack re-prices it', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'P001';
    key(sku, 'Enter');
    const unit = el.querySelector('[data-edit="unit"]');
    unit.value = 'pack';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.querySelector('#eb-net').textContent).toBe('50.00'); // 5 x pack of 10
  });
  it('Save is off until there is something to save', () => {
    expect(el.querySelector('#eb-save').disabled).toBe(true);
    const sku = el.querySelector('#eb-sku');
    sku.value = 'P001';
    key(sku, 'Enter');
    expect(el.querySelector('#eb-save').disabled).toBe(false);
  });
});

describe('Candela-style layout details', () => {
  it('shows the totals row under the grid and keeps it in step', () => {
    const sku = el.querySelector('#eb-sku');
    type(el.querySelector('#eb-qty'), '2');
    sku.value = 'P001';
    key(sku, 'Enter'); // 2 x 5 = 10
    sku.value = 'A100';
    key(sku, 'Enter'); // 1 x 90
    expect(el.querySelector('[data-sum="qty"]').textContent).toBe('3');
    expect(el.querySelector('[data-sum="total"]').textContent).toBe('100.00');
    expect(el.querySelector('[data-sum="count"]').textContent).toBe('Records: 2');
    type(el.querySelector('[data-edit="disc"]'), '10'); // 10% off the first line
    expect(el.querySelector('[data-sum="disc"]').textContent).toBe('1.00');
    // The per-unit discount (U.Dist) column was removed from the grid on purpose (look-only ruling).
    expect(el.querySelector('[data-udist]')).toBeNull();
    expect(el.querySelector('[data-sum="udist"]')).toBeNull();
    expect([...el.querySelectorAll('.eb-lines thead th')].map((t) => t.textContent.trim())).not.toContain('U.Dist');
  });
  it('the receipt discount only counts once its box is ticked', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'A100';
    key(sku, 'Enter');
    expect(el.querySelector('#eb-rdisc').disabled).toBe(true);
    const box = el.querySelector('#eb-rdon');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    type(el.querySelector('#eb-rdisc'), '10');
    expect(el.querySelector('#eb-net').textContent).toBe('80.00');
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.querySelector('#eb-net').textContent).toBe('90.00');
  });
  it('offers the Candela receipt types, all switched on', () => {
    const sel = el.querySelector('#eb-rtype');
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Primary Receipt', 'Gift Receipt', 'Summary Receipt', 'Secondary Receipt']);
    expect(sel.disabled).toBe(false);
    expect(el.querySelector('#eb-print').disabled).toBe(false);
    expect(el.querySelector('#eb-copies').disabled).toBe(false);
    expect(el.querySelector('#eb-rsearch').disabled).toBe(false);
  });
  it('Cancel / New clears the bill after confirmation, and only then', async () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'A100';
    key(sku, 'Enter');
    type(el.querySelector('#eb-customer'), 'Mr Ali');
    const native = vi.spyOn(window, 'confirm');
    const answer = async (act) => {
      el.querySelector(`#eb-dialog [data-act="${act}"]`).click();
      await new Promise((r) => setTimeout(r));
    };
    el.querySelector('[data-act="new"]').click();
    await answer('no');
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(1);
    el.querySelector('[data-act="cancel"]').click();
    await answer('yes');
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(0);
    expect(el.querySelector('#eb-customer').value).toBe('');
    expect(el.querySelector('#eb-net').textContent).toBe('0.00');
    expect(native).not.toHaveBeenCalled(); // the browser box would end full screen
    native.mockRestore();
  });
});

describe('saving', () => {
  const api = () => import('../../js/modules/ebill/data/api.js');
  const addOne = () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'A100';
    key(sku, 'Enter'); // 90.00
    type(el.querySelector('#eb-cash'), '100');
  };
  const pinBox = () => el.querySelector('#eb-dialog [data-f="pin"]');
  const press = (act) => el.querySelector(`#eb-dialog [data-act="${act}"]`).click();

  it('asks for the PIN, sends the bill with its own id, then clears the bill and shows the invoice number', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockClear();
    addOne();
    el.querySelector('#eb-save').click();
    await tick();
    expect(pinBox()).not.toBeNull();
    pinBox().value = '482913';
    press('yes');
    await tick();
    await tick();
    expect(saveInvoice).toHaveBeenCalledTimes(1);
    const [inv, pin] = saveInvoice.mock.calls[0];
    expect(pin).toBe('482913');
    expect(inv.invoice_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(inv.device_id).toBe('20000000-0000-0000-0000-000000000001');
    expect(inv.totals.net_total).toBe(90);
    expect(inv.lines).toHaveLength(1);
    expect(el.querySelector('#eb-note').textContent).toContain('EB-261115-00001');
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(0);
  });
  it('a wrong PIN asks again with the same invoice id and keeps the bill', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockClear();
    saveInvoice.mockResolvedValueOnce({ ok: false, code: 'bad_pin', message: 'Wrong PIN.' });
    addOne();
    el.querySelector('#eb-save').click();
    await tick();
    pinBox().value = '000001';
    press('yes');
    await tick();
    await tick();
    expect(el.querySelector('#eb-dialog').textContent).toContain('Wrong PIN.');
    pinBox().value = '482913';
    press('yes');
    await tick();
    await tick();
    expect(saveInvoice).toHaveBeenCalledTimes(2);
    expect(saveInvoice.mock.calls[0][0].invoice_id).toBe(saveInvoice.mock.calls[1][0].invoice_id);
  });
  it('cancelling the PIN prompt saves nothing and keeps the bill', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockClear();
    addOne();
    el.querySelector('#eb-save').click();
    await tick();
    press('no');
    await tick();
    expect(saveInvoice).not.toHaveBeenCalled();
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(1);
  });
  it('a refusal such as the discount limit shows plainly and keeps the bill', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockResolvedValueOnce({ ok: false, code: 'discount_limit' });
    addOne();
    el.querySelector('#eb-save').click();
    await tick();
    pinBox().value = '482913';
    press('yes');
    await tick();
    await tick();
    expect(el.querySelector('#eb-note').textContent).toContain('above your limit');
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(1);
  });
  it('a dropped connection with this device not yet prepared keeps the bill open and says what is missing', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockRejectedValueOnce(new Error('TypeError: Failed to fetch'));
    addOne();
    el.querySelector('#eb-save').click();
    await tick();
    pinBox().value = '482913';
    press('yes');
    await vi.waitFor(() => expect(el.querySelector('#eb-note').textContent).toMatch(/not set up on this device|Limits not downloaded/));
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(1);
  });
  it('any other unexpected failure keeps the bill open too', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockRejectedValueOnce(new Error('something strange'));
    addOne();
    el.querySelector('#eb-save').click();
    await tick();
    pinBox().value = '482913';
    press('yes');
    await tick();
    await tick();
    expect(el.querySelector('#eb-note').textContent).toContain('Could not save');
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(1);
  });
  it('a deactivated device cannot save and says why', async () => {
    const { registerDevice, saveInvoice } = await api();
    saveInvoice.mockClear();
    registerDevice.mockResolvedValueOnce({ ok: true, status: 'deactivated' });
    document.body.replaceChildren();
    el = document.createElement('div');
    document.body.append(el);
    const { mount } = await import('../../js/modules/ebill/ui/pos.js');
    leavers.push(await mount(el, { ctx }));
    await tick();
    addOne();
    expect(el.querySelector('#eb-save').disabled).toBe(true);
    expect(el.querySelector('#eb-note').textContent).toContain('switched off by the manager');
    expect(saveInvoice).not.toHaveBeenCalled();
  });
  it('Ctrl+S opens the same PIN-authorized save flow', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockClear();
    addOne();
    const event = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(event);
    await tick();
    expect(event.defaultPrevented).toBe(true);
    expect(pinBox()).not.toBeNull();
    pinBox().value = '482913';
    press('yes');
    await tick();
    await tick();
    expect(saveInvoice).toHaveBeenCalledTimes(1);
    expect(saveInvoice.mock.calls[0][1]).toBe('482913');
  });
  it('can disable cash received entry without blocking PIN-authorized saving', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockClear();
    addOne();
    const toggle = el.querySelector('#eb-cash-entry');
    expect(toggle).not.toBeNull();
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.querySelector('#eb-cash').disabled).toBe(true);
    expect(el.querySelector('#eb-cash').value).toBe('0');
    expect(el.querySelector('[data-out="due"]').textContent).toBe('90.00');
    el.querySelector('#eb-save').click();
    await tick();
    expect(pinBox()).not.toBeNull();
    pinBox().value = '482913';
    press('yes');
    await tick();
    await tick();
    expect(saveInvoice).toHaveBeenCalledTimes(1);
    expect(saveInvoice.mock.calls[0][0].cash_received).toBe(0);
  });
  it('warns before saving a Cash bill with too little cash', async () => {
    const { saveInvoice } = await api();
    saveInvoice.mockClear();
    addOne();
    type(el.querySelector('#eb-cash'), '10');
    el.querySelector('#eb-save').click();
    await tick();
    expect(el.querySelector('#eb-dialog').textContent).toContain('Cash received is less than the net total');
    el.querySelector('#eb-dialog [data-act="no"]').click();
    await tick();
    expect(el.querySelector('#eb-dialog [data-f="pin"]')).toBeNull();
    expect(saveInvoice).not.toHaveBeenCalled();
  });
});

describe('Product Help', () => {
  const open = () => {
    el.querySelector('[data-act="help"]').click();
    return el.querySelector('.eb-modal');
  };

  it('opens from the button and from F2, and closes with Escape', () => {
    expect(open()).not.toBeNull();
    key(document, 'Escape');
    expect(el.querySelector('.eb-modal')).toBeNull();
    key(document, 'F2');
    expect(el.querySelector('.eb-modal')).not.toBeNull();
  });
  it('has a filter control on every column and shows the match count', () => {
    const m = open();
    expect(m.querySelectorAll('#ph-filters th')).toHaveLength(11);
    for (const th of m.querySelectorAll('#ph-filters th')) expect(th.querySelector('select,input'), th.dataset.col).not.toBeNull();
    expect(m.querySelector('#ph-chips').textContent).toContain('3 matches');
    expect(m.textContent).toContain('not live stock');
  });
  it('combines global search and a column filter, shows chips, and Clear all resets', async () => {
    const m = open();
    type(m.querySelector('#ph-global'), 'paracetamol');
    await wait(200);
    expect(m.querySelectorAll('#ph-table tbody tr[data-i]')).toHaveLength(2);
    const op = m.querySelector('[data-f="qty"][data-part="op"]');
    op.value = 'in';
    op.dispatchEvent(new Event('change', { bubbles: true }));
    expect(m.querySelectorAll('#ph-table tbody tr[data-i]')).toHaveLength(1);
    expect(m.querySelector('#ph-chips').textContent).toContain('Stock: in stock');
    m.querySelector('[data-act="clear-all"]').click();
    expect(m.querySelectorAll('#ph-table tbody tr[data-i]')).toHaveLength(3);
    expect(m.querySelector('#ph-global').value).toBe('');
  });
  it('picks with the keyboard, adds to the bill and keeps what was already there', () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'A100';
    key(sku, 'Enter');
    type(el.querySelector('#eb-customer'), 'Mr Ali');
    open();
    key(document, 'ArrowDown');
    key(document, 'Enter');
    expect(el.querySelector('.eb-modal')).toBeNull();
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(2);
    expect(el.querySelector('#eb-customer').value).toBe('Mr Ali');
  });
  it('picks with a double-click', () => {
    const m = open();
    m.querySelector('#ph-table tbody tr[data-i="0"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(1);
  });
  it('remembers the filters when reopened', async () => {
    const m = open();
    type(m.querySelector('#ph-global'), 'syrup');
    await wait(200);
    key(document, 'Escape');
    const again = open();
    expect(again.querySelector('#ph-global').value).toBe('syrup');
    expect(again.querySelectorAll('#ph-table tbody tr[data-i]')).toHaveLength(1);
  });
  it('an unknown code typed in the SKU box opens Product Help already searching for it', async () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'augmen';
    key(sku, 'Enter');
    expect(el.querySelector('#ph-global').value).toBe('augmen');
    expect(el.querySelectorAll('#ph-table tbody tr[data-i]')).toHaveLength(1);
  });
  it('Enter right after typing applies the typed filter first instead of choosing a stale row', async () => {
    const m = open();
    const g = m.querySelector('#ph-global');
    type(g, 'syrup');
    key(g, 'Enter');
    expect(el.querySelector('.eb-modal')).not.toBeNull();
    expect(m.querySelectorAll('#ph-table tbody tr[data-i]')).toHaveLength(1);
    expect(el.querySelectorAll('#eb-lines tbody tr[data-id]')).toHaveLength(0);
  });
});

describe('desktop screen and Candela-style Product Help', () => {
  const sku = () => el.querySelector('#eb-sku');
  const rowsNow = () => el.querySelectorAll('#ph-table tbody tr[data-i]');
  const f5 = (init = {}) => {
    const e = new KeyboardEvent('keydown', { key: 'F5', bubbles: true, cancelable: true, ...init });
    document.dispatchEvent(e);
    return e;
  };

  it('has no buttons that do nothing: no Return, Reason, Edit, customer code or "+"', () => {
    const labels = [...el.querySelectorAll('button')].map((x) => x.textContent.trim());
    for (const gone of ['Return', 'Reason', '✎ Edit', '+']) expect(labels).not.toContain(gone);
    expect(el.querySelector('[aria-label="Customer code"]')).toBeNull();
    expect(el.querySelector('[aria-label="Add customer"]')).toBeNull();
    for (const b of el.querySelectorAll('button:disabled')) expect(b.textContent).toMatch(/Save invoice/); // only the save button waits, for items
  });
  it('F5 opens Product Help and the browser is not allowed to reload the page', () => {
    const e = f5();
    expect(e.defaultPrevented).toBe(true);
    expect(el.querySelector('#eb-help .eb-ph')).not.toBeNull();
    expect(document.activeElement.id).toBe('ph-global');
  });
  it('Ctrl+F5 and Shift+F5 are left to the browser', () => {
    expect(f5({ ctrlKey: true }).defaultPrevented).toBe(false);
    expect(f5({ shiftKey: true }).defaultPrevented).toBe(false);
    expect(el.querySelector('#eb-help .eb-modal')).toBeNull();
  });
  it('F5 with something typed in the code box searches for it and empties the box', async () => {
    sku().value = 'augmen';
    f5();
    expect(el.querySelector('#ph-global').value).toBe('augmen');
    expect(sku().value).toBe('');
    await new Promise((r) => setTimeout(r, 200));
    expect(rowsNow()).toHaveLength(1);
  });
  it('shows three filters: the code box, the search box and a filter under every column', () => {
    f5();
    expect(el.querySelector('#ph-code')).not.toBeNull();
    expect(el.querySelector('#ph-global')).not.toBeNull();
    expect(el.querySelectorAll('#ph-filters th')).toHaveLength(11);
    expect([...el.querySelectorAll('#ph-table thead tr:first-child th')].map((th) => th.textContent.trim()).slice(0, 4)).toEqual([
      'Product code',
      'Product name',
      'Price',
      'Stock',
    ]);
  });
  it('the code box filters by what a code starts with, and * before it means contains', async () => {
    f5();
    type(el.querySelector('#ph-code'), 'p0');
    await new Promise((r) => setTimeout(r, 200));
    expect([...rowsNow()].map((tr) => tr.children[0].textContent)).toEqual(['P001', 'P002']);
    type(el.querySelector('#ph-code'), '*00');
    await new Promise((r) => setTimeout(r, 200));
    expect(rowsNow()).toHaveLength(3); // P001, P002 and A100 all contain "00"
    expect(el.querySelector('#ph-chips').textContent).toContain('Code: *00');
  });
  it('all three filters together, as in Candela: search + column + stock "has" digits', async () => {
    f5();
    type(el.querySelector('#ph-global'), 'paracetamol');
    const name = el.querySelector('[data-f="name"][data-part="value"]');
    type(name, 'tab');
    const stock = el.querySelector('[data-f="qty"][data-part="value"]');
    type(stock, '5'); // 50 contains a 5; 0 does not
    await new Promise((r) => setTimeout(r, 250));
    expect([...rowsNow()].map((tr) => tr.children[0].textContent)).toEqual(['P001']);
    expect(el.querySelector('#ph-sigma').textContent).toBe('1 record');
    expect(el.querySelector('#ph-chips').textContent).toContain('Stock: has 5');
  });
  it('shows Record n of N and moves through the records', async () => {
    f5();
    expect(el.querySelector('#ph-nav').textContent.replace(/\s+/g, ' ')).toContain('Record 1 of 3');
    el.querySelector('[data-nav="next"]').click();
    expect(el.querySelector('#ph-nav').textContent).toContain('Record 2 of 3');
    expect(el.querySelector('#ph-table tr.sel').dataset.i).toBe('1');
    el.querySelector('[data-nav="last"]').click();
    expect(el.querySelector('#ph-nav').textContent).toContain('Record 3 of 3');
    expect(el.querySelector('[data-nav="next"]').disabled).toBe(true);
    el.querySelector('[data-nav="first"]').click();
    expect(el.querySelector('[data-nav="prev"]').disabled).toBe(true);
  });
  it('Clear removes the code box text too', async () => {
    f5();
    type(el.querySelector('#ph-code'), 'zz');
    await new Promise((r) => setTimeout(r, 200));
    expect(rowsNow()).toHaveLength(0);
    el.querySelector('[data-act="clear-all"]').click();
    expect(el.querySelector('#ph-code').value).toBe('');
    expect(rowsNow()).toHaveLength(3);
  });
  it('Full screen hides the menu bars by class, changes its own label, and toggles back', () => {
    const b = el.querySelector('#eb-full');
    expect(b.textContent).toContain('Full screen');
    b.click();
    return vi
      .waitFor(() => {
        expect(document.documentElement.classList.contains('eb-full')).toBe(true);
        expect(b.textContent).toContain('Exit full screen');
      })
      .then(async () => {
        b.click();
        await vi.waitFor(() => expect(document.documentElement.classList.contains('eb-full')).toBe(false));
        expect(b.textContent).toContain('Full screen');
      });
  });
  it('measures where the screen starts so it can fill the rest of the window', () => {
    expect(el.querySelector('.eb').style.getPropertyValue('--eb-top')).toMatch(/^\d+px$/);
  });
});

describe('receipts', () => {
  const api = () => import('../../js/modules/ebill/data/api.js');
  const printed = [];
  const stubPrint = () => {
    printed.length = 0;
    window.print = vi.fn(() => {
      printed.push(document.getElementById('eb-print-root')?.textContent ?? '');
      window.dispatchEvent(new Event('afterprint'));
    });
  };
  const saveOne = async () => {
    const sku = el.querySelector('#eb-sku');
    sku.value = 'A100';
    key(sku, 'Enter'); // 90.00
    type(el.querySelector('#eb-cash'), '100');
    el.querySelector('#eb-save').click();
    await until(() => el.querySelector('#eb-dialog [data-f="pin"]')); // wait for the PIN box, not a fixed number of ticks
    el.querySelector('#eb-dialog [data-f="pin"]').value = '482913';
    el.querySelector('#eb-dialog [data-act="yes"]').click();
    await until(() => el.querySelector('[data-act="print-last"]')); // the save finished
  };
  const choose = (id, v) => {
    const c = el.querySelector(id);
    if (c.type === 'checkbox') c.checked = v;
    else c.value = String(v);
    c.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('does not print when Print receipt is off, but offers a Print receipt button after the save', async () => {
    stubPrint();
    await saveOne();
    expect(window.print).not.toHaveBeenCalled();
    el.querySelector('[data-act="print-last"]').click();
    await vi.waitFor(() => expect(window.print).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(printed[0]).toContain('Test Pharmacy');
    expect(printed[0]).toContain('Purchase Slip');
    expect(printed[0]).toContain('STN/NTN# 0870213-3');
    expect(printed[0]).toContain('Receipt# EB-261115-00001');
    expect(printed[0]).toContain('Net Payable');
    expect(printed[0]).toContain('Terms apply');
    expect(printed[0]).not.toContain('Duplicate'); // the first print of a bill is not a duplicate
    expect(printed[0]).not.toMatch(/FBR/);
    expect(document.getElementById('eb-print-root')).toBeNull(); // cleaned up afterwards
    expect(document.body.classList.contains('eb-printing')).toBe(false);
  });
  it('prints the chosen number of copies and type straight after saving', async () => {
    stubPrint();
    choose('#eb-print', true);
    choose('#eb-copies', 2);
    choose('#eb-rtype', 'Gift Receipt');
    await saveOne();
    await vi.waitFor(() => expect(window.print).toHaveBeenCalledTimes(1), { timeout: 5000 }); // both copies go in one print job, one page each
    expect(printed[0]).toContain('Gift Slip');
    expect(printed[0]).toContain('Copy 1 of 2');
    expect(printed[0]).toContain('Copy 2 of 2');
    expect((printed[0].match(/Duplicate/g) || []).length).toBe(1); // only the second copy
    expect(printed[0]).not.toContain('Net Payable'); // a gift receipt shows no prices
  });
  it('Search receipt finds an earlier invoice and prints it marked Duplicate', async () => {
    stubPrint();
    const { history, invoiceDetail } = await api();
    history.mockResolvedValueOnce({
      rows: [
        {
          invoice_id: 'inv-9',
          invoice_no: 'EB-261110-00009',
          client_created_at: '2026-11-10T10:00:00Z',
          customer: 'Mr Khan',
          net_total: '90',
        },
      ],
      total: 1,
    });
    invoiceDetail.mockResolvedValueOnce({
      ok: true,
      invoice: {
        invoice_no: 'EB-261110-00009',
        client_created_at: '2026-11-10T10:00:00Z',
        staff_name: 'J',
        customer: 'Mr Khan',
        payment_mode: 'Cash',
        gross_total: '90',
        customer_discount: '0',
        receipt_discount: '0',
        tax: '0',
        adjustment: '0',
        net_total: '90',
        cash_received: '100',
        refunded_amount: '0',
      },
      lines: [{ code: 'A100', name: 'Test Tablet', unit: 'unit', qty: '1', rate: '90', line_total: '90' }],
    });
    el.querySelector('#eb-rsearch').click();
    const row = await until(() => el.querySelector('#eb-dialog [data-print="inv-9"]'));
    expect(el.querySelector('#eb-dialog').textContent).toContain('Mr Khan');
    row.click();
    await vi.waitFor(() => expect(window.print).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(printed[0]).toContain('Duplicate');
    expect(printed[0]).toContain('Receipt# EB-261110-00009');
    expect(printed[0]).toContain('Test Tablet');
  });
  it('Search receipt says so when nothing matches, and closes with Escape', async () => {
    el.querySelector('#eb-rsearch').click();
    await vi.waitFor(() => expect(el.querySelector('#eb-dialog')?.textContent).toContain('No receipt found'), { timeout: 5000 });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(el.querySelector('#eb-dialog .eb-modal')).toBeNull();
  });
});

describe('full screen', () => {
  const root = document.documentElement;
  let fsEl = null;
  let lock;
  let unlock;
  const setFs = (node) => {
    fsEl = node;
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  const esc = (type = 'keydown') => {
    const e = new KeyboardEvent(type, { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(e);
    return e;
  };
  beforeEach(() => {
    root.classList.remove('eb-full'); // the page is shared between tests
    fsEl = null;
    lock = vi.fn(async () => {});
    unlock = vi.fn();
    Object.defineProperty(navigator, 'keyboard', { configurable: true, value: { lock, unlock } });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
    root.requestFullscreen = vi.fn(async () => setFs(root));
    document.exitFullscreen = vi.fn(async () => setFs(null));
  });
  const enter = async () => {
    el.querySelector('#eb-full').click();
    await tick();
    expect(root.classList.contains('eb-full')).toBe(true);
    expect(fsEl).toBe(root);
  };

  it('goes full screen from the button and locks Escape so the browser does not take it', async () => {
    await enter();
    expect(lock).toHaveBeenCalledWith(['Escape', 'F11']);
    expect(el.querySelector('#eb-full').textContent).toContain('Exit full screen');
  });
  it('Escape does not leave full screen', async () => {
    await enter();
    esc();
    esc('keyup');
    await tick();
    expect(root.classList.contains('eb-full')).toBe(true);
    expect(document.exitFullscreen).not.toHaveBeenCalled();
    expect(fsEl).toBe(root);
  });
  it('Escape still closes the F5 Product Help popup, and the screen stays full', async () => {
    await enter();
    key(document, 'F5');
    expect(el.querySelector('#eb-help .eb-ph')).not.toBeNull();
    const e = esc(); // this was swallowed before: the popup never saw it in full screen
    expect(e.defaultPrevented).toBe(true);
    expect(el.querySelector('#eb-help .eb-ph')).toBeNull();
    expect(root.classList.contains('eb-full')).toBe(true);
    expect(fsEl).toBe(root);
  });
  it('Escape closes the other popups in full screen too (held bills, Search receipt, the PIN question)', async () => {
    await enter();
    el.querySelector('#eb-rsearch').click();
    await tick();
    expect(el.querySelector('#eb-dialog .eb-rsearch')).not.toBeNull();
    esc();
    expect(el.querySelector('#eb-dialog .eb-rsearch')).toBeNull();
    const sku = el.querySelector('#eb-sku');
    sku.value = 'A100';
    key(sku, 'Enter');
    type(el.querySelector('#eb-cash'), '100');
    el.querySelector('#eb-save').click();
    await until(() => el.querySelector('#eb-dialog [data-f="pin"]')); // wait for the PIN box, not a fixed number of ticks
    esc();
    expect(el.querySelector('#eb-dialog [data-f="pin"]')).toBeNull();
    expect(root.classList.contains('eb-full')).toBe(true);
  });
  it('when the browser ends full screen by itself, the full layout stays and full screen returns on the next click or key', async () => {
    await enter();
    root.requestFullscreen.mockClear();
    setFs(null); // a long press of Esc, a print window, Firefox or Safari taking Esc
    expect(root.classList.contains('eb-full')).toBe(true); // the menu stays hidden
    expect(el.querySelector('#eb-full').textContent).toContain('Exit full screen');
    esc(); // Esc is not an action the browser accepts for going full screen
    key(document, 'Shift');
    expect(root.requestFullscreen).not.toHaveBeenCalled();
    el.querySelector('#eb-sku').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await tick();
    expect(root.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(fsEl).toBe(root);
    setFs(null);
    key(document, 'a');
    await tick();
    expect(root.requestFullscreen).toHaveBeenCalledTimes(2); // a key press works too
  });
  it('a popup open when the browser ends full screen (Esc taken by the browser) is closed', async () => {
    await enter();
    key(document, 'F5');
    expect(el.querySelector('#eb-help .eb-ph')).not.toBeNull();
    setFs(null);
    expect(el.querySelector('#eb-help .eb-ph')).toBeNull();
    expect(root.classList.contains('eb-full')).toBe(true);
  });
  it('only the Exit full screen button turns it off, for good', async () => {
    await enter();
    setFs(null);
    root.requestFullscreen.mockClear();
    el.querySelector('#eb-full').click(); // exit: must not bounce back into full screen
    await tick();
    expect(root.classList.contains('eb-full')).toBe(false);
    expect(unlock).toHaveBeenCalled();
    expect(el.querySelector('#eb-full').textContent).toContain('Full screen');
    expect(el.querySelector('#eb-full').textContent).not.toContain('Exit');
    el.querySelector('#eb-sku').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    key(document, 'a');
    await tick();
    expect(root.requestFullscreen).not.toHaveBeenCalled();
    expect(root.classList.contains('eb-full')).toBe(false);
  });
  it('the Exit button also leaves real full screen when it is on', async () => {
    await enter();
    el.querySelector('#eb-full').click();
    await tick();
    expect(document.exitFullscreen).toHaveBeenCalled();
    expect(fsEl).toBeNull();
    expect(root.classList.contains('eb-full')).toBe(false);
  });
});
