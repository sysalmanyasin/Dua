import { describe, expect, it } from 'vitest';
import { ledgerMoney, ledgerSigned, moneyClass } from '../../js/shared/format.js';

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

describe('ledger figures that keep paisa', () => {
  it('keeps two decimals when asked and brackets a negative', () => {
    expect(ledgerMoney(-1200.5, { decimals: true })).toBe('(1,200.50)');
    expect(ledgerMoney(99.5, { decimals: true })).toBe('99.50');
    expect(ledgerMoney(0, { decimals: true })).toBe('0.00');
  });
  it('does not bracket an amount that rounds to zero', () => {
    expect(ledgerMoney(-0.004, { decimals: true })).toBe('0.00');
  });
  it('colours a negative the same way it brackets it', () => {
    expect(moneyClass(-0.5, { decimals: true })).toBe('neg');
    expect(moneyClass(-0.5)).toBe('');
    expect(moneyClass(-0.004, { decimals: true })).toBe('');
  });
});

describe('ledgerSigned (a gain with a plus, a loss in parentheses)', () => {
  it('puts a plus on a gain and brackets a loss', () => {
    expect(ledgerSigned(64792)).toBe('+64,792');
    expect(ledgerSigned(-1287)).toBe('(1,287)');
  });
  it('shows zero and anything unreadable as 0', () => {
    expect(ledgerSigned(0)).toBe('0');
    expect(ledgerSigned('x')).toBe('0');
    expect(ledgerSigned(null)).toBe('0');
  });
  it('does not sign an amount that rounds to zero', () => {
    expect(ledgerSigned(-0.4)).toBe('0');
    expect(ledgerSigned(0.4)).toBe('0');
  });
  it('rounds to whole rupees like the other ledger figures', () => {
    expect(ledgerSigned(1234.6)).toBe('+1,235');
  });
});
