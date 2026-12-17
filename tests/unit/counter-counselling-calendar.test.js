import { describe, it, expect } from 'vitest';
import { buildMonthGrid, shiftMonth, weekdayLabels, dayCounts } from '../../js/modules/counter-counselling/domain/calendar.js';

const apps = [
  { id: 'b', company_id: 'c2', scheduled_date: '2026-12-21', status: 'upcoming' },
  { id: 'a', company_id: 'c1', scheduled_date: '2026-12-21', status: 'cancelled' },
  { id: 'c', company_id: 'c1', scheduled_date: '2026-12-31', status: 'upcoming' },
];

describe('month grid', () => {
  const weeks = buildMonthGrid('2026-12-01', apps, { today: '2026-12-17' });
  it('has whole weeks of seven days starting on Monday', () => {
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0][0].date).toBe('2026-11-30'); // 1 Dec 2026 is a Tuesday
    expect(weeks[0][1].date).toBe('2026-12-01');
    expect(weeks.at(-1).at(-1).date).toBe('2027-01-03');
  });
  it('marks days inside the month and today', () => {
    const flat = weeks.flat();
    expect(flat.filter((c) => c.inMonth)).toHaveLength(31);
    expect(flat.find((c) => c.date === '2026-11-30').inMonth).toBe(false);
    expect(flat.filter((c) => c.isToday).map((c) => c.date)).toEqual(['2026-12-17']);
  });
  it('puts each visit on its day in a stable order', () => {
    const day = weeks.flat().find((c) => c.date === '2026-12-21');
    expect(day.items.map((a) => a.id)).toEqual(['a', 'b']);
    expect(dayCounts(day.items)).toEqual({ live: 1, cancelled: 1 });
    expect(weeks.flat().find((c) => c.date === '2026-12-31').items).toHaveLength(1);
  });
  it('supports a Sunday start and exact-fit months', () => {
    const sun = buildMonthGrid('2026-12-01', [], { weekStartsOn: 0 });
    expect(sun[0][0].date).toBe('2026-11-29');
    const feb = buildMonthGrid('2026-02-01'); // 1 Feb 2026 is a Sunday; 28 days, Mon-start: 5 weeks
    expect(feb[0][0].date).toBe('2026-01-26');
    expect(feb.flat().filter((c) => c.inMonth)).toHaveLength(28);
    expect(feb.every((w) => w.length === 7)).toBe(true);
  });
  it('labels the weekdays for either start', () => {
    expect(weekdayLabels()[0]).toBe('Mon');
    expect(weekdayLabels(0)[0]).toBe('Sun');
  });
});

describe('month stepping', () => {
  it('crosses year ends', () => {
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftMonth('2027-01-01', -1)).toBe('2026-12-01');
    expect(shiftMonth('2026-03-01', -12)).toBe('2025-03-01');
  });
});
