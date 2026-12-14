// @vitest-environment jsdom
// The redesigned Candela pages: what leads each page, how states and losses read, and that nothing old passes as current.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, todayPkt } from '../../js/shared/format.js';

const today = todayPkt();
const pay = (sale_day, total, over = {}) => ({
  sale_day,
  cash_sale: total,
  card_sale: 0,
  credit_sale: 0,
  total_sale: total,
  revision: 1,
  last_seen_at: `${sale_day}T10:00:00Z`,
  ...over,
});
const person = (key, name, amount, day = today) => ({
  sale_day: day,
  customer_key: key,
  customer_name: name,
  credit_amount: amount,
  receipt_count: 1,
});
const api = {
  paymentDays: vi.fn(),
  creditRows: vi.fn(),
  recentChanges: vi.fn(),
  reportsList: vi.fn(),
  createRequest: vi.fn(),
  getRequest: vi.fn(),
  gatewayOverview: vi.fn(),
  setRequestsOn: vi.fn(),
  setReportOn: vi.fn(),
};
vi.mock('../../js/modules/candela-sales/data/api.js', () => api);

let el;
let leave;
beforeEach(() => {
  vi.resetAllMocks();
  api.paymentDays.mockResolvedValue([pay(today, 54000), pay(addDays(today, -1), 66787)]);
  api.creditRows.mockResolvedValue([person('a', 'Test A', 700), person('b', 'Test B', -450)]);
  api.recentChanges.mockResolvedValue([]);
  document.body.innerHTML = '<div id="p"></div>';
  el = document.getElementById('p');
});
afterEach(() => {
  leave?.();
  leave = undefined;
  vi.useRealTimers();
});
const open = async (name) => {
  const { mount } = await import(`../../js/modules/candela-sales/ui/${name}.js`);
  leave = await mount(el);
};
const text = (node) => node.textContent.replace(/\s+/g, ' ').trim();
const tick = () => new Promise((r) => setTimeout(r, 0));
const change = (field, value) => {
  const input = el.querySelector(`[data-f="${field}"]`);
  input.value = value;
  input.dispatchEvent(new Event('change'));
};
// A promise the test settles when it chooses, to make an earlier request answer last.
const later = () => {
  let settle;
  let fail;
  const promise = new Promise((ok, no) => {
    settle = ok;
    fail = no;
  });
  return { promise, settle, fail };
};

describe('Overview', () => {
  it("leads with today's total, ruled off, with the last update in the same card", async () => {
    await open('overview');
    const card = el.querySelector('.candela-page .ledger-total').closest('.card');
    expect(text(card.querySelector('.ledger-total'))).toBe('Today ₨ 54,000');
    expect(text(card)).toContain('Last update from Candela');
    expect(text(card)).toContain('Today by payment type');
    expect(card.querySelector('tr.sum')).not.toBeNull();
  });
  it('writes a fall in brackets and red, with no arrow or minus sign', async () => {
    await open('overview');
    const delta = el.querySelector('.candela-delta');
    expect(text(delta)).toBe('(₨12,787) vs yesterday, (19%)');
    expect(delta.classList.contains('neg')).toBe(true);
    expect(el.textContent).not.toMatch(/[▲▼−]/);
  });
  it('writes a rise with a plus', async () => {
    api.paymentDays.mockResolvedValue([pay(today, 1100), pay(addDays(today, -1), 1000)]);
    await open('overview');
    expect(text(el.querySelector('.candela-delta'))).toBe('+₨100 vs yesterday, 10%');
  });
  it('says so when nothing has arrived today', async () => {
    api.paymentDays.mockResolvedValue([pay(addDays(today, -3), 10)]);
    await open('overview');
    expect(text(el.querySelector('.ledger-total'))).toBe('Today —');
    expect(el.textContent).toContain('Nothing has arrived for today yet');
    expect(el.textContent).toContain('No figure for today yet');
  });
});

