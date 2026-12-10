// @vitest-environment jsdom
// Ask Candela and Gateway pages: what is sent, what is shown, and that old or missing answers are never shown as live.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, todayPkt } from '../../js/shared/format.js';
import { buildParams, isOnline, isStale, textCell, visibleDevices } from '../../js/modules/candela-sales/domain/ask.js';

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
  it('checks the bill number and how many, and asks for no dates when a report has none', () => {
    const bill = { query_id: 'bill_lines', title: 'Bill lines', params: { invoice: { type: 'text', min: 1, max: 50 } } };
    const top = {
      query_id: 'top_bills',
      title: 'Top bills by value',
      params: { top: { type: 'int', min: 1, max: 100 }, ...range },
      max_days: 92,
    };
    expect(buildParams(bill, { invoice: '  ' }, today).error).toMatch(/bill number/);
    expect(buildParams(bill, { invoice: 'x'.repeat(51) }, today).error).toMatch(/too long/);
    expect(buildParams(bill, { invoice: ' 2491872 ', from: 'ignored', code: 'ignored' }, today).params).toEqual({ invoice: '2491872' });
    for (const bad of ['', '0', '101', '2.5', '-3', 'ten'])
      expect(buildParams(top, { top: bad, from: today, to: today }, today).error, bad).toMatch(/1 to 100/);
    expect(buildParams(top, { top: '10', from: today, to: today }, today).params).toEqual({ top: 10, from: today, to: today });
    expect(buildParams(top, { top: '10', from: addDays(today, -92), to: today }, today).error).toMatch(/92/);
    expect(buildParams(top, { top: '10', from: today, to: addDays(today, 1) }, today).error).toMatch(/future/);
  });
  it('knows when the computer is away and an answer is old', () => {
    const now = Date.parse('2026-12-09T10:00:00Z');
    expect(isOnline('2026-12-09T09:59:30Z', now)).toBe(true);
    expect(isOnline('2026-12-09T09:00:00Z', now)).toBe(false);
    expect(isOnline(null, now)).toBe(false);
    expect(isStale('2026-12-09T09:50:00Z', now)).toBe(true);
  });
  it('stays green for a poller that checks in every minute, and goes red after two minutes of silence', () => {
    const now = Date.parse('2026-12-09T10:00:00Z');
    expect(isOnline('2026-12-09T09:58:30Z', now)).toBe(true);
    expect(isOnline('2026-12-09T09:57:30Z', now)).toBe(false);
  });
  it('hides an old switched-off entry while a working one has the same name', () => {
    const old = { name: 'SERVER16', enabled: false, last_seen_at: '2026-12-08T06:47:26Z' };
    const live = { name: 'SERVER16', enabled: true, last_seen_at: '2026-12-09T07:13:33Z' };
    expect(visibleDevices([old, live])).toEqual([live]);
    expect(visibleDevices([old])).toEqual([old]);
    expect(visibleDevices([old, { name: 'OTHER', enabled: false }])).toHaveLength(2);
    expect(visibleDevices(undefined)).toEqual([]);
  });
  it('shows a dash for an empty text value and keeps real text and zero', () => {
    expect(textCell('')).toBe('—');
    expect(textCell('  ')).toBe('—');
    expect(textCell(null)).toBe('—');
    expect(textCell(undefined)).toBe('—');
    expect(textCell('Wrong item')).toBe('Wrong item');
    expect(textCell(0)).toBe(0);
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
  it('shows a dash when a return has no reason', async () => {
    const returns = { query_id: 'returns_by_date', title: 'Returns by date', params: range, max_days: 31 };
    api.reportsList.mockResolvedValue({ on: true, last_seen_at: new Date().toISOString(), reports: [returns] });
    const line = {
      returnedAt: '2026-12-08 10:56',
      productName: 'Polyfax',
      qty: 1,
      value: 223.57,
      invoiceNo: '2491872',
      userName: 'Manager',
      reason: '',
    };
    api.getRequest.mockResolvedValue({ status: 'done', result: [line], extracted_at: new Date().toISOString() });
    await open('ask');
    await submit();
    await vi.advanceTimersByTimeAsync(2000);
    const cells = [...el.querySelectorAll('tbody td')].map((c) => c.textContent.trim());
    expect(cells).toContain('—');
    expect(cells).toContain('Polyfax');
  });
  it('looks up a bill by number, shows its lines and flags a voided bill', async () => {
    const bill = { query_id: 'bill_lines', title: 'Bill lines', params: { invoice: { type: 'text', min: 1, max: 50 } } };
    api.reportsList.mockResolvedValue({ on: true, last_seen_at: new Date().toISOString(), reports: [bill] });
    const line = {
      invoiceNo: '2491872',
      soldAt: '2026-12-08 10:56',
      userName: 'Manager',
      productCode: '000817',
      productName: 'Polyfax',
      qty: 2,
      unitPrice: 111.5,
      value: 223,
      billTotal: 223,
      isVoided: 1,
    };
    api.getRequest.mockResolvedValue({ status: 'done', result: [line], extracted_at: new Date().toISOString() });
    await open('ask');
    expect(el.querySelector('[data-f="from"]')).toBeNull();
    el.querySelector('[data-f="invoice"]').value = ' 2491872 ';
    await submit();
    expect(api.createRequest).toHaveBeenCalledWith(expect.any(String), 'bill_lines', { invoice: '2491872' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(el.textContent).toContain('Polyfax');
    expect(el.textContent).toContain('Bill total');
    expect(el.textContent).toContain('voided');
  });
  it('a bill number in Top bills opens that bill', async () => {
    const top = {
      query_id: 'top_bills',
      title: 'Top bills by value',
      params: { top: { type: 'int', min: 1, max: 100 }, from: {}, to: {} },
    };
    const bill = { query_id: 'bill_lines', title: 'Bill lines', params: { invoice: { type: 'text', min: 1, max: 50 } } };
    api.reportsList.mockResolvedValue({ on: true, last_seen_at: new Date().toISOString(), reports: [top, bill] });
    const row = {
      invoiceNo: '2493003',
      soldAt: '2026-12-10 07:26',
      userName: 'Manager',
      cashAmt: 0,
      cardAmt: 13591.9,
      creditAmt: 0,
      totalValue: 13591.9,
    };
    api.getRequest.mockResolvedValue({ status: 'done', result: [row], extracted_at: new Date().toISOString() });
    await open('ask');
    await submit();
    await vi.advanceTimersByTimeAsync(2000);
    el.querySelector('[data-open-bill="2493003"]').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.createRequest).toHaveBeenLastCalledWith(expect.any(String), 'bill_lines', { invoice: '2493003' });
  });
  it('sends how many and the dates for a top-products report', async () => {
    const top = {
      query_id: 'top_products_value',
      title: 'Top products by value',
      params: { top: { type: 'int', min: 1, max: 100 }, ...range },
      max_days: 92,
    };
    api.reportsList.mockResolvedValue({ on: true, last_seen_at: new Date().toISOString(), reports: [top] });
    api.getRequest.mockResolvedValue({ status: 'done', result: [], extracted_at: new Date().toISOString() });
    await open('ask');
    el.querySelector('[data-f="top"]').value = '20';
    await submit();
    expect(api.createRequest).toHaveBeenCalledWith(expect.any(String), 'top_products_value', {
      top: 20,
      from: addDays(today, -6),
      to: today,
    });
  });
  it('does not offer the stock update in the report picker', async () => {
    const sync = { query_id: 'stock_refresh', title: 'Stock update (Sync now)', params: {} };
    const sales = { query_id: 'sales_range', title: 'Sales by date', params: range, max_days: 366 };
    api.reportsList.mockResolvedValue({ on: true, last_seen_at: new Date().toISOString(), reports: [sync, sales] });
    await open('ask');
    const options = [...el.querySelectorAll('select option')].map((o) => o.value);
    expect(options).toEqual(['sales_range']);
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
  it('lists only the working computer and colours it by the two-minute rule', async () => {
    const old = { name: 'SERVER16', enabled: false, last_seen_at: '2026-12-08T06:47:26Z' };
    const live = { name: 'SERVER16', enabled: true, last_seen_at: new Date(Date.now() - 60_000).toISOString() };
    api.gatewayOverview.mockResolvedValue({ on: true, devices: [old, live], datasets: [], reports: [] });
    await open('gateway');
    expect(el.textContent).not.toContain('disabled');
    expect(el.querySelectorAll('p.note')).toHaveLength(1);
    expect(el.querySelector('p.note').className).toContain('note-ok');
    api.gatewayOverview.mockResolvedValue({
      on: true,
      devices: [{ ...live, last_seen_at: new Date(Date.now() - 5 * 60_000).toISOString() }],
      datasets: [],
      reports: [],
    });
    await open('gateway');
    expect(el.querySelector('p.note').className).toContain('note-error');
  });
});
