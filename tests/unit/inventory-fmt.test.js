import { describe, expect, it } from 'vitest';
import { days, qty, rs, rsClass, unitPrice } from '../../js/modules/inventory/ui/fmt.js';

// How the Inventory screens write money and quantities. Printed and exported output uses its own formatters and is not covered here.
describe('rs: whole rupees as a register writes them', () => {
  it('writes the rupee sign and thousands separators', () => {
    expect(rs(1234)).toBe('₨ 1,234');
    expect(rs(0)).toBe('₨ 0');
  });
  it('writes a loss in brackets, with no minus sign', () => {
    expect(rs(-1234)).toBe('(₨ 1,234)');
  });
  it('never shows a minus for a part of a rupee', () => {
    expect(rs(-0.4)).toBe('₨ 0');
    expect(rs(0.4)).toBe('₨ 0');
  });
  it('takes anything unreadable as zero', () => {
    expect(rs('x')).toBe('₨ 0');
    expect(rs(null)).toBe('₨ 0');
    expect(rs(undefined)).toBe('₨ 0');
  });
  it('keeps a ten-digit value whole', () => {
    expect(rs(1234567890)).toBe('₨ 1,234,567,890');
    expect(rs(-9876543210)).toBe('(₨ 9,876,543,210)');
  });
});

describe('rsClass', () => {
  it('marks a loss only', () => {
    expect(rsClass(-1)).toBe('neg');
    expect(rsClass(-0.4)).toBe('');
    expect(rsClass(0)).toBe('');
    expect(rsClass(50)).toBe('');
  });
});

describe('unitPrice: paisa only when there are some', () => {
  it('shows the paisa of a price that has them', () => {
    expect(unitPrice(12.5)).toBe('₨ 12.50');
    expect(unitPrice(99.99)).toBe('₨ 99.99');
  });
  it('shows a whole price whole', () => {
    expect(unitPrice(12)).toBe('₨ 12');
    expect(unitPrice(1500)).toBe('₨ 1,500');
  });
  it('is a dash when unreadable', () => {
    expect(unitPrice('x')).toBe('–');
    expect(unitPrice(null)).toBe('–');
  });
});

describe('qty: up to three decimals, no float noise', () => {
  it('keeps the decimals stock can carry', () => {
    expect(qty(0.125)).toBe('0.125');
    expect(qty(2.5)).toBe('2.5');
  });
  it('drops float noise', () => {
    expect(qty(2.6999999999999993)).toBe('2.7');
    expect(qty(0.1 + 0.2)).toBe('0.3');
  });
  it('writes a nine-digit quantity with separators', () => {
    expect(qty(123456789)).toBe('123,456,789');
  });
  it('keeps a negative quantity and never writes -0', () => {
    expect(qty(-4)).toBe('-4');
    expect(qty(-0.0001)).toBe('0');
  });
  it('is a dash when unreadable', () => {
    expect(qty('x')).toBe('–');
  });
});

describe('days', () => {
  it('rounds to whole days and dashes the unknown', () => {
    expect(days(12.4)).toBe('12');
    expect(days(-2.6)).toBe('0'); // a product below zero has no cover, never "-3 days" (O-14)
    expect(days(null)).toBe('—');
    expect(days(Infinity)).toBe('—');
  });
});
