// @vitest-environment jsdom
// Rounds & progress: tick compiled rounds and recount their differences together in one new numbered round (migration 0422).
// The database is mocked; the rules are tested in supabase/tests/0422_audit_recount_many_test.sql.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/audit/data/api.js', () => ({
  individualOverview: vi.fn(),
  listPeopleForAudit: vi.fn(),
  recountMany: vi.fn(),
  compileOverview: vi.fn(async () => ({ assignments: [] })),
  myAssignments: vi.fn(async () => []),
}));
const api = await import('../../js/modules/audit/data/api.js');
const { mount } = await import('../../js/modules/audit/ui/individuals.js');

const manager = { ctx: { permissions: ['audit.manage'] }, screen: 'rounds' };
const viewer = { ctx: { permissions: ['audit.view'] }, screen: 'rounds' };
const row = (o = {}) => ({
  month: '2026-11',
  person_id: 'u1',
  person_name: 'Count One',
  engagement_id: 'e1',
  round_id: 'r1',
  round_label: '1',
  state: 'compiled',
  started_at: '2026-11-20T10:00:00Z',
  compiled_at: '2026-11-20T11:00:00Z',
  item_count: 10,
  variance_count: 3,
  variance_value: -100,
  template_name: null,
  companies: ['Acme'],
  ...o,
});
const rows = () => [
  row({ round_id: 'r1', round_label: '1', started_at: '2026-11-20T10:00:00Z' }),
  row({
    round_id: 'r2',
    round_label: '2',
    started_at: '2026-11-21T10:00:00Z',
    person_id: 'u2',
    person_name: 'Count Two',
    variance_count: 2,
  }),
  row({ round_id: 'r3', round_label: '3', started_at: '2026-11-22T10:00:00Z', variance_count: 0 }), // compiled, nothing differs
  row({ round_id: 'r4', round_label: '4', started_at: '2026-11-23T10:00:00Z', state: 'final' }),
  row({
    round_id: 'r5',
    round_label: '5',
    started_at: '2026-11-24T10:00:00Z',
    state: 'counting',
    variance_count: null,
    item_count: null,
    variance_value: null,
  }),
];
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
const pick = async (id, on = true) => {
  const i = root().querySelector(`input[data-pick="${id}"]`);
  i.checked = on;
  i.dispatchEvent(new Event('change', { bubbles: true }));
  await tick(5);
};
const choose = (value) => {
  const i = root().querySelector('select[data-assignee]');
  i.value = value;
  i.dispatchEvent(new Event('change', { bubbles: true }));
};

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  vi.clearAllMocks();
  sessionStorage.clear();
  location.hash = '';
  api.individualOverview.mockResolvedValue(rows());
  api.listPeopleForAudit.mockResolvedValue(people);
  api.recountMany.mockResolvedValue({ round_id: 'r6', round_number: 6, items: 4, merged: 1 });
});

describe('recount the differences of several rounds', () => {
  it('offers a checkbox only on compiled rounds that have differences', async () => {
    await mount(root(), manager);
    const ticks = [...root().querySelectorAll('input[data-pick]')].map((i) => i.dataset.pick).sort();
    expect(ticks).toEqual(['r1', 'r2']); // not r3 (no difference), r4 (final), r5 (still counting)
    expect(root().querySelector('[data-recount-panel]')).toBeNull();
  });

  it('shows the panel once a round is ticked, with the people who can count', async () => {
    await mount(root(), manager);
    await pick('r1');
    await pick('r2');
    const panel = root().querySelector('[data-recount-panel]');
    expect(panel.textContent).toContain('Recount the differences of 2 rounds');
    expect(panel.textContent).toContain('up to 5');
    const names = [...panel.querySelectorAll('select option')].map((o) => o.textContent.trim());
    expect(names).toEqual(['Choose a person', 'Saad Mehmood']);
    expect(panel.querySelector('button[data-recount-go]').disabled).toBe(true);
    await pick('r2', false);
    expect(root().querySelector('[data-recount-panel]').textContent).toContain('1 round');
    await pick('r1', false);
    expect(root().querySelector('[data-recount-panel]')).toBeNull();
  });

  it('sends the chosen rounds and person, says what was made, and reloads the month', async () => {
    await mount(root(), manager);
    await pick('r1');
    await pick('r2');
    choose('u9');
    expect(root().querySelector('button[data-recount-go]').disabled).toBe(false);
    root().querySelector('button[data-recount-go]').click();
    await until(() => api.recountMany.mock.calls.length === 1);
    const call = api.recountMany.mock.calls[0][0];
    expect(call).toEqual({ key: expect.any(String), roundIds: expect.arrayContaining(['r1', 'r2']), assigneeId: 'u9' });
    expect(call.roundIds).toHaveLength(2);
    await until(() => api.individualOverview.mock.calls.length === 2);
    await until(() => root().querySelector('[data-recount-panel]') === null);
    expect(document.body.textContent).toContain('Round 6 made with 4 items, 1 repeated product counted once.');
  });

  it('says why when the person is busy and keeps the choice', async () => {
    api.recountMany.mockRejectedValue({ hint: 'assignee_busy' });
    await mount(root(), manager);
    await pick('r1');
    choose('u9');
    root().querySelector('button[data-recount-go]').click();
    await until(() => root().textContent.includes('already has an Individual Audit open'));
    expect(root().querySelector('input[data-pick="r1"]').checked).toBe(true);
    expect(api.individualOverview).toHaveBeenCalledTimes(1);
  });

  it('keeps the same key for a retry after a lost connection, and a new one after a refusal', async () => {
    api.recountMany.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce({ hint: 'assignee_busy' });
    await mount(root(), manager);
    await pick('r1');
    choose('u9');
    root().querySelector('button[data-recount-go]').click();
    await until(() => api.recountMany.mock.calls.length === 1);
    await until(() => root().textContent.includes('No connection'));
    root().querySelector('button[data-recount-go]').click();
    await until(() => api.recountMany.mock.calls.length === 2);
    expect(api.recountMany.mock.calls[1][0].key).toBe(api.recountMany.mock.calls[0][0].key);
    await until(() => root().textContent.includes('already has an Individual Audit open'));
    root().querySelector('button[data-recount-go]').click();
    await until(() => api.recountMany.mock.calls.length === 3);
    expect(api.recountMany.mock.calls[2][0].key).not.toBe(api.recountMany.mock.calls[1][0].key);
  });

  it('clears the choice', async () => {
    await mount(root(), manager);
    await pick('r1');
    root().querySelector('button[data-recount-clear]').click();
    expect(root().querySelector('[data-recount-panel]')).toBeNull();
    expect(root().querySelector('input[data-pick="r1"]').checked).toBe(false);
  });

  it('is not offered to someone who may only view', async () => {
    await mount(root(), viewer);
    expect(root().querySelector('input[data-pick]')).toBeNull();
    expect(api.listPeopleForAudit).not.toHaveBeenCalled();
  });

  it('is not on the Monthly Overview screen', async () => {
    await mount(root(), { ...manager, screen: 'overview' });
    expect(root().querySelector('input[data-pick]')).toBeNull();
  });
});
