// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const day = (d, total, comp, extra = {}) => ({
  business_date: d,
  total: String(total),
  comp_sale: comp === null ? null : String(comp),
  diff: comp === null ? null : total - comp,
  customers: 10,
  low_sale_reason: null,
  cash_sale: String(total),
  cash_returns: '0',
  fdpp_pos: '0',
  fdpp_consumer: '0',
  ...extra,
});
const api = {
  listMonthly: vi.fn(async () => [
    { month: '2026-11-01', total: '1600', days: 2, comp_sale: '800', customers: 16 },
    { month: '2026-10-01', total: '2000', days: 31, comp_sale: '1900', customers: 300 },
    { month: '2025-11-01', total: '1000', days: 30, comp_sale: '900', customers: 100 },
    { month: '2025-10-01', total: '2200', days: 31, comp_sale: '2000', customers: 300 },
  ]),
  listMonthlyHistory: vi.fn(async () => [{ month: '2021-04-01', total: '9000', comp_sale: null, customers: 300 }]),
  listTargets: vi.fn(async () => [
    { month: '2026-11-01', target: '2000' },
    { month: '2026-10-01', target: '1500' },
  ]),
  listDays: vi.fn(async () => [day('2026-11-02', 900, 1000), day('2026-11-01', 800, 600), day('2026-10-31', 500, 500)]),
  listMethods: vi.fn(async () => []),
  getDay: vi.fn(async () => ({ day: day('2026-11-02', 900, 1000), lines: [] })),
  listRevisions: vi.fn(async () => []),
  listDailyReport: vi.fn(async () => [day('2026-11-02', 900, 1000), day('2026-11-01', 700, 600)]),
  lastClosedDay: vi.fn(async () => ({ business_date: '2026-11-02', total: '1234567' })),
};
vi.mock('../../js/modules/sales/data/api.js', () => api);
HTMLDialogElement.prototype.showModal ??= function () {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close ??= function () {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};
const tick = () => new Promise((r) => setTimeout(r, 15));
let el;
const q = (s) => el.querySelector(s);
const text = () => el.textContent.replace(/\s+/g, ' ');
beforeEach(() => {
  document.body.innerHTML = '<div id="p"></div>';
  el = document.getElementById('p');
  sessionStorage.clear();
  location.hash = '';
  Object.values(api).forEach((f) => f.mockClear());
});
async function open(name, ctx = { permissions: [] }) {
  const { mount } = await import(`../../js/modules/sales/ui/${name}.js`);
  await mount(el, { ctx });
  await tick();
}

describe('Index in the register look', () => {
  it('writes growth as +60.0% or (9.1%), with no arrows and no minus sign', async () => {
    await open('index');
    const nov = q('.month-card[data-month="2026-11"]');
    expect(nov.textContent).toContain('+60.0% vs last year');
    const oct = q('.month-card[data-month="2026-10"]');
    expect(oct.textContent).toContain('(9.1%) vs last year');
    expect(el.textContent).not.toMatch(/[▲▼−]/);
  });

  it('writes the month difference as +100 or (1,287)', async () => {
    await open('index');
    expect(q('.month-card[data-month="2026-10"]').textContent).toContain('Diff +100');
    expect(q('.month-card[data-month="2026-11"]').textContent).toContain('Diff +800');
  });

  it('says "Target met" when the target is reached, and never repeats "100% of target"', async () => {
    api.listTargets.mockImplementationOnce(async () => [
      { month: '2026-11-01', target: '2000' },
      { month: '2026-10-01', target: '1500' },
    ]);
    await open('index');
    const oct = q('.month-card[data-month="2026-10"]');
    expect(oct.textContent).toContain('Target met');
    expect(el.textContent).not.toContain('100% of target');
    expect(q('.month-card[data-month="2026-11"]').textContent).toContain('80% of target');
  });

  it('gives each month card a head row with the name and the total, then the detail lines', async () => {
    await open('index');
    const head = q('.month-card[data-month="2026-11"] .sl-mc-head');
    expect(head.querySelector('.mc-name').textContent).toBe('November');
    expect(head.querySelector('.mc-total').textContent).toContain('1,600');
  });
});

describe('Daily Data in the register look', () => {
  it('puts the day count beside the month name and shows the month diff in brackets or plus', async () => {
    await open('data');
    const s = q('details.month[data-month="2026-11"] summary');
    expect(s.querySelector('.m-name .m-days').textContent).toBe('2 days');
    expect(s.querySelector('.m-sub').textContent).toBe('+100');
    expect(s.querySelector('.m-sub').classList.contains('pos')).toBe(true);
  });

  it('writes each day difference as +100 or (100) with no minus sign', async () => {
    await open('data');
    const cells = [...el.querySelectorAll('tr[data-day] td.num:nth-child(4)')].map((c) => c.textContent.trim());
    expect(cells).toEqual(['(100)', '+200']);
    expect(el.textContent).not.toContain('−');
  });

  it('opens a day with sentence-case labels and a bracketed difference', async () => {
    await open('data');
    q('tr[data-day="2026-11-02"]').click();
    await tick();
    const dlg = document.querySelector('dialog.dlg');
    const t = dlg.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('Total sale');
    expect(t).toContain('(100)');
    expect(t).not.toMatch(/TOTAL SALE|DIFF\b/);
    dlg.close();
  });
});

describe('Diff Report in the register look', () => {
  it('writes the running total and every month difference as +n or (n), without a minus sign', async () => {
    await open('diff');
    const cum = q('.total-card .neg, .total-card .pos');
    expect(cum.textContent).toMatch(/^(\+[\d,]+|\([\d,]+\))$/);
    for (const s of el.querySelectorAll('details.month summary .m-total')) {
      expect(s.textContent.trim()).toMatch(/^(\+[\d,]+|\([\d,]+\)|0|–)$/);
    }
    expect(el.textContent).not.toContain('−');
  });

  it('lays each month out as two lines on a phone: name and difference, then the running total', async () => {
    await open('diff');
    const d = q('details.month.sl-dm');
    expect(d).not.toBeNull();
    expect(d.querySelector('summary .m-sub').textContent).toContain('running');
  });

  it('labels are sentence case', async () => {
    await open('diff');
    expect(text()).toContain('Cumulative diff');
    expect(text()).not.toMatch(/CUMULATIVE|MONTHS/);
  });
});

describe('Cash to be Deposited in the register look', () => {
  it('pins the selection total as a flat bar with a Breakdown button, not a card', async () => {
    await open('deposit');
    const bar = q('.sl-sel');
    expect(bar).not.toBeNull();
    expect(bar.classList.contains('card')).toBe(false);
    expect(bar.querySelector('[data-act="view"]').textContent).toBe('Breakdown');
    expect(bar.textContent).toContain('0 days');
  });

  it('updates the bar as days are ticked, and each tick sits in a full-row label', async () => {
    await open('deposit');
    const box = q('.sl-check input[data-day="2026-11-02"]');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(q('.sl-sel').textContent).toContain('1 day');
    expect(q('.sl-sel').textContent).toContain('900');
    expect(q('.sl-sel [data-act="view"]').disabled).toBe(false);
  });

  it('keeps the equation in words, not with minus and plus glyphs', async () => {
    await open('deposit');
    expect(q('.hero, header, h1')?.parentElement.textContent ?? el.textContent).not.toContain('−');
  });
});

describe('Last Day in the register look', () => {
  it('shows one register total, not a total card inside a card, labelled "Total sale"', async () => {
    await open('yesterday');
    expect(q('.sl-register')).not.toBeNull();
    expect(q('.card .total-card')).toBeNull();
    expect(text()).toContain('Total sale');
    expect(text()).toContain('1,234,567');
    expect(text()).not.toContain('TOTAL SALE');
  });
});
