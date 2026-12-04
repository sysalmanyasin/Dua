import { describe, expect, it } from 'vitest';
import { ledgerMoney, moneyClass } from '../../js/shared/format.js';

describe('ledgerMoney (negatives in parentheses, the way a register shows them)', () => {
  it('shows a negative amount in parentheses, without a minus sign', () => {
    expect(ledgerMoney(-1200)).toBe('(1,200)');
  });
  it('shows a positive amount plainly', () => {
    expect(ledgerMoney(1200)).toBe('1,200');
  });
  it('shows zero as 0', () => {
    expect(ledgerMoney(0)).toBe('0');
  });
  it('shows something that is not a number as 0', () => {
    expect(ledgerMoney('x')).toBe('0');
    expect(ledgerMoney(null)).toBe('0');
    expect(ledgerMoney(undefined)).toBe('0');
  });
  it('puts the rupee sign inside the parentheses', () => {
    expect(ledgerMoney(-1200, { symbol: true })).toBe('(₨1,200)');
    expect(ledgerMoney(1200, { symbol: true })).toBe('₨1,200');
  });
  it('rounds to whole rupees, and a negative that rounds to zero has no parentheses', () => {
    expect(ledgerMoney(-0.4)).toBe('0');
    expect(ledgerMoney(1234567.6)).toBe('1,234,568');
  });
  it('accepts a number sent as text', () => {
    expect(ledgerMoney('-250')).toBe('(250)');
  });
});

describe('moneyClass', () => {
  it('is neg only for an amount that shows in parentheses', () => {
    expect(moneyClass(-1)).toBe('neg');
    expect(moneyClass(-0.4)).toBe('');
    expect(moneyClass(0)).toBe('');
    expect(moneyClass(5)).toBe('');
    expect(moneyClass('x')).toBe('');
  });
});
