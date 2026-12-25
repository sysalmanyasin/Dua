import { describe, expect, it } from 'vitest';
import { mergeMap, mergePlan } from '../../js/modules/workspace/domain/merge.js';
import { sanitizeStyle, styleValid } from '../../js/modules/workspace/domain/spreadsheet.js';

const sheet = (cells = [], styles = []) => ({
  id: 's',
  row_order: [1, 2, 3],
  col_order: [1, 2, 3],
  styles: new Map(styles),
  cells: new Map(cells.map(([r, c, value, style_id = null]) => [`${r}:${c}`, { r, c, value, formula: null, style_id }])),
});
const range = (rowIds, colIds) => ({ rowIds, colIds, r1: 0, c1: 0 });
const merged = [[5, { span: [2, 2] }]];

describe('the span style', () => {
  it('accepts two whole numbers from 1 to 100 that cover more than one cell', () => {
    expect(styleValid({ span: [2, 3] })).toBe(true);
    for (const span of [[1, 1], [0, 2], [2, 101], [2], [2, 2.5], '2x2', null]) expect(styleValid({ span })).toBe(false);
    expect(sanitizeStyle({ span: [1, 2] })).toEqual({ span: [1, 2] });
    expect(sanitizeStyle({ span: [9] })).toEqual({});
  });
});

describe('where the merges are', () => {
  it('maps the covered cells to the first one', () => {
    const m = mergeMap(sheet([[1, 1, 'Title', 5]], merged));
    expect(m.anchors.get('1:1')).toEqual({ rows: 2, cols: 2 });
    expect([...m.covered]).toEqual([
      ['1:2', '1:1'],
      ['2:1', '1:1'],
      ['2:2', '1:1'],
    ]);
  });
  it('does not merge over a cell that holds something, so nothing is ever hidden', () => {
    expect(
      mergeMap(
        sheet(
          [
            [1, 1, 'Title', 5],
            [2, 2, 'data'],
          ],
          merged,
        ),
      ).anchors.size,
    ).toBe(0);
  });
  it('stops at the edge of the sheet', () => {
    expect(mergeMap(sheet([[3, 3, 'x', 5]], merged)).anchors.size).toBe(0);
  });
});

describe('merging and unmerging', () => {
  const written = (plan) => plan.ops.find((o) => o.operation_type === 'set_styles').payload.styles[0].style;
  it('merges the selected block', () => {
    expect(written(mergePlan(sheet([[1, 1, 'Title']]), range([1], [1, 2, 3]), 1))).toEqual({ span: [1, 3] });
  });
  it('refuses when another selected cell holds something', () => {
    expect(mergePlan(sheet([[1, 2, 'data']]), range([1], [1, 2]), 1)).toMatchObject({ ok: false });
  });
  it('refuses to overlap an existing merge', () => {
    expect(mergePlan(sheet([[1, 1, 'T', 5]], merged), range([2], [2, 3]), 1)).toMatchObject({ ok: false });
  });
  it('unmerges when the selection is a merged cell', () => {
    const plan = mergePlan(sheet([[1, 1, 'T', 5]], merged), range([1], [1]), 1);
    expect(plan.ops.find((o) => o.operation_type === 'set_cells').payload.cells[0].style_id).toBe(null);
  });
  it('asks for more than one cell', () => {
    expect(mergePlan(sheet(), range([1], [1]), 1)).toMatchObject({ ok: false });
  });
});
