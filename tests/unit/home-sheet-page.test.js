// @vitest-environment jsdom
// The money sections of Home sit on one ruled sheet. Takings lead it; the day's total is written as a ledger figure:
// brackets for a loss, +/(…) for a change, no minus sign and no arrow.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ summary: null, stock: null }));
vi.mock('../../js/modules/home/data/api.js', () => ({
  coverSummary: vi.fn(async () => {
    if (api.summary instanceof Error) throw api.summary;
    return api.summary;
  }),
  inventoryCover: vi.fn(async () => api.stock),
  lifetimeSalesMonths: vi.fn(async () => null),
  notificationsAttention: vi.fn(async () => null),
  opsActionItems: vi.fn(async () => ({ items: [] })),
  opsRecentActivity: vi.fn(async () => ({ events: [] })),
  opsBiSummary: vi.fn(async () => null),
  opsClosingSummary: vi.fn(async () => null),
  watchClosings: vi.fn(() => () => {}),
  myPayslips: vi.fn(async () => ({ payslips: [] })),
  myRecentClosings: vi.fn(async () => []),
  myInboxList: vi.fn(async () => []),
  myInboxUnread: vi.fn(async () => 0),
  myTaskSnapshot: vi.fn(async () => null),
  myTaskList: vi.fn(async () => null),
  taskVerificationQueue: vi.fn(async () => null),
  taskTeamOverview: vi.fn(async () => null),
  taskPendingRequests: vi.fn(async () => null),
}));
const { mount } = await import('../../js/modules/home/ui/page.js');

const summary = (lastDay = {}, mtd = {}, extra = {}) => ({
  sales: {
    last_day: { date: '2026-12-05', total: 614758, diff: -24977, has_comp: true, customers: 639, ...lastDay },
    mtd: { total: 3171201, days: 5, last_year_total: 2000000, ...mtd },
    month: '2026-12-01',
    target: 16500000,
    ...extra,
  },
});
const OWNER = ['ops.view', 'sales.view_history', 'sales.view_last_day', 'inventory.view'];
let el;
const open = async (permissions = OWNER) => {
  await mount(el, { ctx: { permissions, username: 'u', full_name: 'Test Person' }, modules: [] });
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
};
const text = () => el.textContent.replace(/\s+/g, ' ');
const before = (a, b) => Boolean(el.querySelector(a).compareDocumentPosition(el.querySelector(b)) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="home"></div>';
  el = document.getElementById('home');
  api.summary = summary();
  api.stock = {
    stockValue: 98765432.1,
    reorder: { count: 1, value: 1 },
    notSold: { count: 1, value: 1 },
    excess: { count: 0, value: 0 },
    negative: { count: 7, value: -48210 },
  };
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('Home: the sheet (Owner)', () => {
  it('holds takings, the closing summary, stock and business intelligence, in that order, after Needs attention', async () => {
    await open();
    expect(el.querySelectorAll('.home-sheet')).toHaveLength(1);
    const sheet = '.home-sheet';
    for (const part of ['.home-kpis', '#home-closing-summary', '.home-stock', '#home-ops-bi'])
      expect(el.querySelector(sheet).querySelector(part), part).not.toBeNull();
    expect(before('.home-kpis', '#home-closing-summary')).toBe(true);
    expect(before('#home-closing-summary', '.home-stock')).toBe(true);
    expect(before('.home-stock', '#home-ops-bi')).toBe(true);
    expect(before('#home-priority', '.home-sheet')).toBe(true);
  });

  it('writes the figures as a ledger: brackets for a loss, +/(…) for a change, no minus sign, no arrow', async () => {
    await open();
    expect(text()).toContain('₨ 614,758');
    expect(text()).toContain('(24,977) vs COMP');
    expect(text()).toContain('+58.6% vs same days last year');
    expect(text()).toContain('(₨ 48,210)');
    for (const glyph of ['▲', '▼', '−']) expect(el.querySelector('.home-sheet').textContent, glyph).not.toContain(glyph);
  });

  it('colours a change by what it means: a gain green, a loss red, nothing at all for a change that rounds to zero', async () => {
    await open();
    expect(el.querySelector('.kpi-latest .kchip').classList.contains('neg')).toBe(true);
    expect(el.querySelector('.kpi-mtd .kchip').classList.contains('pos')).toBe(true);
    document.body.innerHTML = '<div id="home"></div>';
    el = document.getElementById('home');
    api.summary = summary({ diff: -0.4 });
    await open();
    const chip = el.querySelector('.kpi-latest .kchip');
    expect(chip.textContent.trim()).toBe('0 vs COMP');
    expect(chip.classList.contains('neg') || chip.classList.contains('pos')).toBe(false);
  });

  it('shows a gain against the comparison day as +n', async () => {
    api.summary = summary({ diff: 64792 });
    await open();
    expect(text()).toContain('+64,792 vs COMP');
    expect(el.querySelector('.kpi-latest .kchip').classList.contains('pos')).toBe(true);
  });

  it('leaves out what it cannot say: no comparison day, no last-year figure, no target', async () => {
    api.summary = summary({ has_comp: false }, { last_year_total: 0 }, { target: null });
    await open();
    expect(el.querySelector('.kpi-latest .kchip')).toBeNull();
    expect(text()).not.toContain('vs same days last year');
    expect(el.querySelector('.kpbar')).toBeNull();
    for (const bad of ['NaN', 'undefined', 'null', '(0)', '+0'])
      expect(el.querySelector('.home-sheet').textContent, bad).not.toContain(bad);
  });

  it('steps a long figure down a size so a 9-digit amount fits a phone, and leaves an ordinary one alone', async () => {
    api.summary = summary({ total: 614758 }, { total: 123456789 });
    await open();
    expect(text()).toContain('₨ 123,456,789');
    expect(el.querySelector('.kpi-mtd .kv').classList.contains('is-long')).toBe(true);
    expect(el.querySelector('.kpi-latest .kv').classList.contains('is-long')).toBe(false);
  });

  it('keeps the target bar and its width', async () => {
    await open();
    expect(el.querySelector('.kpfill').style.width).toBe('19%');
    expect(text()).toContain('19% of ₨ 16,500,000 target');
  });
});

describe('Home: the sheet (Staff)', () => {
  it('is smaller for a person with less access: only what the summary carries, never an empty frame', async () => {
    api.summary = { sales: { last_day: { date: '2026-12-05', total: 614758, has_comp: false } } };
    await open(['sales.view_last_day']);
    expect(el.querySelectorAll('.home-sheet .kpi')).toHaveLength(1);
    expect(el.querySelector('.kpi-mtd')).toBeNull();
  });

  it('is not drawn at all when there is nothing to put on it', async () => {
    api.summary = null;
    await open(['sales.view_last_day']);
    expect(el.querySelector('.home-sheet')).toBeNull();
  });

  it('is not drawn when the summary fails, and Home says so plainly', async () => {
    api.summary = new Error('boom');
    await open(['sales.view_last_day']);
    expect(el.querySelector('.home-sheet')).toBeNull();
    expect(text()).toContain('Business figures could not be loaded');
  });
});
