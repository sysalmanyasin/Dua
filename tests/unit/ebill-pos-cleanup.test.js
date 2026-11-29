// @vitest-environment jsdom
// The till page hands the shell a clean-up from mount(): leaving the page stops its keyboard shortcuts, timers and listeners at once
// (before, they stopped only when a 30-second timer noticed the page was gone).
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openLocalDb } from '../../js/modules/ebill/data/localDb.js';
import { makeVerifier } from '../../js/modules/ebill/data/localPin.js';

const DEV = '20000000-0000-0000-0000-000000000001';
const products = [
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
vi.mock('../../js/modules/ebill/data/device.js', () => ({
  getDeviceId: () => '20000000-0000-0000-0000-000000000001',
  deviceLabel: () => 'Test device',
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
  saveInvoice: vi.fn(async (p) => ({ ok: true, code: 'saved', invoice_no: 'EB-' + p.invoice_id.slice(0, 4) })),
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
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });

const ctx = { user_id: 'u1', full_name: 'Test Staff', permissions: ['ebill.use'] };
const LIMITS = { max_pct: 10, max_amount: 1000, override: false, pin_required: true, has_pin: true };
let el;
let recorded; // every listener the page adds to window or document: [target, type, handler]
let spies;

async function boot() {
  const s = await openLocalDb();
  await s.kvSet('limits:u1', { ...LIMITS, fetchedAt: 'x' });
  await s.kvSet(`grant:u1:${DEV}`, { secret: 'S3CRET', verifier: await makeVerifier('482913', 1000), pinSetAt: 'x', savedAt: 'x' });
  s.close();
  document.body.replaceChildren();
  el = document.createElement('div');
  document.body.append(el);
  const { mount } = await import('../../js/modules/ebill/ui/pos.js');
  recorded = [];
  for (const [name, target] of [
    ['window', window],
    ['document', document],
  ]) {
    const add = target.addEventListener.bind(target);
    spies.push(
      vi.spyOn(target, 'addEventListener').mockImplementation((type, fn, ...rest) => {
        // jsdom's own selector engine (nwsapi) adds a few listeners to document on first use: those are not the page's
        if (!new Error().stack.includes('nwsapi')) recorded.push([name, target, type, fn]);
        return add(type, fn, ...rest);
      }),
    );
  }
  const leave = await mount(el, { ctx });
  await vi.waitFor(() => expect(el.querySelector('#eb-sync').textContent).toContain('Pending'));
  return leave;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
  vi.clearAllMocks();
  spies = [];
});
afterEach(() => spies.forEach((s) => s.mockRestore()));

describe('till page: leaving', () => {
  it('returns a clean-up that removes every window and document listener the page added, and stops the clock', async () => {
    const clear = vi.spyOn(globalThis, 'clearInterval');
    const leave = await boot();
    expect(typeof leave).toBe('function');
    expect(recorded.length).toBeGreaterThan(3); // shortcuts, resize, online/offline ...
    const removed = [];
    for (const [, target] of [
      ['window', window],
      ['document', document],
    ]) {
      const remove = target.removeEventListener.bind(target);
      spies.push(
        vi
          .spyOn(target, 'removeEventListener')
          .mockImplementation((type, fn, ...rest) => (removed.push([target, type, fn]), remove(type, fn, ...rest))),
      );
    }
    expect(removed).toHaveLength(0); // still on the page
    leave();
    for (const [name, target, type, fn] of recorded) {
      const gone = removed.some((r) => r[0] === target && r[1] === type && r[2] === fn);
      expect(gone, `${name} ${type} listener is removed`).toBe(true);
    }
    expect(clear).toHaveBeenCalled();
    clear.mockRestore();
  });
  it('calling the clean-up twice is harmless', async () => {
    const leave = await boot();
    leave();
    expect(() => leave()).not.toThrow();
  });
});
