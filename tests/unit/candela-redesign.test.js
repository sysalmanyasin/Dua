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
