// @vitest-environment jsdom
// Task Master pages with the data layer mocked: what each role sees and what each button sends.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { card, detail, flush, T } from './tasks-fixtures.js';

vi.mock('../../js/modules/tasks/data/api.js', () => {
  const fns = [
    'listMine',
    'snapshotMine',
    'listAll',
    'verificationQueue',
    'getTask',
    'pendingRequests',
    'teamOverview',
    'scheduleList',
    'accept',
    'start',
    'submit',
    'addComment',
    'requestChange',
    'beginVerification',
    'verify',
    'createTask',
    'assignTask',
    'setDeadline',
    'cancelTask',
    'decideChange',
    'createSchedule',
    'setScheduleActive',
    'generateNow',
  ];
  return Object.fromEntries(fns.map((f) => [f, vi.fn()]));
});
const api = await import('../../js/modules/tasks/data/api.js');
const pages = {
  mine: await import('../../js/modules/tasks/ui/mine.js'),
  verify: await import('../../js/modules/tasks/ui/verify.js'),
  manage: await import('../../js/modules/tasks/ui/manage.js'),
  requests: await import('../../js/modules/tasks/ui/requests.js'),
  schedules: await import('../../js/modules/tasks/ui/schedules.js'),
  team: await import('../../js/modules/tasks/ui/team.js'),
};

let el;
const open = async (name) => {
  await pages[name].mount(el);
  await flush(vi);
};
const click = async (sel, root = el) => {
  root.querySelector(sel).click();
  await flush(vi);
};
const fill = (sel, value) => {
  const n = el.querySelector(sel);
  n.value = value;
};
const submit = async (sel) => {
  el.querySelector(sel).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await flush(vi);
};
const staff = [
  {
    staff_id: T(900),
    name: 'Ayesha Khan',
    assigned_open: 2,
    overdue: 1,
    verification_pending: 0,
    returned: 0,
    completed: 3,
    rate_due: 4,
    rate_on_time: 3,
  },
  {
    staff_id: T(901),
    name: 'Bilal Raza',
    assigned_open: 0,
    overdue: 0,
    verification_pending: 1,
    returned: 0,
    completed: 0,
    rate_due: 0,
    rate_on_time: 0,
  },
];

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div id="root"></div>';
  el = document.getElementById('root');
  for (const f of Object.values(api)) f.mockReset();
  api.teamOverview.mockResolvedValue({ days: 30, from: '2026-10-25', to: '2026-11-23', staff });
  for (const f of [
    'accept',
    'start',
    'submit',
    'addComment',
    'requestChange',
    'beginVerification',
    'verify',
    'createTask',
    'assignTask',
    'setDeadline',
    'cancelTask',
    'decideChange',
    'createSchedule',
    'setScheduleActive',
  ])
    api[f].mockResolvedValue(null);
});
afterEach(() => {
  el.remove();
  vi.useRealTimers();
});

