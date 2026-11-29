// @vitest-environment jsdom
// Home draws the Quick product search only for inventory.search, and the rest of Home is unchanged either way.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/home/data/api.js', () => ({
  coverSummary: vi.fn(async () => ({ sales: { last_day: { date: '2026-11-20', total: 1000 } } })),
  inventoryCover: vi.fn(async () => null),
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
const start = vi.hoisted(() => vi.fn(() => null));
vi.mock('../../js/modules/home/ui/quick-search.js', () => ({ startQuickSearch: start }));
const { mount } = await import('../../js/modules/home/ui/page.js');

let el;
const open = async (permissions) => {
  await mount(el, { ctx: { permissions, username: 'u', full_name: 'Test Person' }, modules: [] });
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="home"></div>';
  el = document.getElementById('home');
  start.mockClear();
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('Home: Quick product search', () => {
  it('is not drawn, and its code is not run, without inventory.search', async () => {
    await open(['inventory.view', 'sales.view_last_day']);
    expect(el.querySelector('#home-quick-search')).toBeNull();
    expect(start).not.toHaveBeenCalled();
    expect(el.querySelector('.home-top h1')).not.toBeNull(); // the rest of Home is there
  });

  it('is drawn below the greeting and started with the person’s permissions for inventory.search', async () => {
    await open(['inventory.search', 'sales.view_last_day']);
    const host = el.querySelector('#home-quick-search');
    expect(host).not.toBeNull();
    expect(host.previousElementSibling.matches('#home-favourites')).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][0].host).toBe(host);
    expect(start.mock.calls[0][0].ctx.permissions).toContain('inventory.search');
  });

  it('is there for the Owner view too, and does not replace Needs attention or the numbers', async () => {
    await open(['ops.view', 'inventory.search', 'inventory.view', 'sales.view_last_day', 'sales.view_history']);
    expect(el.querySelector('#home-quick-search')).not.toBeNull();
    expect(el.querySelector('#home-priority')).not.toBeNull();
    expect(el.querySelector('.home-kpis')).not.toBeNull();
  });
});
