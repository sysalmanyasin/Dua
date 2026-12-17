// @vitest-environment jsdom
// One task as a row in the register, and the same task opened in place.
import { describe, expect, it } from 'vitest';
import { normaliseDetail, normaliseTasks } from '../../js/modules/tasks/domain/tasks.js';
import { detailView, taskCard } from '../../js/modules/tasks/ui/detail.js';
import { card, detail, T } from './tasks-fixtures.js';

const TODAY = '2026-12-16';
const dom = (h) => {
  const d = document.createElement('div');
  d.innerHTML = String(h);
  return d;
};
const row = (n, o = {}, opts = {}) => dom(taskCard(normaliseTasks([card(n, o)])[0], { today: TODAY, ...opts }));
const opened = (n, o = {}, ctx = {}) => dom(detailView(normaliseDetail(detail(n, o)), { today: TODAY, taskId: T(n), ...ctx }));

describe('a task row', () => {
  it('marks overdue work with a rule and says how late in words', () => {
    const r = row(1, { overdue: true, due_on: '2026-12-10', status: 'in_progress' });
    expect(r.querySelector('li.tk-item').className).toContain('is-overdue');
    expect(r.querySelector('.tk-due').textContent).toMatch(/^Overdue by 6 days/);
    expect(r.querySelector('.tk-due').className).toContain('is-bad');
  });
  it('shows the state as a word', () =>
    expect(row(1, { status: 'returned' }).querySelector('.tk-side .status-word').textContent).toBe('Needs correction'));
  it('puts the plain word Urgent before the title of an urgent task', () => {
    expect(row(1, { priority: 'urgent' }).querySelector('.tk-name .tk-urgent-word').textContent).toBe('Urgent');
    expect(row(1).querySelector('.tk-urgent-word')).toBeNull();
  });
  it('marks only the lead task "Do this first"', () => {
    expect(row(1, {}, { lead: true }).textContent).toContain('Do this first');
    expect(row(1).textContent).not.toContain('Do this first');
  });
  it('keeps a 120-character title with no spaces inside the title element', () => {
    const t = 'x'.repeat(120);
    expect(row(1, { title: t }).querySelector('.tk-name').textContent).toContain(t);
  });
  it('gives the person one main action and a quiet Details button', () => {
    const r = row(1, { status: 'assigned' }, { quick: true });
    expect(r.querySelector('.tk-act .btn-primary').dataset.act).toBe('accept');
    expect(r.querySelector('.tk-act .btn-ghost').dataset.act).toBe('toggle');
    expect(r.querySelector('.is-plain')).toBeNull();
  });
  it('opens the hand-in form from the main button when work is in progress', () => {
    const b = row(1, { status: 'in_progress' }, { quick: true }).querySelector('.tk-act .btn-primary');
    expect(b.dataset.act).toBe('toggle');
    expect(b.textContent.trim()).toBe('Hand in');
  });
  it('a row with no main action is plain and keeps only the quiet button', () => {
    const r = row(1, { status: 'submitted' });
    expect(r.querySelector('li').className).toContain('is-plain');
    expect(r.querySelector('.btn-primary')).toBeNull();
    expect(r.querySelector('.btn-ghost').dataset.act).toBe('toggle');
  });
  it('the verifier button reads Check this work', () => {
    expect(row(1, { status: 'submitted' }, { primary: 'Check this work' }).querySelector('.btn-primary').textContent.trim()).toBe(
      'Check this work',
    );
  });
  it('says whether it is open, and what it controls', () => {
    const closed = row(1, {}, { quick: true });
    expect(closed.querySelector('[data-act="toggle"]').getAttribute('aria-expanded')).toBe('false');
    expect(closed.querySelector('[data-act="toggle"]').hasAttribute('aria-controls')).toBe(false); // an empty reference is invalid
    const html = detailView(normaliseDetail(detail(1)), { today: TODAY, taskId: T(1) });
    const o = row(1, {}, { quick: true, open: true, detailHtml: html });
    const btn = o.querySelector('[data-act="toggle"]');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(o.querySelector(`#${btn.getAttribute('aria-controls')}`)).not.toBeNull();
  });
  it('shows the next step once while a task is open: the opened task owns it, the row only offers Close', () => {
    const html = detailView(normaliseDetail(detail(1, { task: { status: 'assigned' } })), { today: TODAY, taskId: T(1) });
    const r = row(1, { status: 'assigned' }, { quick: true, open: true, detailHtml: html });
    expect(r.querySelectorAll('[data-act="accept"]').length).toBe(1);
    expect(r.querySelector('.tk-detail [data-act="accept"]')).not.toBeNull();
    expect(r.querySelector('.tk-act [data-act="toggle"]').textContent.trim()).toBe('Close');
    expect(row(1, { status: 'assigned' }, { quick: true }).querySelectorAll('[data-act="accept"]').length).toBe(1);
  });
  it('shows the person only when asked (the owner lists everyone)', () => {
    expect(row(1, {}, { showPerson: true }).querySelector('.tk-meta').textContent).toContain('Ayesha Khan');
    expect(row(1, {}, {}).querySelector('.tk-meta')).toBeNull();
  });
  it('flags a pending change request in words', () => {
    expect(row(1, { pending_request: 'deadline' }).textContent).toContain('Change requested');
  });
  it('quiets closed work without hiding it', () => {
    expect(row(1, { status: 'completed' }).querySelector('li').className).toContain('is-closed');
  });
});

