import { describe, expect, it } from 'vitest';
import { fileMonths, filingDate } from '../../js/modules/manager/domain/inbox.js';

describe('File staff credit into a month', () => {
  it('offers this month and the two before it, across a year end', () => {
    expect(fileMonths('2027-01-03')).toEqual(['2027-01-01', '2026-12-01', '2026-11-01']);
  });

  it('keeps the Closing date with no month chosen, for ledgers, and inside the chosen month', () => {
    expect(filingDate('2026-12-02', '', 'credit')).toBe('2026-12-02');
    expect(filingDate('2026-12-02', '2026-11-01', 'ledger')).toBe('2026-12-02');
    expect(filingDate('2026-11-14', '2026-11-01', 'credit')).toBe('2026-11-14');
  });

  it('moves a later line to the last day and an earlier one to the first day', () => {
    expect(filingDate('2026-12-02', '2026-11-01', 'credit')).toBe('2026-11-30');
    expect(filingDate('2027-03-02', '2027-02-01', 'credit')).toBe('2027-02-28');
    expect(filingDate('2026-11-29', '2026-12-01', 'credit')).toBe('2026-12-01');
  });
});