describe('My Tasks', () => {
  const list = [
    card(1, { status: 'in_progress', overdue: true, rank: 1, due_on: '2020-01-01' }),
    card(2, { priority: 'urgent', rank: 2 }),
    card(3, { status: 'returned', rank: 5 }),
    card(4, { status: 'submitted', rank: 6 }),
  ];
  beforeEach(() => {
    api.listMine.mockResolvedValue(list);
    api.snapshotMine.mockResolvedValue({
      assigned: 4,
      pending: 2,
      overdue: 1,
      completed: 5,
      awaiting_verification: 1,
      returned: 1,
      upcoming: 0,
      completed_days: 30,
    });
    api.getTask.mockResolvedValue(null);
  });

  it('shows the groups in the agreed order with counts', async () => {
    await open('mine');
    const heads = [...el.querySelectorAll('.tk-group .tk-head')].map(
      (h) => `${h.querySelector('span').textContent.replace(/^! /, '')} ${h.querySelector('.tk-fig').textContent}`,
    );
    expect(heads).toEqual(['Overdue 1', 'Urgent 1', 'Returned for correction 1', 'Awaiting verification 1']);
    expect(el.textContent).toContain('Overdue by');
    expect(el.querySelector('.tk-rail').textContent).toContain('Done in 30 days');
  });

  it('marks overdue and returned groups with a bang, never by colour alone', async () => {
    await open('mine');
    const bad = [...el.querySelectorAll('.tk-group .tk-head.is-bad')].map((h) => h.textContent);
    expect(bad.length).toBe(2);
    expect(bad.every((t) => t.trim().startsWith('! '))).toBe(true);
  });

  it('has To do and Done tabs that carry their counts and say which is chosen', async () => {
    await open('mine');
    const tabs = [...el.querySelectorAll('.tabs-seg [data-act="scope"]')];
    expect(tabs.map((b) => b.textContent.replace(/\s+/g, ' ').trim())).toEqual(['To do 4', 'Done 5']);
    expect(tabs.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
  });

  it('marks only the first task to do, in the database order', async () => {
    await open('mine');
    const lead = [...el.querySelectorAll('.tk-lead-mark')];
    expect(lead.length).toBe(1);
    expect(lead[0].closest('[data-task]').dataset.task).toBe(T(1));
  });

  it('never marks a task that is already handed in as the one to do first', async () => {
    api.listMine.mockResolvedValue([card(4, { status: 'submitted', rank: 6 })]);
    await open('mine');
    expect(el.querySelector('.tk-lead-mark')).toBeNull();
  });

  it('shows why a task was sent back, in its row', async () => {
    api.getTask.mockImplementation(async (id) =>
      id === T(3)
        ? detail(3, {
            task: { status: 'returned' },
            submissions: [
              {
                n: 1,
                at: '2026-11-24T05:00:00Z',
                note: 'two shelves',
                tick: false,
                decision: 'rejected',
                decision_comment: 'Count the lower shelves too.',
              },
            ],
          })
        : null,
    );
    await open('mine');
    const row = el.querySelector('[data-task="' + T(3) + '"]');
    expect(row.querySelector('.tk-return-line').textContent).toContain('Count the lower shelves too.');
  });

  it('still shows the list, with no error, when the reason cannot be read', async () => {
    api.getTask.mockRejectedValue(new Error('offline'));
    await open('mine');
    expect(el.querySelectorAll('.tk-item').length).toBe(4);
    expect(el.querySelector('.tk-return-line')).toBeNull();
    expect(el.querySelector('.note-error')).toBeNull();
  });

  it('accepts a task with one tap and reloads', async () => {
    await open('mine');
    api.listMine.mockClear();
    await click('[data-task="' + T(2) + '"] [data-act="accept"]');
    expect(api.accept).toHaveBeenCalledWith(T(2));
    expect(el.querySelector('.tk-message').textContent).toContain('Task accepted');
    expect(api.listMine).toHaveBeenCalled();
  });

  it('shows the real database refusal in plain words and keeps the list', async () => {
    api.accept.mockRejectedValue({ code: '55000', message: 'this task is no longer waiting for you' });
    await open('mine');
    await click('[data-act="accept"]');
    expect(el.querySelector('.tk-message .note-error').textContent).toContain('This task is no longer waiting for you.');
    expect(el.querySelectorAll('.tk-item').length).toBe(4);
  });

  it('hands in with a note when the task asks for one, and refuses an empty note before sending', async () => {
    api.getTask.mockResolvedValue(detail(1, { task: { status: 'in_progress', evidence_rule: 'note', rank: 1 } }));
    await open('mine');
    await click('[data-task="' + T(1) + '"] [data-act="toggle"]');
    const form = el.querySelector('form[data-act="submit"]');
    expect(form).not.toBeNull();
    expect(form.querySelector('textarea[name="note"]').required).toBe(true);
    await submit('form[data-act="submit"]');
    expect(api.submit).not.toHaveBeenCalled();
    expect(el.querySelector('.tk-message .note-error').textContent).toContain('note');
    fill('textarea[name="note"]', 'Counted all shelves');
    await submit('form[data-act="submit"]');
    expect(api.submit).toHaveBeenCalledWith(T(1), 'Counted all shelves', false);
    expect(el.querySelector('.tk-message').textContent).toContain('Handed in');
  });

  it('needs the tick for a tick task', async () => {
    api.getTask.mockResolvedValue(detail(1, { task: { status: 'in_progress', evidence_rule: 'tick', rank: 1 } }));
    await open('mine');
    await click('[data-act="toggle"]');
    expect(el.querySelector('input[name="tick"]').required).toBe(true);
    el.querySelector('input[name="tick"]').checked = true;
    await submit('form[data-act="submit"]');
    expect(api.submit).toHaveBeenCalledWith(T(1), undefined, true);
  });

  it('asks for a deadline change with a reason and sends it to the owner', async () => {
    api.getTask.mockResolvedValue(detail(1, { task: { status: 'in_progress', rank: 1 } }));
    await open('mine');
    await click('[data-act="toggle"]');
    el.querySelector('details[data-keep^="ask-"]').open = true;
    fill('select[name="kind"]', 'deadline');
    fill('input[name="due"]', '2099-02-01');
    fill('textarea[name="reason"]', 'Stock arrives late');
    await submit('form[data-act="request"]');
    expect(api.requestChange).toHaveBeenCalledWith(T(1), 'deadline', 'Stock arrives late', '2099-02-01');
  });

  it('offers no owner or verifier controls to a staff member', async () => {
    api.getTask.mockResolvedValue(detail(2, { task: { status: 'assigned', rank: 2 } }));
    await open('mine');
    await click('[data-task="' + T(2) + '"] [data-act="toggle"]');
    expect(
      el.querySelector('form[data-act="decide"], form[data-act="assign"], form[data-act="cancel"], form[data-act="deadline"]'),
    ).toBeNull();
    expect(el.textContent).not.toContain('Owner controls');
  });

  it('posts a comment', async () => {
    api.getTask.mockResolvedValue(detail(2, { task: { rank: 2 } }));
    await open('mine');
    await click('[data-task="' + T(2) + '"] [data-act="toggle"]');
    fill('textarea[name="body"]', 'Shelf B is empty');
    await submit('form[data-act="comment"]');
    expect(api.addComment).toHaveBeenCalledWith(T(2), 'Shelf B is empty');
  });

  it('says so when the person has no tasks, and hides itself when tasks are not set up for the login', async () => {
    api.listMine.mockResolvedValue([]);
    api.snapshotMine.mockResolvedValue({
      assigned: 0,
      pending: 0,
      overdue: 0,
      completed: 0,
      awaiting_verification: 0,
      returned: 0,
      upcoming: 0,
      completed_days: 30,
    });
    await open('mine');
    expect(el.textContent).toContain('You have no tasks right now');
    api.listMine.mockResolvedValue(null);
    api.snapshotMine.mockResolvedValue(null);
    await open('mine');
    expect(el.textContent).toContain('not set up for your login');
  });

  it('keeps what a person is typing when the list refreshes by itself', async () => {
    api.getTask.mockResolvedValue(detail(2, { task: { rank: 2 } }));
    await open('mine');
    await click('[data-task="' + T(2) + '"] [data-act="toggle"]');
    fill('textarea[name="body"]', 'half written');
    await vi.advanceTimersByTimeAsync(61_000);
    await flush(vi);
    expect(el.querySelector('textarea[name="body"]').value).toBe('half written');
  });

  it('keeps the old list and warns when a refresh fails', async () => {
    await open('mine');
    api.listMine.mockRejectedValue(new Error('offline'));
    await click('[data-tk-refresh]');
    expect(el.querySelectorAll('.tk-item').length).toBe(4);
    expect(el.textContent).toContain('may be out of date');
  });
});

describe('To Verify', () => {
  it('says who handed in, when, and what they wrote, and offers Check this work', async () => {
    api.verificationQueue.mockResolvedValue([
      card(7, { status: 'submitted', submitted_note: 'All done', submitted_at: '2026-12-15T06:15:00Z' }),
      card(8, { status: 'in_verification', submitted_tick: true, submitted_at: '2026-12-15T04:00:00Z', assignee_name: 'Hina Siddiqui' }),
    ]);
    await open('verify');
    const rows = [...el.querySelectorAll('.tk-item')];
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Ayesha Khan');
    expect(rows[0].textContent).toContain('Handed in');
    expect(rows[0].textContent).toContain('“All done”');
    expect(rows[1].textContent).toContain('Hina Siddiqui');
    expect(rows[1].textContent).toContain('Ticked as done');
    for (const r of rows) expect(r.querySelector('.btn-primary').textContent.trim()).toBe('Check this work');
    expect(el.querySelector('.tk-head .tk-fig').textContent).toBe('2');
  });

  it('opens the decision before the brief', async () => {
    api.verificationQueue.mockResolvedValue([card(7, { status: 'submitted' })]);
    api.getTask.mockResolvedValue(detail(7, { task: { status: 'submitted' }, can: { is_assignee: false, verify: true } }));
    await open('verify');
    await click('[data-act="toggle"]');
    const form = el.querySelector('form[data-act="decide"]');
    const brief = [...el.querySelectorAll('h3')].find((h) => h.textContent === 'The task');
    expect(form.compareDocumentPosition(brief) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says plainly when nothing is waiting', async () => {
    api.verificationQueue.mockResolvedValue([]);
    await open('verify');
    expect(el.textContent).toContain('Nothing is waiting for you to check.');
  });

  it('lists other people’s hand-ins with their note and lets a verifier approve', async () => {
    api.verificationQueue.mockResolvedValue([card(7, { status: 'submitted', submitted_note: 'All done', submitted_tick: false })]);
    api.getTask.mockResolvedValue(detail(7, { task: { status: 'submitted' }, can: { is_assignee: false, verify: true } }));
    await open('verify');
    expect(el.textContent).toContain('“All done”');
    await click('[data-act="toggle"]');
    await submit('form[data-act="decide"]');
    expect(api.verify).not.toHaveBeenCalled(); // no submitter button was pressed
    const approve = el.querySelector('[data-decision="approve"]');
    el.querySelector('form[data-act="decide"]').dispatchEvent(
      Object.assign(new Event('submit', { bubbles: true, cancelable: true }), { submitter: approve }),
    );
    await flush(vi);
    expect(api.verify).toHaveBeenCalledWith(T(7), true, '');
  });

  it('will not send a task back without a reason (the database refuses too)', async () => {
    api.verificationQueue.mockResolvedValue([card(7, { status: 'in_verification' })]);
    api.getTask.mockResolvedValue(detail(7, { task: { status: 'in_verification' }, can: { is_assignee: false, verify: true } }));
    await open('verify');
    await click('[data-act="toggle"]');
    const reject = el.querySelector('[data-decision="reject"]');
    el.querySelector('form[data-act="decide"]').dispatchEvent(
      Object.assign(new Event('submit', { bubbles: true, cancelable: true }), { submitter: reject }),
    );
    await flush(vi);
    expect(api.verify).not.toHaveBeenCalled();
    expect(el.querySelector('.tk-message .note-error').textContent).toContain('corrected');
    fill('textarea[name="comment"]', 'Count the top shelf again');
    el.querySelector('form[data-act="decide"]').dispatchEvent(
      Object.assign(new Event('submit', { bubbles: true, cancelable: true }), { submitter: el.querySelector('[data-decision="reject"]') }),
    );
    await flush(vi);
    expect(api.verify).toHaveBeenCalledWith(T(7), false, 'Count the top shelf again');
  });

  it('tells a person who is not a verifier, and does not offer decisions without can.verify', async () => {
    api.verificationQueue.mockResolvedValue(null);
    await open('verify');
    expect(el.textContent).toContain('not been named to verify');
    api.verificationQueue.mockResolvedValue([card(7, { status: 'submitted' })]);
    api.getTask.mockResolvedValue(detail(7, { task: { status: 'submitted' }, can: { is_assignee: false, verify: false } }));
    await open('verify');
    await click('[data-act="toggle"]');
    expect(el.querySelector('form[data-act="decide"]')).toBeNull();
  });
});

describe('All Tasks (Owner)', () => {
  beforeEach(() => {
    api.listAll.mockResolvedValue([
      card(1, { status: 'created', assignee_id: '', assignee_name: '' }),
      card(2, { status: 'in_progress', overdue: true }),
    ]);
    api.getTask.mockResolvedValue(null);
  });

  const waiting = { id: T(501), task_id: T(1), task_title: 'Task 1', kind: 'deadline', reason: 'Busy', requested_by_name: 'Ayesha Khan' };
  const needs = () =>
    Object.fromEntries(
      [...el.querySelectorAll('.tk-rail .tk-sum > li')].map((li) => [
        li.querySelector('span').textContent,
        li.querySelector('.tk-fig').textContent,
      ]),
    );

  it('shows what needs the owner, from numbers the database already worked out', async () => {
    api.pendingRequests.mockResolvedValue([waiting]);
    await open('manage');
    expect(needs()).toEqual({ Overdue: '1', 'Waiting to be checked': '1', 'Sent back': '0', 'Change requests': '1' });
  });

  it('leads from Needs you to the screens that act on it', async () => {
    api.pendingRequests.mockResolvedValue([waiting]);
    await open('manage');
    const rail = el.querySelector('.tk-rail');
    expect(rail.querySelector('a[href="#/tasks/verify"]').textContent).toContain('Waiting to be checked');
    expect(rail.querySelector('a[href="#/tasks/requests"]').textContent).toContain('Change requests');
    api.listAll.mockClear();
    await click('.tk-rail button[data-status="returned"]');
    expect(api.listAll).toHaveBeenLastCalledWith('returned', null, 200);
  });

  it('shows the chosen status in the filter after the Sent back shortcut, so the screen never says All while listing fewer', async () => {
    await open('manage');
    await click('.tk-rail button[data-status="returned"]');
    expect(el.querySelector('select[name="status"]').value).toBe('returned');
    expect(el.querySelector('select[name="person"]').value).toBe('');
  });

  it('leaves out only the request count when it cannot be read', async () => {
    api.pendingRequests.mockRejectedValue(new Error('offline'));
    await open('manage');
    expect(Object.keys(needs())).toEqual(['Overdue', 'Waiting to be checked', 'Sent back']);
    expect(el.querySelector('.note-error')).toBeNull();
    expect(el.querySelectorAll('.tk-item').length).toBe(2);
  });

  it('no longer repeats the Owner guide link at the top of the page', async () => {
    await open('manage');
    expect(el.querySelector('a[href="#/tasks/guide"]')).toBeNull();
  });

  it('offers New task as a real button that opens the form', async () => {
    await open('manage');
    const summary = el.querySelector('details.tk-new > summary');
    expect(summary.className).toContain('btn-primary');
    expect(summary.textContent.trim()).toBe('New task');
  });

  it('counts the tasks and keeps the database order', async () => {
    await open('manage');
    expect(el.querySelector('.tk-count-line').textContent).toBe('2 tasks');
    expect(el.querySelector('.tk-count-line').hasAttribute('role')).toBe(false); // it is redrawn every minute; it must not be announced each time
    expect([...el.querySelectorAll('.tk-item')].map((r) => r.dataset.task)).toEqual([T(1), T(2)]);
    expect(el.textContent).toContain('Not assigned');
    fill('select[name="status"]', 'in_progress');
    await submit('form[data-act="filter"]');
    expect(el.querySelector('.tk-count-line').textContent).toBe('2 tasks match this filter');
  });

  it('keeps a half-typed new task when the list refreshes by itself', async () => {
    await open('manage');
    el.querySelector('details.tk-new').open = true;
    fill('input[name="title"]', 'Wipe the shelves');
    await vi.advanceTimersByTimeAsync(61_000);
    await flush(vi);
    expect(el.querySelector('input[name="title"]').value).toBe('Wipe the shelves');
  });

  it('creates a task with the evidence rule, priority, person and deadline', async () => {
    await open('manage');
    el.querySelector('details.tk-new').open = true;
    fill('input[name="title"]', 'Check fridge temperature');
    fill('select[name="evidence"]', 'tick');
    fill('select[name="priority"]', 'urgent');
    fill('select[name="assignee"]', T(900));
    fill('input[name="due"]', '2099-03-01');
    await submit('form[data-act="create"]');
    expect(api.createTask).toHaveBeenCalledWith({
      title: 'Check fridge temperature',
      instructions: '',
      evidence: 'tick',
      priority: 'urgent',
      assignee: T(900),
      due: '2099-03-01',
    });
    expect(el.querySelector('.tk-message').textContent).toContain('Task created');
    expect(el.querySelector('input[name="title"]').value).toBe(''); // the form starts empty again
  });

  it('refuses a past deadline before sending', async () => {
    await open('manage');
    fill('input[name="title"]', 'Check fridge temperature');
    fill('input[name="due"]', '2020-01-01');
    await submit('form[data-act="create"]');
    expect(api.createTask).not.toHaveBeenCalled();
    expect(el.querySelector('.tk-message .note-error').textContent).toContain('past');
  });

  it('filters by status and person through the database', async () => {
    await open('manage');
    fill('select[name="status"]', 'in_progress');
    fill('select[name="person"]', T(901));
    await submit('form[data-act="filter"]');
    expect(api.listAll).toHaveBeenLastCalledWith('in_progress', T(901), 200);
  });

  it('assigns, re-dates and cancels (with a reason) from the owner controls', async () => {
    api.getTask.mockResolvedValue(detail(2, { task: { status: 'in_progress', overdue: true }, can: { manage: true, is_assignee: false } }));
    await open('manage');
    await click('[data-task="' + T(2) + '"] [data-act="toggle"]');
    fill('form[data-act="assign"] select', T(901));
    await submit('form[data-act="assign"]');
    expect(api.assignTask).toHaveBeenCalledWith(T(2), T(901));
    fill('form[data-act="deadline"] input[name="due"]', '2099-04-01');
    await submit('form[data-act="deadline"]');
    expect(api.setDeadline).toHaveBeenCalledWith(T(2), '2099-04-01', '');
    fill('form[data-act="cancel"] input[name="reason"]', '  ');
    await submit('form[data-act="cancel"]');
    expect(api.cancelTask).not.toHaveBeenCalled();
    fill('form[data-act="cancel"] input[name="reason"]', 'No longer needed');
    await submit('form[data-act="cancel"]');
    expect(api.cancelTask).toHaveBeenCalledWith(T(2), 'No longer needed');
  });

  it('shows the refusal when someone who is not the owner opens it', async () => {
    api.listAll.mockResolvedValue(null);
    await open('manage');
    expect(el.textContent).toContain('Only the owner');
  });
});

describe('Requests (Owner)', () => {
  const req = (n, o = {}) => ({
    id: T(500 + n),
    task_id: T(n),
    task_title: `Task ${n}`,
    kind: 'deadline',
    reason: 'Busy',
    proposed_due_on: '2099-02-01',
    current_due_on: '2099-01-01',
    requested_by_name: 'Ayesha Khan',
    ...o,
  });

  it('approves a deadline request', async () => {
    api.pendingRequests.mockResolvedValue([req(1)]);
    await open('requests');
    const text = el.textContent.replace(/\s+/g, ' ');
    expect(text).toContain('Ayesha Khan');
    expect(el.querySelector('.tk-ask .status-word').textContent).toBe('New deadline');
    const diff = [...el.querySelectorAll('.tk-diff > div')].map(
      (d) => `${d.querySelector('dt').textContent}: ${d.querySelector('dd').textContent}`,
    );
    expect(diff).toEqual(['Now: 01 Jan 2099', 'Asked for: 01 Feb 2099']);
    expect(el.querySelector('.tk-quote').textContent).toContain('Busy');
    expect(el.querySelector('.tk-head .tk-fig').textContent).toBe('1');
    await submit('form[data-act="approve"]');
    expect(api.decideChange).toHaveBeenCalledWith(T(501), true, '', null);
  });

  it('approves a reassignment to a chosen person, or to no one', async () => {
    api.pendingRequests.mockResolvedValue([req(2, { kind: 'reassign', proposed_due_on: null })]);
    await open('requests');
    expect(el.querySelector('.tk-ask .status-word').textContent).toBe('Hand to someone else');
    expect([...el.querySelectorAll('.tk-diff dd')].map((d) => d.textContent)).toEqual(['Ayesha Khan', 'Someone else']);
    fill('select[name="assignee"]', T(901));
    await submit('form[data-act="approve"]');
    expect(api.decideChange).toHaveBeenLastCalledWith(T(502), true, '', T(901));
  });

  it('needs a reason to refuse', async () => {
    api.pendingRequests.mockResolvedValue([req(1)]);
    await open('requests');
    await click('[data-from-form]');
    expect(api.decideChange).not.toHaveBeenCalled();
    expect(el.querySelector('.tk-message .note-error').textContent).toContain('Say why');
    fill('input[name="note"]', 'Needed this week');
    await click('[data-from-form]');
    expect(api.decideChange).toHaveBeenCalledWith(T(501), false, 'Needed this week', null);
  });

  it('keeps a half-typed refusal note when the page refreshes by itself', async () => {
    api.pendingRequests.mockResolvedValue([req(1)]);
    await open('requests');
    fill('input[name="note"]', 'Needed this week');
    await vi.advanceTimersByTimeAsync(61_000);
    await flush(vi);
    expect(el.querySelector('input[name="note"]').value).toBe('Needed this week');
  });

  it('says so when nothing is waiting', async () => {
    api.pendingRequests.mockResolvedValue([]);
    await open('requests');
    expect(el.textContent).toContain('No requests are waiting');
  });
});

describe('Schedules (Owner)', () => {
  const sched = {
    id: T(700),
    title: 'Expiry check',
    instructions: '',
    evidence_rule: 'tick',
    priority: 'normal',
    assignee: T(900),
    assignee_name: 'Ayesha Khan',
    kind: 'nth_week',
    weekdays: null,
    month_day: null,
    week_of_month: 3,
    active: true,
  };

  it('shows each repeating duty as one line: what, who, how often, and whether it is on', async () => {
    api.scheduleList.mockResolvedValue([
      sched,
      { ...sched, id: T(701), title: 'Cash drawer note', kind: 'daily', week_of_month: null, active: false },
    ]);
    await open('schedules');
    const rows = [...el.querySelectorAll('.tk-sched')];
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('.tk-repeat').textContent).toBe('3rd week of every month (days 15 to 21)');
    expect(rows[0].querySelector('.tk-side .status-word').textContent).toBe('On');
    expect(rows[0].textContent).toContain('Ayesha Khan');
    expect(rows[1].className).toContain('is-paused');
    expect(rows[1].querySelector('.tk-side .status-word').textContent).toBe('Paused');
    expect(rows[1].querySelector('[data-act="toggle-schedule"]').textContent.trim()).toBe('Switch on');
    expect(el.querySelector('.tk-head .tk-fig').textContent).toBe('2');
  });

  it('keeps the fields for each kind of repeat in their own part of the form, so only the chosen kind shows', async () => {
    api.scheduleList.mockResolvedValue([]);
    await open('schedules');
    const form = el.querySelector('form[data-act="create-schedule"]');
    expect(form.querySelectorAll('.tk-only-weekly input[name="weekdays[]"]').length).toBe(7);
    expect(form.querySelector('.tk-only-monthly input[name="monthDay"]')).not.toBeNull();
    expect(form.querySelector('.tk-only-nth_week input[name="week"]')).not.toBeNull();
    expect(form.querySelector('select[name="kind"]').value).toBe('daily');
  });

  it('keeps a half-typed schedule and its ticked weekdays when the page refreshes by itself', async () => {
    api.scheduleList.mockResolvedValue([]);
    await open('schedules');
    el.querySelector('details.tk-new').open = true;
    fill('input[name="title"]', 'Wipe the shelves');
    fill('select[name="kind"]', 'weekly');
    el.querySelector('input[name="weekdays[]"][value="4"]').checked = true;
    await vi.advanceTimersByTimeAsync(61_000);
    await flush(vi);
    expect(el.querySelector('input[name="title"]').value).toBe('Wipe the shelves');
    expect(el.querySelector('select[name="kind"]').value).toBe('weekly');
    expect(el.querySelector('input[name="weekdays[]"][value="4"]').checked).toBe(true);
  });

  it('lists schedules in words and pauses one', async () => {
    api.scheduleList.mockResolvedValue([sched]);
    await open('schedules');
    expect(el.textContent).toContain('3rd week of every month (days 15 to 21)');
    await click('[data-act="toggle-schedule"]');
    expect(api.setScheduleActive).toHaveBeenCalledWith(T(700), false);
  });

  it('creates a weekly schedule from the chosen weekdays, and refuses none', async () => {
    api.scheduleList.mockResolvedValue([]);
    await open('schedules');
    fill('input[name="title"]', 'Clean the counter');
    fill('select[name="kind"]', 'weekly');
    await submit('form[data-act="create-schedule"]');
    expect(api.createSchedule).not.toHaveBeenCalled();
    expect(el.querySelector('.tk-message .note-error').textContent).toContain('weekday');
    for (const n of [1, 4]) el.querySelector(`input[name="weekdays[]"][value="${n}"]`).checked = true;
    await submit('form[data-act="create-schedule"]');
    expect(api.createSchedule).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Clean the counter', kind: 'weekly', weekdays: [1, 4] }),
    );
  });

  it('runs the generator and says how many tasks it made', async () => {
    api.scheduleList.mockResolvedValue([]);
    api.generateNow.mockResolvedValue(2);
    await open('schedules');
    await click('[data-act="generate"]');
    expect(el.querySelector('.tk-message').textContent).toContain('2 tasks made');
    api.generateNow.mockResolvedValue(0);
    await click('[data-act="generate"]');
    expect(el.querySelector('.tk-message').textContent).toContain('Nothing new was due');
  });
});

