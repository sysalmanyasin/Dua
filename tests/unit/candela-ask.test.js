// @vitest-environment jsdom
// Ask Candela and Gateway pages: what is sent, what is shown, and that old or missing answers are never shown as live.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, todayPkt } from '../../js/shared/format.js';
import { buildParams, isOnline, isStale } from '../../js/modules/candela-sales/domain/ask.js';

const today = todayPkt();
const range = { from: { type: 'date' }, to: { type: 'date' } };
const sales = { query_id: 'sales_range', title: 'Sales by date', params: range, max_days: 366 };
const ledger = { query_id: 'product_ledger', title: 'Product ledger', params: { code: {}, ...range }, max_days: 92 };
const api = {
  reportsList: vi.fn(),
  createRequest: vi.fn(async () => ({ status: 'queued' })),
  getRequest: vi.fn(),
  gatewayOverview: vi.fn(),
  setRequestsOn: vi.fn(async () => true),
  setReportOn: vi.fn(async () => true),
};
vi.mock('../../js/modules/candela-sales/data/api.js', () => api);

const row = { saleDay: today, receipts: 3, cashSale: 100, cardSale: 50, creditSale: 0, totalSale: 150 };
const done = (agoMs = 0) => ({ status: 'done', result: [row], extracted_at: new Date(Date.now() - agoMs).toISOString() });
let el;
let leave;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  api.reportsList.mockResolvedValue({ on: true, last_seen_at: new Date().toISOString(), reports: [sales, ledger] });
  document.body.innerHTML = '<div id="p"></div>';
  el = document.getElementById('p');
});
afterEach(() => {
  leave?.();
  vi.useRealTimers();
});
const open = async (name) => {
  const { mount } = await import(`../../js/modules/candela-sales/ui/${name}.js`);
  leave = await mount(el);
};
const submit = async () => {
  el.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.advanceTimersByTimeAsync(0);
};

describe('rules', () => {
  it('refuses incomplete or impossible choices', () => {
    expect(buildParams(ledger, { from: today, to: today, code: ' ' }, today).error).toMatch(/product code/);
    expect(buildParams(sales, { from: today, to: addDays(today, -1) }, today).error).toMatch(/before/);
    expect(buildParams(sales, { from: today, to: addDays(today, 1) }, today).error).toMatch(/future/);
    expect(buildParams(ledger, { from: addDays(today, -92), to: today, code: 'A1' }, today).error).toMatch(/92/);
    expect(buildParams(sales, { from: today, to: today, code: 'ignored' }, today).params).toEqual({ from: today, to: today });
  });
  it('knows when the computer is away and an answer is old', () => {
    const now = Date.parse('2026-12-09T10:00:00Z');
    expect(isOnline('2026-12-09T09:59:30Z', now)).toBe(true);
    expect(isOnline('2026-12-09T09:00:00Z', now)).toBe(false);
    expect(isOnline(null, now)).toBe(false);
    expect(isStale('2026-12-09T09:50:00Z', now)).toBe(true);
  });
});

describe('Ask Candela', () => {
  it('sends the chosen report and shows the answer with its read time', async () => {
    api.getRequest.mockResolvedValueOnce({ status: 'running' }).mockResolvedValue(done());
    await open('ask');
    await submit();
    expect(api.createRequest).toHaveBeenCalledWith(expect.any(String), 'sales_range', { from: addDays(today, -6), to: today });
    expect(el.textContent).toContain('Waiting for the shop computer');
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain('Reading Candela');
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain('Read from Candela');
    expect(el.textContent).toContain('1 row');
    expect(el.textContent).not.toContain('Old answer');
  });
  it('marks an old answer as old', async () => {
    api.getRequest.mockResolvedValue(done(10 * 60_000));
    await open('ask');
    await submit();
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain('Old answer');
  });
  it('says so when nothing answers, and when reports are off', async () => {
    api.getRequest.mockResolvedValue({ status: 'expired' });
    await open('ask');
    await submit();
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain('did not answer');
    leave();
    api.reportsList.mockResolvedValue({ on: false, reports: [] });
    await open('ask');
    expect(el.textContent).toContain('switched off');
    expect(el.querySelector('form')).toBeNull();
  });
});

describe('Gateway page', () => {
  it('shows health and flips the switches', async () => {
    api.gatewayOverview.mockResolvedValue({
      on: false,
      devices: [{ name: 'SERVER16', enabled: true, last_seen_at: new Date(Date.now() - 3_600_000).toISOString() }],
      datasets: [{ dataset: 'products', last_ok_at: new Date(Date.now() - 5 * 3_600_000).toISOString(), last_mode: 'shadow' }],
      reports: [{ query_id: 'sales_range', title: 'Sales by date', enabled: false }],
    });
    await open('gateway');
    expect(el.textContent).toContain('Stale');
    expect(el.textContent).toContain('compare only');
    el.querySelector('[data-switch="*"]').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.setRequestsOn).toHaveBeenCalledWith(true);
    el.querySelector('[data-switch="sales_range"]').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.setReportOn).toHaveBeenCalledWith('sales_range', true);
  });
});
