// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// Review and Settings: the variance as a status word, and the three numbers first in Settings.
const row = (id, v, over = {}) => ({
  closing_id: id,
  business_date: '2026-11-08',
  kind: 'night',
  seq: 10,
  mode: 'shift',
  revision: 1,
  is_opening: false,
  staff: 'Ayesha',
  inputs: {},
  results: { net_sale: 7900, net_cash: 7000, shift_variance: v },
  ...over,
});
const api = {
  closingBook: vi.fn(),
  reopen: vi.fn(),
  changeMode: vi.fn(),
  listStripsAll: vi.fn(async () => [{ id: 's1', label: 'Panadol', group_name: '', price: 25, sort: 1, active: true }]),
  listAccountsAll: vi.fn(async () => [
    { id: 'a1', kind: 'named', tier_no: null, label: 'Hospital', sort: 1, active: true },
    { id: 'a2', kind: 'tier_name', tier_no: 1, label: 'Staff', sort: 1, active: true },
  ]),
  listAuditItemsAll: vi.fn(async () => [{ code: 'PAN-500', name: 'Panadol 500', sort: 1, active: true }]),
  readClosingSettings: vi.fn(async () => ({ till_float: 45000, per_customer_charge: 1 })),
  readAuditRequired: vi.fn(async () => true),
};
vi.mock('../../js/modules/closing/data/api.js', () => api);

const tick = () => vi.advanceTimersByTimeAsync(20);
let el;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
});
afterEach(() => vi.useRealTimers());

describe('Review variance', () => {
  const open = async (rows) => {
    api.closingBook.mockImplementation(async () => rows);
    const { mount } = await import('../../js/modules/closing/ui/review.js');
    await mount(el, { ctx: { permissions: [] } });
    await tick();
  };
  const word = (id) => el.querySelector(`[data-closing="${id}"] .cls-kv .status-word`);
  it('writes the variance as a status word whose tone follows the amount, and a plus is never bad', async () => {
    await open([row('ok0', 0), row('okSmall', -80), row('warn', -500), row('bad', -1500), row('plus', 5000)]);
    expect(word('ok0').className).toContain('is-ok');
    expect(word('okSmall').className).toContain('is-ok');
    expect(word('warn').className).toContain('is-attention');
    expect(word('bad').className).toContain('is-bad');
    expect(word('plus').className).not.toContain('is-bad');
    expect(word('plus').className).toContain('is-ok');
  });
  it('keeps the words that say the direction, whatever the tone', async () => {
    await open([row('warn', -500), row('plus', 5000)]);
    expect(word('warn').textContent).toBe('500.00 (Less)');
    expect(word('plus').textContent).toBe('5,000.00 (Plus)');
  });
});

describe('Settings', () => {
  it('leads with the three numbers and gives every section heading the same card-title style', async () => {
    const { mount } = await import('../../js/modules/closing/ui/settings.js');
    await mount(el);
    await tick();
    const cards = [...el.querySelectorAll('.cls-grid > .card')];
    expect(cards[0].id).toBe('set-numbers');
    expect(cards[0].querySelectorAll('.cls-list > li')).toHaveLength(3);
    const tier = [...el.querySelectorAll('.sec-label')].find((h) => h.textContent === 'Staff tier names');
    expect(tier.parentElement.classList.contains('card')).toBe(true);
    expect(el.querySelectorAll('[style]')).toHaveLength(0);
  });
});
