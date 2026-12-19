import { describe, expect, it } from 'vitest';
import {
  STATE,
  dayLabel,
  groupByWeek,
  shareWord,
  shiftMark,
  shortWeekday,
  stateWord,
  visitState,
} from '../../js/modules/counter-counselling/ui/view.js';

const appt = (over = {}) => ({ id: 'a', company_id: 'c', scheduled_date: '2026-12-22', shift: 'morning', status: 'upcoming', ...over });
const TODAY = '2026-12-18';

describe('visitState', () => {
  it('a cancelled visit is cancelled even when a check-in exists', () => {
    expect(visitState(appt({ status: 'cancelled' }), { status: 'checked_in' }, TODAY)).toBe('cancelled');
  });
  it('a completed visit, or a checked-in check-in, is done', () => {
    expect(visitState(appt({ status: 'completed', scheduled_date: '2026-12-11' }), undefined, TODAY)).toBe('done');
    expect(visitState(appt({ scheduled_date: TODAY }), { status: 'checked_in' }, TODAY)).toBe('done');
  });
  it('a missed check-in is missed (migration 1602 marks the check-in, not the appointment)', () => {
    expect(visitState(appt({ scheduled_date: '2026-12-16' }), { status: 'missed' }, TODAY)).toBe('missed');
  });
  it('today or earlier with no check-in is due, a later date is upcoming', () => {
    expect(visitState(appt({ scheduled_date: TODAY }), { status: 'pending' }, TODAY)).toBe('due');
    expect(visitState(appt({ scheduled_date: '2026-12-17' }), undefined, TODAY)).toBe('due');
    expect(visitState(appt({ scheduled_date: '2026-12-19' }), { status: 'pending' }, TODAY)).toBe('upcoming');
  });
});

describe('state words', () => {
  it('use the approved wording, a mark and a tone', () => {
    expect(STATE.done).toEqual({ word: 'Checked in', mark: '✓', tone: 'is-ok' });
    expect(STATE.upcoming).toEqual({ word: 'Upcoming', mark: '○', tone: '' });
    expect(STATE.due).toEqual({ word: 'Not checked in', mark: '!', tone: 'is-attention' });
    expect(STATE.missed).toEqual({ word: 'Missed', mark: '▲', tone: 'is-bad' });
    expect(STATE.cancelled).toEqual({ word: 'Cancelled', mark: '✕', tone: '' });
  });
  it('stateWord renders a thin boxed word with a hidden mark', () => {
    expect(stateWord('due').toString()).toBe(
      '<span class="status-word is-attention"><span aria-hidden="true">!</span> Not checked in</span>',
    );
    expect(stateWord('upcoming').toString()).toBe('<span class="status-word"><span aria-hidden="true">○</span> Upcoming</span>');
  });
  it('shareWord covers the three share states', () => {
    expect(shareWord('not_sent').toString()).toContain('Not sent');
    expect(shareWord('sent').toString()).toContain('is-ok');
    expect(shareWord('sent').toString()).toContain('Sent');
    expect(shareWord('changed').toString()).toContain('Changed since sent');
    expect(shareWord('changed').toString()).toContain('is-attention');
  });
});

describe('shiftMark and shortWeekday', () => {
  it('draws one decorative mark per shift', () => {
    expect(shiftMark('morning').toString()).toBe('<span class="cc-mark cc-mark-morning" aria-hidden="true"></span>');
    expect(shiftMark('evening').toString()).toBe('<span class="cc-mark cc-mark-evening" aria-hidden="true"></span>');
  });
  it('gives the three-letter weekday of a date', () => {
    expect(shortWeekday('2026-12-20')).toBe('Sun');
    expect(shortWeekday('2026-12-21')).toBe('Mon');
  });
});

describe('groupByWeek', () => {
  it('groups by Monday week (Sunday belongs to the week before) and sorts Morning before Evening', () => {
    const v = [
      appt({ id: 'x', scheduled_date: '2026-12-21', shift: 'evening' }),
      appt({ id: 'y', scheduled_date: '2026-12-20' }),
      appt({ id: 'z', scheduled_date: '2026-12-21', shift: 'morning' }),
      appt({ id: 'w', scheduled_date: '2026-12-14' }),
    ];
    const g = groupByWeek(v);
    expect(g.map((w) => w.monday)).toEqual(['2026-12-14', '2026-12-21']);
    expect(g[0].rows.map((r) => r.id)).toEqual(['w', 'y']);
    expect(g[1].rows.map((r) => r.id)).toEqual(['z', 'x']);
  });
  it('returns nothing for no visits', () => {
    expect(groupByWeek([])).toEqual([]);
  });
});

describe('dayLabel', () => {
  const nameOf = (id) => ({ a: 'Getz Pharma', b: 'Nutri-Gen', c: 'Nutri-Plus' })[id];
  const stateOf = (a) => (a.status === 'cancelled' ? 'cancelled' : 'due');
  it('says no visits for an empty day', () => {
    expect(dayLabel({ date: '2026-12-21', items: [], nameOf, stateOf })).toBe('Monday 21 December, no visits');
  });
  it('names a single visit with its shift and state', () => {
    const items = [appt({ company_id: 'a' })];
    expect(dayLabel({ date: '2026-12-21', items, nameOf, stateOf })).toBe(
      'Monday 21 December, 1 visit: Getz Pharma Morning, Not checked in',
    );
  });
  it('names every visit, counts cancelled ones as cancelled, and puts Sunday visits in', () => {
    const items = [
      appt({ company_id: 'a', shift: 'morning' }),
      appt({ company_id: 'b', shift: 'evening' }),
      appt({ company_id: 'c', shift: 'evening', status: 'cancelled' }),
    ];
    expect(dayLabel({ date: '2026-12-20', items, nameOf, stateOf })).toBe(
      'Sunday 20 December, 3 visits: Getz Pharma Morning, Not checked in; Nutri-Gen Evening, Not checked in; Nutri-Plus Evening, Cancelled',
    );
  });
});
