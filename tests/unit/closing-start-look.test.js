// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Start leads with the draft to continue; the saved closing leads with its ruled-off result. Behaviour is unchanged.
const api = {
  myRecent: vi.fn(async () => []),
  savedList: vi.fn(async () => []),
  ownBook: vi.fn(async () => []),
};
vi.mock('../../js/modules/closing/data/api.js', () => api);

const all = ['closing.enter_own', 'closing.settings', 'closing.view_all', 'closing.review', 'closing.correct'];
const rec = (o) => ({
  business_date: '2026-11-08',
  kind: 'evening',
  seq: 9999,
  mode: 'shift',
  status: 'submitted',
  is_opening: false,
  ...o,
});
let el;
beforeEach(() => {
  document.body.innerHTML = '<div id="page"></div>';
  el = document.getElementById('page');
  api.myRecent.mockImplementation(async () => []);
  api.savedList.mockImplementation(async () => []);
});
const start = async (perms = all) => {
  const { mount } = await import('../../js/modules/closing/ui/start.js');
  await mount(el, { ctx: { permissions: perms } });
  await new Promise((r) => setTimeout(r, 20));
};
const before = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('Start', () => {
  const draft = rec({ key: 'kd', closing_id: 'd1', business_date: '2026-11-09', kind: 'night', seq: 10, status: 'draft', staff: 'Bilal' });
  it('puts the day card first, then the pages, the calendar, the saved records and the opening card', async () => {
    api.myRecent.mockImplementation(async () => [draft]);
    api.savedList.mockImplementation(async () => []);
    await start();
    const day = el.querySelector('#cls-day');
    const pages = el.querySelector('.cls-pages');
    const cal = el.querySelector('.cls-cal');
    const records = el.querySelector('#cls-records');
    expect(day && pages && cal && records).toBeTruthy();
    expect(before(day, pages)).toBe(true);
    expect(before(pages, cal)).toBe(true);
    expect(before(cal, records)).toBe(true);
  });
  it('lists all nine page links in a wrapped list, not a sideways-scrolling row', async () => {
    await start();
    expect(el.querySelectorAll('.cls-pages a')).toHaveLength(9);
    expect(el.querySelector('.cls-chips')).toBeNull();
  });
  it('lists only the links this person may open', async () => {
    await start(['closing.enter_own']);
    expect([...el.querySelectorAll('.cls-pages a')].map((a) => a.textContent.trim())).toEqual(['Bill Number Sheet']);
  });
  it('keeps the draft in the day card and still lists it under Saved records', async () => {
    api.myRecent.mockImplementation(async () => [draft, rec({ closing_id: 's1' })]);
    await start();
    expect(el.querySelector('#cls-day [data-act="continue"][data-key="kd"]')).not.toBeNull();
    expect(el.querySelector('#cls-records [data-act="continue"][data-key="kd"]')).not.toBeNull();
  });
});

describe('Saved closing', () => {
  const base = {
    closing_id: 'c1',
    business_date: '2026-11-25',
    kind: 'evening',
    seq: 9999,
    mode: 'shift',
    is_opening: false,
    staff: 'Ali',
    inputs: {},
    results: { net_sale: 126146, net_cash: 125646, shift_variance: -500, final_net_sale: -1777, final_net_cash: -43321 },
  };
  const open = async (page) => {
    sessionStorage.setItem('dua.closing.view', JSON.stringify({ id: 'c1' }));
    api.ownBook.mockResolvedValue([page]);
    const { mount } = await import('../../js/modules/closing/ui/view.js');
    await mount(el);
    await new Promise((r) => setTimeout(r, 20));
  };
  it('opens with the ruled-off result: net sale, net cash and the variance in words', async () => {
    await open(base);
    const rule = el.querySelector('.cls-ruleoff');
    expect(rule).not.toBeNull();
    const t = rule.textContent.replace(/\s+/g, ' ');
    expect(t).toContain('126,146.00');
    expect(t).toContain('125,646.00');
    const word = rule.querySelector('.status-word');
    expect(word.textContent.trim()).toBe('▼ Less 500.00');
    expect(word.classList.contains('is-bad')).toBe(true);
    expect(rule.querySelectorAll('.ledger-total')).toHaveLength(2);
    expect(before(rule, el.querySelector('.cls-prev'))).toBe(true);
  });
  it('reads a shortfall in brackets and red on the net figures, and a clean close as a green tick', async () => {
    await open({ ...base, results: { ...base.results, net_sale: -50, net_cash: 10, shift_variance: 0 } });
    const rule = el.querySelector('.cls-ruleoff');
    expect(rule.querySelector('.ledger-total.neg').textContent).toContain('(50.00)');
    const word = rule.querySelector('.status-word');
    expect(word.textContent.trim()).toBe('✓ Variance');
    expect(word.classList.contains('is-ok')).toBe(true);
  });
  it('shows no rule-off for the opening closing', async () => {
    await open({ ...base, is_opening: true });
    expect(el.querySelector('.cls-ruleoff')).toBeNull();
  });
  it('keeps the Aggregated Final card last', async () => {
    await open(base);
    const card = el.querySelector('[aria-label="Aggregated Final Closing"]');
    expect(card.closest('.cls-grid').lastElementChild).toBe(card);
  });
});
