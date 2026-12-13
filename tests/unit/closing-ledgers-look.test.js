// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// The Credit, Misc and history pages: ruled sheets, the stored Total credit as a ledger total, negatives bracketed, one tab row.
const snap = (over = {}) => ({
  closing_id: 'c1',
  business_date: '2026-11-08',
  kind: 'night',
  seq: 10,
  mode: 'shift',
  revision: 1,
  is_opening: false,
  prev_credit: 2000,
  credit_adj: 0,
  debt_e: 3200,
  lines: [{ line_id: 'l1', kind: 'named', label: 'Ali', amount: 1200 }],
  ...over,
});
const PAGE = (id, kind, results) => ({
  id,
  kind,
  business_date: '2026-11-08',
  seq: 10,
  revision: 1,
  inputs: { ret_manual_1: 500 },
  results,
});
const api = {
  creditLedger: vi.fn(async () => []),
  miscLedger: vi.fn(async () => ({
    as_of: { closing_id: 'c1', business_date: '2026-11-08', kind: 'morning', seq: 20 },
    open: [{ charge_id: 'm1', label: 'Old charge', amount: 700, first_date: '2026-11-02', age_days: 60 }],
    closed: [{ charge_id: 'm3', label: 'Courier', amount: 500, first_date: '2026-11-07', last_date: '2026-11-08', age_days: 1 }],
  })),
  closingBook: vi.fn(async () => [PAGE('p1', 'evening', { cc_curr: 100, cc_total: 250, total_returns: 500 })]),
};
vi.mock('../../js/modules/closing/data/api.js', () => api);

const tick = () => vi.advanceTimersByTimeAsync(20);
let el;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
  Object.values(api).forEach((f) => f.mockClear());
});
afterEach(() => vi.useRealTimers());

describe('Credit Ledger look', () => {
  const open = async (rows) => {
    api.creditLedger.mockImplementation(async () => rows);
    const { mount } = await import('../../js/modules/closing/ui/credit.js');
    await mount(el);
    await tick();
  };
  it('draws the stored Total credit as a ledger total with its label, once per snapshot', async () => {
    await open([snap(), snap({ closing_id: 'c2', kind: 'morning' })]);
    const totals = el.querySelectorAll('.cls-snap .ledger-total');
    expect(totals).toHaveLength(2);
    expect(totals[0].textContent).toContain('Total credit');
    expect(totals[0].textContent).toContain('3,200.00');
    expect(totals[0].querySelector('.ledger-total-label').textContent).toBe('Total credit');
  });
  it('brackets a negative line and total and turns the total red; a plus stays plain', async () => {
    await open([snap({ debt_e: -450, lines: [{ line_id: 'l1', kind: 'named', label: 'Ali', amount: -300 }] })]);
    const a = el.querySelector('.cls-snap');
    expect(a.textContent).toContain('(300.00)');
    expect(a.textContent).not.toContain('−300.00');
    const total = a.querySelector('.ledger-total');
    expect(total.textContent).toContain('(450.00)');
    expect(total.classList.contains('neg')).toBe(true);
    await open([snap()]);
    expect(el.querySelector('.cls-snap .ledger-total').classList.contains('neg')).toBe(false);
  });
  it('writes a reduction in the adjustment line in brackets but does not call it wrong: no red', async () => {
    await open([snap({ credit_adj: -75 })]);
    const adj = [...el.querySelectorAll('.cls-kv > div')].find((d) => d.textContent.includes('Adjustment'));
    expect(adj.textContent).toContain('(75.00)');
    expect(adj.querySelector('.neg')).toBeNull();
  });
  it('keeps a 60-character name and a 9-digit credit inside the row', async () => {
    await open([snap({ debt_e: 987654321.5, lines: [{ line_id: 'l1', kind: 'named', label: 'N'.repeat(60), amount: 987654321.5 }] })]);
    expect(el.querySelector('.cls-snap .ledger-total').textContent).toContain('987,654,321.50');
    expect(el.querySelectorAll('[style]')).toHaveLength(0);
  });
});

describe('Misc Ledger look', () => {
  it('has a mono right-aligned amount on every row, no total, and no age colour', async () => {
    const { mount } = await import('../../js/modules/closing/ui/misc.js');
    await mount(el);
    await tick();
    const amounts = el.querySelectorAll('.cls-list li .cls-amount');
    expect(amounts).toHaveLength(2);
    expect(el.querySelector('.ledger-total')).toBeNull();
    expect(el.querySelectorAll('[class*="age"], [class*="old"], [class*="late"]')).toHaveLength(0);
    expect(el.querySelector('#misc-open li').textContent).toContain('60 days');
  });
});

describe('History pages look', () => {
  it('share one tab row, with the current page marked by aria-current', async () => {
    const { mountTab } = await import('../../js/modules/closing/ui/history.js');
    for (const tab of ['cc', 'rbd', 'mediq']) {
      await mountTab(el, tab);
      await tick();
      const row = el.querySelector('nav.cls-tabs[aria-label="History tabs"]');
      expect(row, tab).not.toBeNull();
      const links = [...row.querySelectorAll('a')];
      expect(links.map((a) => a.textContent.trim())).toEqual(['CC', 'RBD', 'MEDIQ']);
      expect(links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent.trim())).toEqual([
        { cc: 'CC', rbd: 'RBD', mediq: 'MEDIQ' }[tab],
      ]);
      expect(links.every((a) => !a.classList.contains('btn'))).toBe(true);
    }
  });
});