describe('Team (Owner)', () => {
  it('shows workload and completion rate with the period beside it', async () => {
    await open('team');
    const t = el.textContent;
    expect(t).toContain('Ayesha Khan');
    expect(t).toContain('No tasks were due');
    expect(t).toContain('30 days');
    expect(t).toContain('from 25 Oct 2026 to 23 Nov 2026');
    expect(t).not.toMatch(/attendance|present|leave/i);
  });

  it('leads each person with the completion rate, in figures and in words', async () => {
    await open('team');
    const [ayesha, bilal] = [...el.querySelectorAll('.tk-person')];
    expect(ayesha.querySelector('.tk-pct').textContent).toBe('75%');
    expect(ayesha.querySelector('.tk-rate-text').textContent).toBe('3 of 4 on time');
    expect(bilal.querySelector('.tk-pct')).toBeNull();
    expect(bilal.querySelector('.tk-rate-text').textContent).toBe('No tasks were due');
    expect(bilal.textContent).not.toMatch(/NaN|0%/);
  });

  it('shows the five workload figures under their names, with overdue marked', async () => {
    await open('team');
    const cells = (row) =>
      Object.fromEntries(
        [...row.querySelectorAll('.tk-cell')].map((c) => [c.querySelector('dt').textContent, c.querySelector('dd').textContent]),
      );
    const [ayesha, bilal] = [...el.querySelectorAll('.tk-person')];
    expect(cells(ayesha)).toEqual({ Open: '2', Overdue: '1', 'To verify': '0', Returned: '0', Done: '3' });
    expect(cells(bilal)).toEqual({ Open: '0', Overdue: '0', 'To verify': '1', Returned: '0', Done: '0' });
    expect(ayesha.querySelector('.tk-cell:nth-child(2) dd').className).toContain('is-bad');
    expect(bilal.querySelector('.tk-cell:nth-child(2) dd').className).not.toContain('is-bad');
  });

  it('draws the rate bar as a picture with no style attribute, and says which period is chosen', async () => {
    await open('team');
    expect(el.querySelector('.tk-person svg.tk-meter')).not.toBeNull();
    expect(el.innerHTML).not.toMatch(/\sstyle="/);
    const pressed = [...el.querySelectorAll('.tabs-seg [data-act="period"]')].map((b) => b.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['false', 'true', 'false']);
  });

  it('asks the database for the period chosen', async () => {
    await open('team');
    await click('[data-act="period"][data-days="90"]');
    expect(api.teamOverview).toHaveBeenLastCalledWith(90);
  });
});

describe('accessibility basics', () => {
  it('every field has a visible label and every action is a real button', async () => {
    api.listAll.mockResolvedValue([card(1)]);
    api.getTask.mockResolvedValue(detail(1, { task: {}, can: { manage: true, is_assignee: false } }));
    await open('manage');
    await click('[data-act="toggle"]');
    for (const f of el.querySelectorAll('input:not([type="checkbox"]), select, textarea'))
      expect(f.closest('label'), f.name).not.toBeNull();
    for (const b of el.querySelectorAll('[data-act]:not(form)')) expect(['BUTTON', 'FORM', 'A']).toContain(b.tagName);
    expect(el.querySelector('[data-act="toggle"]').getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('[role="status"]')).not.toBeNull();
  });
});
