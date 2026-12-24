import { describe, expect, it } from 'vitest';
import { selectionStats } from '../../js/modules/workspace/domain/selectionStats.js';

const cell = (value, formula = null) => ({ value, formula, style_id: null });
const sheet = (cells, over = {}) => ({ cells: new Map(Object.entries(cells)), row_sizes: {}, col_sizes: {}, ...over });
const range = { rowIds: [1, 2, 3], colIds: [1, 2] };

describe('selectionStats', () => {
  const s = sheet({ '1:1': cell(10), '2:1': cell('Panadol'), '3:1': cell(5), '1:2': cell(null, '=A1*2'), '9:9': cell(1000) });
  const calc = { get: (r, c) => (r === 1 && c === 2 ? 20 : null) };

  it('counts filled cells and adds only numbers, using calculated results', () => {
    expect(selectionStats(s, range, calc)).toEqual({ count: 4, numbers: 3, sum: 35, average: 35 / 3 });
  });
  it('leaves out filtered rows, hidden rows and hidden columns', () => {
    expect(selectionStats(s, range, calc, new Set([1])).sum).toBe(5);
    expect(selectionStats({ ...s, row_sizes: { 3: 0 } }, range, calc).sum).toBe(30);
    expect(selectionStats({ ...s, col_sizes: { 1: 0 } }, range, calc).sum).toBe(20);
  });
  it('counts an error without adding it, and has no average without numbers', () => {
    const e = sheet({ '1:1': cell(null, '=1/0'), '2:1': cell('x') });
    expect(selectionStats(e, range, { get: () => ({ error: '#DIV/0!' }) })).toEqual({ count: 2, numbers: 0, sum: 0, average: null });
  });
  it('ignores a cell that only has formatting', () => {
    expect(selectionStats(sheet({ '1:1': { value: null, formula: null, style_id: 2 } }), range, null).count).toBe(0);
  });
});