describe('an opened task', () => {
  const rejected = {
    n: 1,
    at: '2026-12-15T09:00:00Z',
    note: 'Counted two shelves',
    tick: false,
    decision: 'rejected',
    decision_comment: 'Aisle 3 has four shelves.',
    decided_by: 'Fazal Din',
  };
  it('puts why a task was sent back before anything else', () => {
    const d = opened(1, { task: { status: 'returned' }, submissions: [rejected] });
    const first = d.querySelector('.tk-detail').firstElementChild;
    expect(first.className).toContain('tk-return');
    expect(first.textContent).toContain('Aisle 3 has four shelves.');
    expect(first.textContent).toContain('Fazal Din');
  });
  it('shows no sent-back note on a task that was not sent back', () => {
    expect(opened(1, { task: { status: 'in_progress' } }).querySelector('.tk-return')).toBeNull();
  });
  it('offers a verifier the decision before the brief', () => {
    const d = opened(1, { task: { status: 'submitted' }, can: { verify: true, is_assignee: false } });
    const form = d.querySelector('form[data-act="decide"]');
    const brief = [...d.querySelectorAll('h3')].find((h) => h.textContent === 'The task');
    expect(form.compareDocumentPosition(brief) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(form.querySelector('[data-decision="approve"]')).not.toBeNull();
    expect(form.querySelector('[data-decision="reject"]')).not.toBeNull();
  });
  it('says Start checking is optional', () => {
    const d = opened(1, { task: { status: 'submitted' }, can: { verify: true, is_assignee: false } });
    expect(d.querySelector('[data-act="begin"]')).not.toBeNull();
    expect(d.textContent).toContain('You can also decide without it');
  });
  it('asks for a note, or a tick, exactly as the task requires', () => {
    expect(opened(1, { task: { status: 'in_progress', evidence_rule: 'note' } }).querySelector('textarea[name="note"]').required).toBe(
      true,
    );
    expect(opened(1, { task: { status: 'in_progress', evidence_rule: 'tick' } }).querySelector('input[name="tick"]').required).toBe(true);
    const none = opened(1, { task: { status: 'in_progress', evidence_rule: 'none' } });
    expect(none.querySelector('textarea[name="note"], input[name="tick"]')).toBeNull();
    expect(none.querySelector('form[data-act="submit"]')).not.toBeNull();
  });
  it('gives staff no owner or verifier controls', () => {
    const d = opened(1, { task: { status: 'in_progress' } });
    expect(
      d.querySelector('form[data-act="decide"], form[data-act="assign"], form[data-act="deadline"], form[data-act="cancel"]'),
    ).toBeNull();
    expect(d.textContent).not.toContain('Owner controls');
  });
  it('gives the owner three separate forms, with Cancel drawn as dangerous', () => {
    const d = opened(1, { can: { manage: true, is_assignee: false } }, { staff: [{ id: T(900), name: 'Ayesha Khan' }] });
    for (const a of ['assign', 'deadline', 'cancel']) expect(d.querySelector(`form[data-act="${a}"]`)).not.toBeNull();
    expect(d.querySelector('form[data-act="cancel"] button').className).toContain('btn-danger');
  });
  it('does not offer to cancel finished work', () => {
    const d = opened(1, { task: { status: 'completed' }, can: { manage: true, is_assignee: false } });
    expect(d.querySelector('form[data-act="cancel"]')).toBeNull();
  });
  it('keeps every field keyed to its own task so a refresh keeps what was typed', () => {
    const keys = (n) =>
      [...opened(n, { task: { status: 'in_progress', evidence_rule: 'note' } }).querySelectorAll('[data-keep]')].map((e) => e.dataset.keep);
    expect(keys(1).length).toBeGreaterThan(2);
    expect(keys(1).filter((k) => keys(2).includes(k))).toEqual([]);
  });
  it('labels every field and uses level-3 headings under the page’s level-2 groups', () => {
    const d = opened(1, { task: { status: 'in_progress', evidence_rule: 'note' } });
    expect(d.querySelector('h1, h2, h4')).toBeNull();
    for (const f of d.querySelectorAll('textarea, select, input:not([type="checkbox"])')) expect(f.closest('label')).not.toBeNull();
  });
});
