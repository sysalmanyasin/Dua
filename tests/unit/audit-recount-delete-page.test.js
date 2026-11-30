// @vitest-environment jsdom
// The Individual review screen's two new parts (migration 0421): recount chosen items with someone, and the owner's delete of a round.
// The database is mocked; the rules themselves are tested in supabase/tests/0421_audit_recount_delete_test.sql.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/audit/data/api.js', () => ({
  compileOverview: vi.fn(),
  compiledRows: vi.fn(),
  compiledRowsAll: vi.fn(),
  listPeopleForAudit: vi.fn(),
  recountRound: vi.fn(),
  deleteRound: vi.fn(),
}));
const api = await import('../../js/modules/audit/data/api.js');
const { mount } = await import('../../js/modules/audit/ui/compile.js');
const { setView, getView } = await import('../../js/modules/audit/domain/nav.js');

const manager = { ctx: { permissions: ['audit.manage'] } };
const viewer = { ctx: { permissions: ['audit.view'] } };
const overview = (state = 'compiled') => ({
  round: { id: 'r1', engagement_id: 'e1', round_number: 25, round_suffix: null, unit: 'item', state, version: 4, items: 6 },
  assignments: [{ id: 'a1', auditor_id: 'u1', name: 'Count One', status: 'submitted', items: 6, counted: 6, revisions: 1, forced: false }],
  compilation: {
    id: 'c1',
    revision: 1,
    compiled_at: '2026-11-29T08:00:00Z',
    with_missing: false,
    missing_assignment_ids: [],
    item_count: 6,
    variance_count: 2,
    variance_value: -300,
    auditor_notes: [],
  },
  history: [{ revision: 1, compiled_at: '2026-11-29T08:00:00Z', with_missing: false, variance_count: 2, variance_value: -300 }],
  conflicts: [],
  corrections: [],
});
const row = (id, code) => ({
  round_item_id: id,
  position: 1,
  company: 'Acme',
  code,
  name: `Item ${code}`,
  system_qty: 10,
  retail_price: 100,
  counted_qty: 7,
  variance: -3,
  variance_value: -300,
  missing: false,
  auto_matched: false,
  auditor_id: 'u1',
  note: '',
  corrected_by: null,
});
const people = [
  { user_id: 'u9', full_name: 'Saad Mehmood', username: 'saad', role_template: 'junior', can_count: true },
  { user_id: 'u8', full_name: 'Cannot Count', username: 'nope', role_template: 'junior', can_count: false },
];

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await tick(15);
  }
  throw new Error('timed out waiting');
};
const root = () => document.getElementById('root');
const click = (sel) => root().querySelector(sel).click();
const check = (sel, on = true) => {
  const i = root().querySelector(sel);
  i.checked = on;
  i.dispatchEvent(new Event('change', { bubbles: true }));
};
const choose = (sel, value) => {
  const i = root().querySelector(sel);
  i.value = value;
  i.dispatchEvent(new Event('change', { bubbles: true }));
};
const type = (sel, value) => {
  const i = root().querySelector(sel);
  i.value = value;
  i.dispatchEvent(new Event('input', { bubbles: true }));
};

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  vi.clearAllMocks();
  setView({ round: 'r1' });
  location.hash = '';
  api.compileOverview.mockResolvedValue(overview());
  api.compiledRows.mockResolvedValue({ rows: [row('i1', 'A1'), row('i2', 'B1')], total: 2 });
  api.compiledRowsAll.mockResolvedValue([row('i1', 'A1'), row('i2', 'B1')]);
  api.listPeopleForAudit.mockResolvedValue(people);
  api.recountRound.mockResolvedValue({ round_id: 'r1a', round_number: 25, round_suffix: 'A', items: 2 });
  api.deleteRound.mockResolvedValue({ deleted: ['25'], rounds_deleted: 1, renumbered: [{ from: 26, to: 25 }] });
});

