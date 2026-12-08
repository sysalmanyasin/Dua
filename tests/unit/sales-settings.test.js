// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const METHODS = [
  ['cash_sale', 'Cash Sale', 'Cash', 'add'],
  ['cash_returns', 'Cash Returns', 'Cash', 'sub'],
  ['bank_alfalah', 'Bank Alfalah', 'Banks', 'add'],
  ['pso', 'PSO', 'Credit Clients', 'add'],
].map(([code, label, section, sign]) => ({ code, label, section, sign, sort: 1, show_in_entry: true, active: code !== 'pso' }));
const LINES = [
  ['cash_sale', 352788],
  ['bank_alfalah', 108539],
  ['cash_returns', -30197],
  ['pso', 14212],
].map(([method_code, amount]) => ({ method_code, amount }));
const DAY = { business_date: '2026-11-04', total: 614758, comp_sale: 589781, fdpp_pos: 477, fdpp_consumer: 162, customers: 639 };

vi.mock('../../js/core/gmail.js', () => ({ gmailAvailable: () => true }));
const api = {
  listMethods: vi.fn(async () => METHODS),
  listAllMethods: vi.fn(async () => METHODS),
  latestDay: vi.fn(async () => ({ business_date: '2026-11-04' })),
  getDay: vi.fn(async () => ({ day: DAY, lines: LINES })),
  getTarget: vi.fn(async () => 16500000),
  monthTotal: vi.fn(async () => 2145000),
  getPref: vi.fn(async () => null),
  setPref: vi.fn(async () => ({ error: null })),
  setTarget: vi.fn(async () => ({ error: null })),
  saveField: vi.fn(async () => ({ error: null })),
  reorderFields: vi.fn(async () => ({ error: null })),
  listMonthlyFull: vi.fn(async () => [
    { month: '2026-11-01', total: '1600' },
    { month: '2026-10-01', total: '1500' },
    { month: '2026-09-01', total: '900' },
  ]),
  listTargets: vi.fn(async () => [
    { month: '2026-11-01', target: '2000' },
    { month: '2026-10-01', target: '1500' },
    { month: '2026-09-01', target: '1000' },
  ]),
};
vi.mock('../../js/modules/sales/data/api.js', () => api);
const tick = () => new Promise((r) => setTimeout(r, 15));
let el;
const q = (s) => el.querySelector(s);
beforeEach(() => {
  document.body.innerHTML = '<div id="p"></div>';
  el = document.getElementById('p');
  Object.values(api).forEach((f) => f.mockClear?.());
});
async function open(name, perms = ['targets.manage']) {
  const { mount } = await import(`../../js/modules/sales/ui/${name}.js`);
  await mount(el, { ctx: { permissions: perms } });
  await tick();
}

