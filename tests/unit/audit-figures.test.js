import { describe, expect, it } from 'vitest';
import { auditMoney, auditMoneyClass, diffClass, diffQty, qty } from '../../js/modules/audit/domain/figures.js';

describe('Audit screen figures', () => {
  it('writes a loss in brackets with the rupee sign and the paisa kept', () => {
    expect(auditMoney(-301.5)).toBe('(₨ 301.50)');
    expect(auditMoney(1234567.5)).toBe('₨ 1,234,567.50');
  });
  it('writes whole rupees without paisa and keeps 10-digit values readable', () => {
    expect(auditMoney(12400000000)).toBe('₨ 12,400,000,000');
    expect(auditMoney(100)).toBe('₨ 100');
  });
  it('treats less than a paisa as zero, unreadable as a dash', () => {
    expect(auditMoney(0.004)).toBe('₨ 0');
    expect(auditMoneyClass(0.004)).toBe('');
    expect(auditMoney(null)).toBe('–');
    expect(auditMoney('abc')).toBe('–');
  });
  it('marks only a negative amount', () => {
    expect(auditMoneyClass(-0.5)).toBe('neg');
    expect(auditMoneyClass(5)).toBe('');
  });
  it('puts thousands separators in quantities', () => {
    expect(qty(123456789)).toBe('123,456,789');
    expect(qty(null)).toBe('–');
  });
  it('writes a difference as +n, (n) or 0', () => {
    expect(diffQty(123456700)).toBe('+123,456,700');
    expect(diffQty(-3)).toBe('(3)');
    expect(diffQty(0)).toBe('0');
    expect(diffQty(null)).toBe('–');
    expect(diffClass(-3)).toBe('neg');
    expect(diffClass(4)).toBe('pos');
    expect(diffClass(0)).toBe('');
  });
  it('keeps fractional counts and differences, up to three decimals', () => {
    expect(qty(7.5)).toBe('7.5');
    expect(qty(1234.567)).toBe('1,234.567');
    expect(diffQty(-2.5)).toBe('(2.5)');
    expect(diffQty(0.3)).toBe('+0.3');
    expect(diffQty(0.4)).toBe('+0.4');
    expect(diffQty(2.6999999999999993)).toBe('+2.7');
  });
  it('writes a difference smaller than a thousandth as 0', () => {
    expect(diffQty(1e-9)).toBe('0');
    expect(diffQty(-1e-9)).toBe('0');
    expect(diffClass(-1e-9)).toBe('');
  });
});
