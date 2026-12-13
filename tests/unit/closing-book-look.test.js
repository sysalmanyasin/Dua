// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// Closing Book and Bill Number Sheet chrome: one clear action per screen, and the A4 preview on a quiet backdrop.
const PAGE = {
  closing_id: 'c1',
  business_date: '2026-11-08',
  kind: 'night',
  seq: 10,
  mode: 'shift',
  revision: 1,
  is_opening: false,
  inputs: { last_bill_no: 520 },
  results: { net_sale: 7900, net_cash: 7000, shift_variance: -250 },
};
const api = { closingBook: vi.fn(async () => [PAGE]), ownBook: vi.fn(async () => [PAGE]) };
vi.mock('../../js/modules/closing/data/api.js', () => api);

const tick = () => vi.advanceTimersByTimeAsync(20);
let el;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
});
afterEach(() => vi.useRealTimers());

describe('Closing Book chrome', () => {
  it('has Download PDF as the one primary action, straight after the range summary line', async () => {
    const { mount } = await import('../../js/modules/closing/ui/book.js');
    await mount(el);
    await tick();
    const primary = el.querySelectorAll('.btn-primary');
    expect(primary).toHaveLength(1);
    expect(primary[0].id).toBe('bk-pdf');
    const count = el.querySelector('#bk-count');
    expect(count.textContent).toMatch(/\d+ closings? · \d+ PDF pages/);
    expect(count.nextElementSibling.contains(primary[0])).toBe(true);
  });
  it('keeps the range form: presets, both dates, first and last shift, Show', async () => {
    const { mount } = await import('../../js/modules/closing/ui/book.js');
    await mount(el);
    await tick();
    expect(el.querySelector('.cls-presets')).not.toBeNull();
    expect(el.querySelectorAll('.cls-presets [data-preset]').length).toBeGreaterThanOrEqual(3);
    for (const id of ['bk-from', 'bk-to', 'bk-from-shift', 'bk-to-shift', 'bk-apply'])
      expect(el.querySelector(`#${id}`), id).not.toBeNull();
    expect(el.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
  });
});

describe('Bill Number Sheet chrome', () => {
  it('has Print A4 as the one primary action and the sheet preview in its own backdrop host', async () => {
    const { mount } = await import('../../js/modules/closing/ui/bills.js');
    await mount(el);
    await tick();
    const primary = el.querySelectorAll('.btn-primary');
    expect(primary).toHaveLength(1);
    expect(primary[0].dataset.act).toBe('print');
    expect(el.querySelector('.cls-a4-wrap .cls-a4')).not.toBeNull();
  });
  it('still has no inline style in either page', () => {
    for (const f of ['bills', 'book']) expect(readFileSync(`js/modules/closing/ui/${f}.js`, 'utf8')).not.toMatch(/style=/);
  });
});
