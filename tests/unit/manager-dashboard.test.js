// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = {
  creditMonth: vi.fn(),
  salaryMonth: vi.fn(),
  genericMonth: vi.fn(),
  incentiveMonth: vi.fn(),
  pettyMonth: vi.fn(),
  ledgersList: vi.fn(),
  ledgerView: vi.fn(),
  inboxCount: vi.fn(),
};
vi.mock('../../js/modules/manager/data/api.js', () => api);

const { mount } = await import('../../js/modules/manager/ui/dashboard.js');

const ALL = ['credit.view', 'mgmt.salary', 'mgmt.incentive', 'mgmt.petty_cash', 'mgmt.ledgers', 'mgmt.inbox_file', 'mgmt.staff_view'];
const tick = () => new Promise((r) => setTimeout(r, 0));

// ── invented data ──
const person = (name, net) => ({ full_name: name, net });
const ledger = (code, name, balance, extra = {}) => ({
  ledger_id: `id-${code}`,
  code,
  name,
  balance,
  entry_count: 3,
  categories: [],
  ...extra,
});
const seed = ({ credit = [person('Test Person One', -1200), person('Test Person Two', 800)], ledgers } = {}) => {
  api.creditMonth.mockResolvedValue(credit);
  api.salaryMonth.mockResolvedValue([{ net: 100 }]);
  api.genericMonth.mockResolvedValue([{ final: 50 }]);
  api.incentiveMonth.mockResolvedValue({ net_inc: 25 });
  api.pettyMonth.mockResolvedValue([]);
  api.ledgersList.mockResolvedValue(
    ledgers ?? [ledger('jazzcash', 'Jazz Cash', 5000), ledger('expense', 'Patty / Expenses', -300), ledger('misc1', 'Test Misc', 70)],
  );
  api.ledgerView.mockResolvedValue([]);
  api.inboxCount.mockResolvedValue(4);
};

let el;
const open = async (permissions = ALL) => {
  document.body.innerHTML = '<div id="m"></div>';
  el = document.getElementById('m');
  await mount(el, { ctx: { permissions } });
  await tick();
  await tick();
};
const q = (s) => el.querySelector(s);
const cards = () => [...el.querySelectorAll('.md-ledger-card')];
const cardOf = (title) => cards().find((c) => c.querySelector('h3').textContent.includes(title));

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  seed();
});

describe('manager dashboard in the register style', () => {
  it('links each ledger card with the word Open, no arrow glyph', async () => {
    await open();
    const links = [...el.querySelectorAll('.md-ledger-head a')].map((a) => a.textContent.trim());
    expect(links.length).toBeGreaterThanOrEqual(3);
    expect(links.every((t) => t === 'Open')).toBe(true);
  });

  it('writes money owed as ledger figures, negatives in brackets and never with a minus sign', async () => {
    await open();
    const staff = cardOf('Staff Credit');
    expect(staff.querySelector('.md-ledger-total').textContent.trim()).toBe('(400)');
    const rows = [...staff.querySelectorAll('.md-detail-row strong')].map((s) => s.textContent.trim());
    expect(rows).toEqual(['(1,200)', '800']);
    expect(el.textContent).not.toContain('−');
  });

  it('marks a negative total with the neg class and a positive one without', async () => {
    await open();
    expect(cardOf('Staff Credit').querySelector('.md-ledger-total').classList.contains('neg')).toBe(true);
    expect(cardOf('Jazz Cash').querySelector('.md-ledger-total').classList.contains('neg')).toBe(false);
    expect(q('.md-total-band b').classList.contains('neg')).toBe(false);
  });

  it('puts a rupee sign on the grand total only', async () => {
    await open();
    expect(q('.md-total-band b').textContent.trim()).toBe('₨4,370');
    expect(cardOf('Jazz Cash').querySelector('.md-ledger-total').textContent).not.toContain('₨');
  });

  it('uses sentence case for section titles and labels', async () => {
    await open();
    const titles = [...el.querySelectorAll('.md-section-title h2, .md-eyebrow, .md-total-band strong')].map((e) => e.textContent.trim());
    expect(titles).toEqual(expect.arrayContaining(['Misc sections', 'Working summary', 'Quick access', 'Total outstanding credits']));
    expect(titles.some((t) => t !== t.toLowerCase() && t === t.toUpperCase() && /[A-Z]{3}/.test(t))).toBe(false);
  });

  it('shows a negative expense category in brackets once the category is opened', async () => {
    api.ledgersList.mockResolvedValue([ledger('expense', 'Patty / Expenses', -300, { categories: [{ id: 'c1', name: 'Test Category' }] })]);
    api.ledgerView.mockResolvedValue([
      {
        entry_id: 'e1',
        category_id: 'c1',
        category_name: 'Test Category',
        entry_date: '2026-12-01',
        effect: -1,
        amount: 300,
        description: 'Test line',
      },
    ]);
    await open();
    const head = q('[data-exp-cat]');
    expect(head.querySelector('strong').textContent.trim()).toBe('(300)');
    head.click();
    await tick();
    expect(q('.md-entry b').textContent.trim()).toBe('(300)');
    expect(el.textContent).not.toContain('−');
  });
});