describe('recount with someone', () => {
  it('offers a checkbox per item and a person list of people who can count', async () => {
    await mount(root(), { ...manager, screen: 'individual' });
    expect(root().querySelectorAll('input[data-pick]')).toHaveLength(2);
    expect(root().textContent).toContain('Recount with someone');
    expect(root().textContent).toContain('0 items chosen');
    const names = [...root().querySelectorAll('select[data-f="assignee"] option')].map((o) => o.textContent.trim());
    expect(names).toEqual(['Choose a person', 'Saad Mehmood']);
    expect(root().querySelector('button[data-recount-btn]').disabled).toBe(true);
  });

  it('sends the chosen items to the chosen person, then goes back to Rounds & progress', async () => {
    await mount(root(), { ...manager, screen: 'individual' });
    check('input[data-pick="i2"]');
    expect(root().textContent).toContain('1 item chosen');
    expect(root().querySelector('button[data-recount-btn]').disabled).toBe(true); // no person yet
    choose('select[data-f="assignee"]', 'u9');
    expect(root().querySelector('button[data-recount-btn]').disabled).toBe(false);
    click('button[data-recount-btn]');
    await until(() => api.recountRound.mock.calls.length === 1);
    expect(api.recountRound).toHaveBeenCalledWith({ key: expect.any(String), baseRoundId: 'r1', itemIds: ['i2'], assigneeId: 'u9' });
    await until(() => location.hash === '#/audit/individual-rounds');
  });

  it('chooses every difference in one tap, and clears the choice', async () => {
    await mount(root(), { ...manager, screen: 'individual' });
    click('button[data-act="pick-all"]');
    await until(() => root().textContent.includes('2 items chosen'));
    expect(api.compiledRowsAll).toHaveBeenCalledWith('c1', 'diff');
    expect([...root().querySelectorAll('input[data-pick]')].every((i) => i.checked)).toBe(true);
    click('button[data-act="pick-clear"]');
    await until(() => root().textContent.includes('0 items chosen'));
    expect([...root().querySelectorAll('input[data-pick]')].some((i) => i.checked)).toBe(false);
  });

  it('says why when the person is busy, and stays on the screen with the choice kept', async () => {
    api.recountRound.mockRejectedValue({ hint: 'assignee_busy' });
    await mount(root(), { ...manager, screen: 'individual' });
    check('input[data-pick="i1"]');
    choose('select[data-f="assignee"]', 'u9');
    click('button[data-recount-btn]');
    await until(() => root().textContent.includes('already has an Individual Audit open'));
    expect(location.hash).toBe('');
    expect(root().querySelector('input[data-pick="i1"]').checked).toBe(true);
  });

  it('is not offered to someone who may only view, nor on a round still counting, nor on a team review', async () => {
    await mount(root(), { ...viewer, screen: 'individual' });
    expect(root().textContent).not.toContain('Recount with someone');
    expect(root().querySelector('input[data-pick]')).toBeNull();
    api.compileOverview.mockResolvedValue(overview('counting'));
    await mount(root(), { ...manager, screen: 'individual' });
    expect(root().textContent).not.toContain('Recount with someone');
    api.compileOverview.mockResolvedValue(overview());
    await mount(root(), { ...manager, screen: 'review' });
    expect(root().textContent).not.toContain('Recount with someone');
    expect(api.listPeopleForAudit).not.toHaveBeenCalledWith(expect.anything());
  });
});

describe('delete a round', () => {
  it('stays closed until asked, then needs a reason and a tick before it can be sent', async () => {
    await mount(root(), { ...manager, screen: 'individual' });
    expect(root().querySelector('[data-del-btn]')).toBeNull();
    click('button[data-act="del-open"]');
    const btn = () => root().querySelector('[data-del-btn]');
    expect(btn().disabled).toBe(true);
    type('input[data-del="reason"]', 'wrong person');
    expect(btn().disabled).toBe(true);
    check('input[data-del="sure"]');
    expect(btn().disabled).toBe(false);
    type('input[data-del="reason"]', 'x');
    expect(btn().disabled).toBe(true);
  });

  it('deletes with renumbering on by default, then goes back to Rounds & progress', async () => {
    await mount(root(), { ...manager, screen: 'individual' });
    click('button[data-act="del-open"]');
    type('input[data-del="reason"]', 'wrong person');
    check('input[data-del="sure"]');
    click('[data-del-btn]');
    await until(() => api.deleteRound.mock.calls.length === 1);
    expect(api.deleteRound).toHaveBeenCalledWith({ roundId: 'r1', reason: 'wrong person', withFollowups: false, renumber: true });
    await until(() => location.hash === '#/audit/individual-rounds');
    expect(getView().round).toBeNull();
  });

  it('shows the database refusal, and the owner can then tick follow-ups and try again', async () => {
    api.deleteRound.mockRejectedValueOnce({ hint: 'round_has_followups' });
    await mount(root(), { ...manager, screen: 'individual' });
    click('button[data-act="del-open"]');
    type('input[data-del="reason"]', 'wrong person');
    check('input[data-del="sure"]');
    click('[data-del-btn]');
    await until(() => root().textContent.includes('has follow-up rounds'));
    expect(location.hash).toBe('');
    check('input[data-del="followups"]');
    check('input[data-del="renumber"]', false);
    click('[data-del-btn]');
    await until(() => api.deleteRound.mock.calls.length === 2);
    expect(api.deleteRound).toHaveBeenLastCalledWith({ roundId: 'r1', reason: 'wrong person', withFollowups: true, renumber: false });
  });

  it('cancel closes it without deleting; people without manage rights never see it', async () => {
    await mount(root(), { ...manager, screen: 'individual' });
    click('button[data-act="del-open"]');
    click('button[data-act="del-cancel"]');
    expect(root().querySelector('[data-del-btn]')).toBeNull();
    expect(api.deleteRound).not.toHaveBeenCalled();
    await mount(root(), { ...viewer, screen: 'individual' });
    expect(root().textContent).not.toContain('Delete this round');
  });
});