describe('Daily History', () => {
  it('puts Total next to Day, inside a box that scrolls', async () => {
    await open('history');
    const heads = [...el.querySelectorAll('.candela-scroll thead th')].map(text);
    expect(heads).toEqual(['Day', 'Total', 'Cash', 'Card', 'Credit']);
    expect(text(el.querySelector('tbody tr td:nth-child(2)'))).toBe('54,000');
  });
  it('marks a corrected day with a status word', async () => {
    api.paymentDays.mockResolvedValue([pay(today, 10, { revision: 2 })]);
    await open('history');
    expect(text(el.querySelector('.status-word.is-attention'))).toBe('! Corrected');
  });
  it('writes a return in brackets', async () => {
    api.paymentDays.mockResolvedValue([pay(today, -13300)]);
    await open('history');
    expect(text(el.querySelector('tbody td .neg'))).toBe('(13,300)');
  });
  it('drops a reply that arrives after a newer one', async () => {
    await open('history');
    const slow = later();
    api.paymentDays.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([pay(today, 222)]);
    change('from', '2026-01-01');
    change('from', today);
    await tick();
    slow.settle([pay(today, 111), pay(addDays(today, -1), 111)]);
    await tick();
    expect(text(el.querySelector('tr.sum'))).toContain('1 day');
    expect(el.textContent).not.toContain('111');
  });
  it('drops a late failure too', async () => {
    await open('history');
    const slow = later();
    api.paymentDays.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([pay(today, 222)]);
    change('from', '2026-01-01');
    change('from', today);
    await tick();
    slow.fail(new Error('x'));
    await tick();
    expect(el.textContent).not.toContain('Could not load');
  });
});

describe('Credit by Customer', () => {
  it('says it is not a balance directly above the results, outside the filter card', async () => {
    await open('credit');
    const note = el.querySelector('.note-info');
    expect(text(note)).toContain('not an outstanding balance');
    expect(note.closest('.card')).toBeNull();
    expect(note.nextElementSibling.querySelector('table')).not.toBeNull();
  });
  it('opens a customer from a button a keyboard can reach, and keeps the focus there', async () => {
    await open('credit');
    const button = el.querySelector('button.candela-name');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.focus();
    button.click();
    const after = el.querySelector('button.candela-name[aria-expanded="true"]');
    expect(after).not.toBeNull();
    expect(document.activeElement).toBe(after);
    expect(el.querySelector('tr.candela-sub')).not.toBeNull();
  });
  it('writes a negative credit in brackets', async () => {
    await open('credit');
    expect(text(el.querySelector('tbody td .neg'))).toBe('(450)');
  });
  it('drops a reply that arrives after a newer one', async () => {
    await open('credit');
    const slow = later();
    api.creditRows.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([person('n', 'Newest', 5)]);
    change('from', '2026-01-01');
    change('from', today);
    await tick();
    slow.settle([person('o', 'Older', 9)]);
    await tick();
    expect(el.textContent).toContain('Newest');
    expect(el.textContent).not.toContain('Older');
  });
});

describe('Reports', () => {
  const change1 = {
    kind: 'credit',
    sale_day: today,
    customer_key: 'test',
    old_values: { credit_amount: 2300 },
    new_values: { credit_amount: -450 },
    changed_at: `${today}T10:00:00Z`,
  };
  it('scrolls both tables in their own boxes and keeps the column order paper uses', async () => {
    api.recentChanges.mockResolvedValue([change1]);
    await open('reports');
    expect(el.querySelectorAll('.candela-scroll table')).toHaveLength(2);
    expect(el.querySelector('.candela-print .candela-scroll')).not.toBeNull();
    expect([...el.querySelectorAll('.candela-print th')].map(text)).toEqual([
      'Month',
      'Days',
      'Cash',
      'Card',
      'Credit',
      'Total',
      'Credit %',
    ]);
  });
  it('brackets a correction below zero on screen and keeps the minus for paper', async () => {
    api.recentChanges.mockResolvedValue([change1]);
    await open('reports');
    expect(text(el.querySelector('.candela-scr.neg'))).toBe('(450)');
    expect(text(el.querySelector('.candela-ppr'))).toBe('−450');
  });
});

