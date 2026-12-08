import { describe, expect, it } from 'vitest';
import { figureClass, homeMoney, pctChange } from '../../js/modules/home/domain/cover.js';

// Home writes money one way: ₨ and a whole-rupee figure, a negative in brackets (no minus sign), a change as +58.6% or (7.8%) (no arrow).
describe('homeMoney', () => {
  it('writes whole rupees with the rupee sign', () => {
    expect(homeMoney(614758)).toBe('₨ 614,758');
    expect(homeMoney('3171201.4')).toBe('₨ 3,171,201');
  });
  it('puts a negative in brackets, never behind a minus sign', () => {
    expect(homeMoney(-48210)).toBe('(₨ 48,210)');
    expect(homeMoney(-123456789)).toBe('(₨ 123,456,789)');
  });
  it('shows a figure that rounds to nothing as plain zero, and anything unreadable as zero', () => {
    expect(homeMoney(-0.4)).toBe('₨ 0');
    expect(homeMoney(null)).toBe('₨ 0');
    expect(homeMoney(undefined)).toBe('₨ 0');
    expect(homeMoney('abc')).toBe('₨ 0');
  });
});

describe('pctChange', () => {
  it('writes a gain with a plus and a loss in brackets, one decimal', () => {
    expect(pctChange(58.56)).toBe('+58.6%');
    expect(pctChange(-7.84)).toBe('(7.8%)');
  });
  it('writes no change as 0%, and nothing at all when there is nothing to compare with', () => {
    expect(pctChange(0.04)).toBe('0%');
    expect(pctChange(0)).toBe('0%');
    expect(pctChange(null)).toBe('');
    expect(pctChange(NaN)).toBe('');
  });
});

describe('figureClass', () => {
  it('steps a long figure down one size so a 9-digit amount fits a phone', () => {
    expect(figureClass(homeMoney(98765432))).toBe('is-long');
    expect(figureClass(homeMoney(-123456789))).toBe('is-long');
  });
  it('leaves an ordinary figure alone', () => {
    expect(figureClass(homeMoney(614758))).toBe('');
    expect(figureClass('₨ 0')).toBe('');
  });
});
