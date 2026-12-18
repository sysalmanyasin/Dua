// @vitest-environment jsdom
// Open for review on Home, the reviewed mark and highlights on the Individual review screen, and shared highlights on the Overview.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/audit/data/api.js', () => ({
  compileOverview: vi.fn(),
  compiledRows: vi.fn(),
  liveBalances: vi.fn(async () => []),
  listPeopleForAudit: vi.fn(async () => []),
  roundHighlights: vi.fn(async () => []),
  isReviewed: vi.fn(async () => false),
  markReviewed: vi.fn(async () => null),
  setHighlight: vi.fn(async () => null),
}));
vi.mock('../../js/modules/home/data/api.js', () => ({ pendingReviews: vi.fn(async () => []) }));

const api = await import('../../js/modules/audit/data/api.js');
const home = await import('../../js/modules/home/data/api.js');
const { mount } = await import('../../js/modules/audit/ui/compile.js');
const { startReviews } = await import('../../js/modules/home/ui/reviews.js');
const { splitHighlights } = await import('../../js/modules/audit/domain/highlights.js');
const { getView, setView } = await import('../../js/modules/audit/domain/nav.js');

const tick = () => new Promise((r) => setTimeout(r, 0));
const root = () => document.getElementById('root');
const overview = () => ({
  round: { id: 'r1', engagement_id: 'e1', round_number: 4, round_suffix: null, state: 'compiled', version: 1, items: 1 },
  assignments: [],
  compilation: { id: 'c1', revision: 1, item_count: 1, variance_count: 1, variance_value: -20, auditor_notes: [], with_missing: false },
  history: [],
  conflicts: [],
  corrections: [],
});
const rows = {
  rows: [
    { round_item_id: 'i1', code: 'A1', name: 'Alpha', company: 'Acme', system_qty: 5, counted_qty: 3, variance: -2, variance_value: -20 },
  ],
  total: 1,
};
const review = async (permissions) => {
  await mount(root(), { ctx: { permissions }, screen: 'individual' });
  await tick();
};

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  vi.clearAllMocks();
  sessionStorage.clear();
  setView({ engagement: 'e1', round: 'r1' });
  api.compileOverview.mockResolvedValue(overview());
  api.compiledRows.mockResolvedValue(rows);
});

describe('Individual review screen', () => {
  it('asks for the items A to Z', async () => {
    await review(['audit.review']);
    expect(api.compiledRows).toHaveBeenCalledWith(expect.objectContaining({ byName: true }));
  });

  it('highlights and removes a highlight', async () => {
    await review(['audit.review']);
    const button = () => root().querySelector('[data-act="highlight"]');
    button().click();
    await tick();
    expect(api.setHighlight).toHaveBeenLastCalledWith('i1', true);
    expect(button().textContent).toContain('Remove highlight');
    button().click();
    await tick();
    expect(api.setHighlight).toHaveBeenLastCalledWith('i1', false);
    expect(button().getAttribute('aria-pressed')).toBe('false');
  });

  it('marks the round as reviewed', async () => {
    await review(['audit.review']);
    root().querySelector('[data-act="reviewed"]').click();
    await tick();
    expect(api.markReviewed).toHaveBeenCalledWith('r1');
    expect(root().querySelector('[data-reviewed]')).not.toBeNull();
    expect(root().querySelector('[data-act="reviewed"]')).toBeNull();
  });

  it('shows neither control without audit.review', async () => {
    await review(['audit.view']);
    expect(root().querySelector('[data-act="reviewed"], [data-act="highlight"]')).toBeNull();
    expect(api.roundHighlights).not.toHaveBeenCalled();
  });
});

describe('Open for review on Home', () => {
  const row = (n) => ({
    person_id: `p${n}`,
    person_name: `Person ${n}`,
    engagement_id: 'e1',
    round_id: `r${n}`,
    round_label: String(n),
    state: 'compiled',
    started_at: `2026-12-0${n}T08:00:00Z`,
    item_count: 10,
    variance_count: 2,
    variance_value: -50,
    template_name: null,
    companies: ['Acme'],
  });

  it('lists the pending rounds and opens the exact one', async () => {
    home.pendingReviews.mockResolvedValue([row(1), row(2)]);
    startReviews({ host: root() });
    await tick();
    const cards = [...root().querySelectorAll('[data-round]')].map((c) => c.textContent.replace(/\s+/g, ' '));
    expect(cards[0]).toContain('Round 2 Person 2');
    expect(cards[0]).toContain('Acme');
    expect(cards[0]).toContain('10 items · 2 differences');
    root().querySelectorAll('[data-review]')[1].click();
    expect(getView()).toEqual({ engagement: 'e1', round: 'r1' });
  });

  it('says so when nothing waits, and when it cannot load', async () => {
    home.pendingReviews.mockResolvedValue([]);
    startReviews({ host: root() });
    await tick();
    expect(root().querySelector('[data-empty]')).not.toBeNull();
    home.pendingReviews.mockRejectedValue(new Error('offline'));
    root().querySelector('[data-review-refresh]').click();
    await tick();
    expect(root().querySelector('[role="alert"]')).not.toBeNull();
  });
});

describe('highlight grouping', () => {
  it('splits by the sign of the quantity, largest amount first', () => {
    const h = (name, variance, variance_value) => ({ name, variance, variance_value });
    const out = splitHighlights([h('a', 1, 10), h('b', -1, -5), h('c', 2, 90), h('d', -4, -70), h('e', 0, 0)]);
    expect(out.plus.map((r) => r.name)).toEqual(['c', 'a']);
    expect(out.less.map((r) => r.name)).toEqual(['d', 'b']);
  });
});