describe('Ask Candela', () => {
  const range = { from: { type: 'date' }, to: { type: 'date' } };
  const sales = { query_id: 'sales_range', title: 'Sales by date', params: range, max_days: 366 };
  const returns = { query_id: 'returns_by_date', title: 'Returns by date', params: range, max_days: 92 };
  const row = { saleDay: today, receipts: 3, cashSale: 100, cardSale: 50, creditSale: -20, totalSale: 130 };
  const done = () => ({ status: 'done', result: [row], extracted_at: new Date().toISOString() });
  const list = (over = {}) => ({ on: true, last_seen_at: new Date().toISOString(), reports: [sales, returns], ...over });
  const pass = (ms) => vi.advanceTimersByTimeAsync(ms);
  const state = () => text([...el.querySelectorAll('.candela-state .status-word')].at(-1));
  async function ask(...answers) {
    vi.useFakeTimers();
    api.reportsList.mockResolvedValue(list());
    api.createRequest.mockResolvedValue({ status: 'queued' });
    for (const a of answers) api.getRequest.mockResolvedValueOnce(a);
    await open('ask');
    el.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await pass(0);
  }

  it('says waiting, reading and read in words', async () => {
    await ask({ status: 'queued' }, { status: 'running' }, done());
    expect(state()).toBe('… Waiting');
    await pass(4000);
    expect(state()).toBe('↻ Reading');
    await pass(2000);
    expect(state()).toBe('✓ Read');
  });
  it('says failed, and timed out, in words', async () => {
    await ask({ status: 'failed', error: 'No login.' });
    await pass(2000);
    expect(state()).toBe('✕ Failed');
    expect(el.textContent).toContain('No login.');
    leave();
    api.getRequest.mockReset();
    api.getRequest.mockResolvedValue({ status: 'queued' });
    await ask();
    await pass(160_000);
    expect(state()).toBe('✕ Timed out');
  });
  it('says when the shop computer is offline', async () => {
    vi.useFakeTimers();
    api.reportsList.mockResolvedValue(list({ last_seen_at: new Date(Date.now() - 3_600_000).toISOString() }));
    await open('ask');
    expect(state()).toBe('! Offline');
  });
  it('lets an answer left on screen grow old, without redrawing the form', async () => {
    await ask(done());
    await pass(2000);
    const input = el.querySelector('[data-f="from"]');
    input.value = '2026-01-02';
    await pass(6 * 60_000);
    expect(state()).toBe('! Old');
    expect(el.textContent).toContain('Old answer, run again.');
    expect(el.textContent).toContain('6 min ago');
    expect(el.querySelector('[data-f="from"]')).toBe(input);
    expect(input.value).toBe('2026-01-02');
    await pass(10 * 60_000);
    expect(el.textContent).toContain('16 min ago');
  });
  it('leaves no timer behind when the page is left', async () => {
    await ask(done());
    await pass(2000);
    expect(vi.getTimerCount()).toBe(1);
    leave();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('lets the pinned column wrap only when the answer leads with a product name', async () => {
    const lines = { query_id: 'bill_lines', title: 'Bill lines', params: {}, max_days: 1 };
    const pinWraps = async (report, result) => {
      vi.useFakeTimers();
      api.reportsList.mockResolvedValue(list({ reports: [report] }));
      api.createRequest.mockResolvedValue({ status: 'queued' });
      api.getRequest.mockResolvedValue({ status: 'done', result: [result], extracted_at: new Date().toISOString() });
      await open('ask');
      el.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
      await pass(2000);
      return el.querySelector('table').classList.contains('candela-pin-wrap');
    };
    expect(await pinWraps(lines, { productName: 'A', qty: 1 })).toBe(true);
    leave();
    expect(await pinWraps(returns, { productName: 'A', qty: 1 })).toBe(false);
  });
  it('brackets money and quantities below zero, in a box that scrolls', async () => {
    await ask(done());
    await pass(2000);
    expect(text(el.querySelector('.candela-scroll tbody .neg'))).toBe('(20)');
    leave();
    api.reportsList.mockResolvedValue(list({ reports: [returns] }));
    api.getRequest.mockReset();
    api.getRequest.mockResolvedValue({ status: 'done', result: [{ qty: -2, value: -350 }], extracted_at: new Date().toISOString() });
    await open('ask');
    el.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await pass(2000);
    expect([...el.querySelectorAll('tbody tr:not(.sum) .neg')].map(text)).toEqual(['(2)', '(350)']);
  });
});

describe('Overview headline below zero', () => {
  it('keeps the paise, as the table under it does', async () => {
    api.paymentDays.mockResolvedValue([pay(today, -450.5)]);
    await open('overview');
    const [headline, month] = [...el.querySelectorAll('.ledger-total')];
    expect(text(headline)).toBe('Today (₨450.50)');
    expect(text(month)).toBe('Month so far (₨450.50)');
    expect(headline.classList.contains('neg')).toBe(true);
  });
});

describe('Gateway', () => {
  const minutes = (n) => new Date(Date.now() - n * 60_000).toISOString();
  const device = (name, over) => ({ name, enabled: true, last_seen_at: minutes(1), ...over });
  const feed = (dataset, over) => ({ dataset, last_ok_at: minutes(5), last_error: null, last_mode: 'live', ...over });
  const overview = (over) => ({
    on: false,
    devices: [],
    datasets: [],
    reports: [{ query_id: 'sales_range', title: 'Sales by date', enabled: false }],
    ...over,
  });
  const words = (selector) => [...el.querySelectorAll(selector)].map(text);

  it('says each computer’s health in a word with a mark', async () => {
    api.gatewayOverview.mockResolvedValue(
      overview({
        devices: [
          device('A'),
          device('B', { last_seen_at: minutes(30) }),
          device('C', { last_seen_at: null }),
          device('D', { enabled: false }),
        ],
      }),
    );
    await open('gateway');
    expect(words('p.note .status-word')).toEqual(['✓ Online', '✕ Offline', '✕ Never heard', '! Disabled']);
    expect(words('p.note').join(' ')).toContain('B: last heard from 30 min ago');
    expect(words('p.note').join(' ')).toContain('D: disabled');
  });
  it('stamps when the screen was read, and keeps that time while a switch is busy', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T10:05:00Z'));
    api.gatewayOverview.mockResolvedValue(overview());
    api.setRequestsOn.mockReturnValue(new Promise(() => {}));
    await open('gateway');
    expect(el.textContent).toContain('Read at 13 Dec, 3:05 pm');
    vi.setSystemTime(new Date('2026-12-13T11:00:00Z'));
    el.querySelector('[data-switch="*"]').click();
    expect(el.textContent).toContain('Read at 13 Dec, 3:05 pm');
  });
  it('says each feed is OK, stale, never read or in error', async () => {
    api.gatewayOverview.mockResolvedValue(
      overview({
        datasets: [
          feed('snapshot'),
          feed('products', { last_ok_at: minutes(600) }),
          feed('strLast7Days', { last_ok_at: null }),
          feed('strLineItemsLast7Days', { last_ok_at: minutes(600), last_error: 'Login failed' }),
        ],
      }),
    );
    await open('gateway');
    const rows = [...el.querySelectorAll('.candela-scroll tbody tr')];
    expect(rows.map((r) => [...r.querySelectorAll('.status-word')].map(text).join(' + '))).toEqual([
      '✓ OK',
      '! Stale',
      '! Never',
      '✕ Error + ! Stale',
    ]);
    expect(rows[3].textContent).toContain('Login failed');
  });
  it('shows On or Off beside each switch, in the interface face', async () => {
    api.gatewayOverview.mockResolvedValue(overview());
    await open('gateway');
    const button = el.querySelector('[data-switch="sales_range"]');
    expect(button.closest('td').className).toBe('candela-act');
    expect(text(button.closest('tr').querySelector('.status-word'))).toBe('– Off');
    expect(el.querySelector('.candela-page .card')).not.toBeNull();
  });
});

describe('Gateway guide', () => {
  it('marks the step numbers, warns in amber and scrolls its tables', async () => {
    await open('guide');
    const step = el.querySelector('.gg-step h3');
    expect(text(step.querySelector('.candela-stepno'))).toBe('1.');
    expect(text(step)).toContain('1. Check the old Dropbox script is still alive');
    const cautions = [...el.querySelectorAll('.candela-caution')].map(text);
    expect(cautions).toHaveLength(2);
    expect(cautions[0]).toContain('Golden rule.');
    expect(el.querySelector('.gg-step .note-error').classList.contains('candela-caution')).toBe(false);
    expect(el.querySelectorAll('table').length).toBe(el.querySelectorAll('.candela-scroll.is-prose.is-stack > table').length);
  });
  it('prints the same words on its own sheet, without the screen wrapper', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await open('guide');
    el.querySelector('[data-act="print"]').click();
    const sheet = document.getElementById('print-root');
    expect(print).toHaveBeenCalled();
    expect(text(sheet)).toContain('1. Check the old Dropbox script is still alive');
    expect(sheet.querySelector('.candela-page')).toBeNull();
    // The number is set apart on screen only: a span there moves the printed letters.
    expect(sheet.querySelector('.candela-stepno')).toBeNull();
    window.dispatchEvent(new Event('afterprint'));
    vi.unstubAllGlobals();
  });
});
