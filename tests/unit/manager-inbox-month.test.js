import { describe, expect, it } from 'vitest';
import { pickMonth, validateFiling } from '../../js/modules/manager/domain/inbox.js';

const current = { month: '2027-01-01', is_open: true };
const last = { month: '2026-12-01', is_open: true };

describe('the salary month staff credit is filed into', () => {
  it('starts on the current month', () => {
    expect(pickMonth([current, last], '')).toBe('2027-01-01');
  });

  it('keeps the month the person chose while it is open', () => {
    expect(pickMonth([current, last], '2026-12-01')).toBe('2026-12-01');
  });

  it('goes back to the current month once the chosen one is closed or no longer offered', () => {
    expect(pickMonth([current, { ...last, is_open: false }], '2026-12-01')).toBe('2027-01-01');
    expect(pickMonth([current, last], '2026-11-01')).toBe('2027-01-01');
  });

  it('checks the opening balance against the salary month, not the date', () => {
    const people = [{ staff_id: 'p1', opening_month: '2027-01-01' }];
    const line = { amount: 100, business_date: '2027-01-02' };
    const form = { target: 'credit', staffId: 'p1' };
    expect(validateFiling(line, { ...form, salaryMonth: '2026-12-01' }, { people })).toHaveProperty('staff');
    expect(validateFiling(line, { ...form, salaryMonth: '2027-01-01' }, { people })).toEqual({});
  });
});
