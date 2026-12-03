import { describe, expect, it } from 'vitest';
import { visibleEntries } from '../../js/modules/manager/domain/reports.js';

const entries = [
  { amount: 570, reversal: false, reversed: true },
  { amount: -570, reversal: true, reversed: false },
  { amount: 700, reversal: false, reversed: false },
];

describe('reversed entries in the detailed credit report', () => {
  it('are hidden by default, without changing the sum', () => {
    expect(visibleEntries(entries).map((e) => e.amount)).toEqual([700]);
  });
  it('are all listed when asked for', () => {
    expect(visibleEntries(entries, true)).toHaveLength(3);
  });
});