describe('Sale Report screen in the register look', () => {
  it('shows the target as "13% achieved" with a flat bar whose colour carries the meaning', async () => {
    await open('saleReport');
    const box = q('.sl-target');
    expect(box).not.toBeNull();
    expect(box.textContent).toContain('13% achieved');
    expect(box.querySelector('.kpbar .kpfill.r').style.width).toBe('13%');
  });

  it('uses amber for the middle band and green once the target is met', async () => {
    api.monthTotal.mockImplementation(async () => 13000000);
    await open('saleReport');
    expect(q('.sl-target .kpfill.a')).not.toBeNull();
    api.monthTotal.mockImplementation(async () => 17000000);
    await open('saleReport');
    expect(q('.sl-target .kpfill.g')).not.toBeNull();
    expect(q('.sl-target').textContent).toContain('100% achieved');
    api.monthTotal.mockImplementation(async () => 2145000);
  });

  it('puts Print first and alone, Copy and Send side by side, Customize rows last, with no emoji glyphs', async () => {
    await open('saleReport');
    const b = [...el.querySelectorAll('.sr-buttons .btn')];
    expect(b.map((x) => x.textContent.trim())).toEqual(['Print report', 'Copy', 'Send via Gmail', 'Customize rows']);
    expect(b[0].classList.contains('btn-primary')).toBe(true);
    expect(b[3].classList.contains('btn-ghost')).toBe(true);
    expect(q('.sr-buttons').textContent).not.toMatch(/[🖶⧉✉⚙]/u);
  });

  it('leaves the printed report text exactly as it was', async () => {
    await open('saleReport');
    const t = q('#sr-card').textContent.replace(/\s+/g, ' ').trim();
    expect(t).toBe(
      'BAHRIA TOWN SALE REPORT Date:04/Nov/2026 Cash Sale: Cash Sale (Sales Only)352,788Meezan Bank0Bank Alfalah108,539Bank Al Habib0Cash Returns (Returns Only)-30,197 Net Cash Sale:431,130 Credit Sale: PSO (Sales Only)14,212Nespak (Sales Only)0Parco (Sales Only)0Askari0LDA (Sales Only)0Tepa0Free Issue0Credit Return PSO (Returns Only)0Credit Return Nespak (Returns Only)0Credit Return Parco (Returns Only)0Credit Return Tepa (Returns Only)0Credit Return LDA (Returns Only)0 Net Credit Sale:14,212 Grand Total:₨445,342 COMP SALE589,781Difference (Total − COMP)24,977FDPP POS Sale:477FDPP Consumer POS Sale:162Customers639Till Short0Patty Cash0',
    );
  });
});

describe('Sale Book controls in the register look', () => {
  it('shows the report type as a segmented control and the actions side by side, without emoji glyphs', async () => {
    await open('reports');
    expect([...el.querySelectorAll('.seg-b')].map((x) => x.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    const acts = [...el.querySelectorAll('.rp-controls .actions .btn')].map((x) => x.textContent.trim());
    expect(acts).toEqual(['Show report', 'Print / Save as PDF']);
  });
});

describe('Targets in the register look', () => {
  it('labels every cell so a phone can stack each month as a ruled two-line row', async () => {
    await open('targets');
    const t = q('table.sl-targets');
    expect(t).not.toBeNull();
    const row = [...t.querySelectorAll('tbody tr')].find((r) => r.textContent.includes('November 2026'));
    expect([...row.children].map((c) => c.dataset.label)).toEqual(['Month', 'Sold', 'Target (₨)', 'Reached']);
  });

  it('writes the share reached as plain percentages in the status colours, and "Met" is not repeated as 100%', async () => {
    await open('targets');
    const rows = [...el.querySelectorAll('table.sl-targets tbody tr')];
    const nov = rows.find((r) => r.textContent.includes('November 2026'));
    expect(nov.lastElementChild.textContent.trim()).toBe('80%');
    expect(nov.lastElementChild.className).toContain('tg-a');
    const oct = rows.find((r) => r.textContent.includes('October 2026'));
    expect(oct.lastElementChild.textContent.trim()).toBe('Met');
    expect(oct.lastElementChild.className).toContain('tg-g');
  });
});

describe('Manage Fields in the register look', () => {
  it('draws each field as a ruled row with the name block, a switch row and a button row', async () => {
    await open('fields');
    const rows = [...el.querySelectorAll('.sl-frow')];
    expect(rows).toHaveLength(METHODS.length);
    const cash = rows.find((r) => r.textContent.includes('Cash Sale'));
    expect(cash.querySelector('.sl-fname strong').textContent).toBe('Cash Sale');
    expect(cash.querySelector('.sl-fshow input[data-show]')).not.toBeNull();
    expect([...cash.querySelectorAll('.sl-fbtns .btn')].map((b) => b.textContent.trim())).toEqual(['↑', '↓', 'Edit', 'Switch off']);
  });

  it('marks a switched-off field with a quiet chip and dims only its name', async () => {
    await open('fields');
    const off = [...el.querySelectorAll('.sl-frow')].find((r) => r.textContent.includes('PSO'));
    expect(off.classList.contains('off')).toBe(true);
    expect(off.querySelector('.chip').textContent).toBe('switched off');
    expect(off.querySelector('[data-act="on"]').textContent.trim()).toBe('Switch on');
  });
});
