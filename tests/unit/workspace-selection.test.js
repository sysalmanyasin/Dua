import { describe, expect, it } from 'vitest';
import { cellsOf, rectContains, rectCount, rectKind, rectLabel, rectOf, step } from '../../js/modules/workspace/domain/selection.js';

describe('rectangles', () => {
  it('are the same whichever corner is the anchor', () => {
    const a = { row: 4, col: 1 };
    const b = { row: 1, col: 3 };
    expect(rectOf(a, b)).toEqual({ r1: 1, c1: 1, r2: 4, c2: 3 });
    expect(rectOf(b, a)).toEqual(rectOf(a, b));
  });
  it('count and contain cells', () => {
    const r = { r1: 1, c1: 1, r2: 3, c2: 2 };
    expect(rectCount(r)).toBe(6);
    expect(rectContains(r, 3, 2)).toBe(true);
    expect(rectContains(r, 4, 2)).toBe(false);
    expect(rectContains(r, 1, 0)).toBe(false);
  });
  it('are named like a spreadsheet names them', () => {
    expect(rectLabel({ r1: 1, c1: 1, r2: 1, c2: 1 }, 100, 26)).toBe('B2');
    expect(rectLabel({ r1: 1, c1: 1, r2: 4, c2: 3 }, 100, 26)).toBe('B2:D5');
    expect(rectLabel({ r1: 0, c1: 2, r2: 99, c2: 2 }, 100, 26)).toBe('C:C');
    expect(rectLabel({ r1: 0, c1: 1, r2: 99, c2: 3 }, 100, 26)).toBe('B:D');
    expect(rectLabel({ r1: 4, c1: 0, r2: 4, c2: 25 }, 100, 26)).toBe('5:5');
    expect(rectLabel({ r1: 4, c1: 0, r2: 6, c2: 25 }, 100, 26)).toBe('5:7');
    expect(rectLabel({ r1: 0, c1: 0, r2: 99, c2: 25 }, 100, 26)).toBe('All');
  });
  it('know what they cover', () => {
    expect(rectKind({ r1: 1, c1: 1, r2: 1, c2: 1 }, 100, 26)).toBe('cell');
    expect(rectKind({ r1: 1, c1: 1, r2: 2, c2: 1 }, 100, 26)).toBe('range');
    expect(rectKind({ r1: 0, c1: 3, r2: 99, c2: 3 }, 100, 26)).toBe('cols');
    expect(rectKind({ r1: 7, c1: 0, r2: 8, c2: 25 }, 100, 26)).toBe('rows');
    expect(rectKind({ r1: 0, c1: 0, r2: 99, c2: 25 }, 100, 26)).toBe('all');
    // a sheet with one row: a single cell column is a whole column AND a cell; whole columns win
    expect(rectKind({ r1: 0, c1: 0, r2: 0, c2: 0 }, 1, 1)).toBe('all');
  });
  it('step stays inside the sheet', () => {
    expect(step({ row: 0, col: 0 }, -1, -1, 10, 5)).toEqual({ row: 0, col: 0 });
    expect(step({ row: 9, col: 4 }, 3, 3, 10, 5)).toEqual({ row: 9, col: 4 });
    expect(step({ row: 2, col: 2 }, 1, -1, 10, 5)).toEqual({ row: 3, col: 1 });
  });
  it('list their cells row by row', () => {
    expect(cellsOf({ r1: 1, c1: 2, r2: 2, c2: 3 })).toEqual([
      [1, 2],
      [1, 3],
      [2, 2],
      [2, 3],
    ]);
  });
});
