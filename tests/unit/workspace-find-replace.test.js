// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { findMatches, replacePlan } from '../../js/modules/workspace/domain/findReplace.js';
import { createFindBar } from '../../js/modules/workspace/ui/findBar.js';

const sheet = () => ({
  id: 's',
  name: 'Sheet1',
  row_order: [1, 2, 3],
  col_order: [1, 2],
  cells: new Map(
    [
      [2, 1, 'Panadol', null],
      [1, 2, 'panadol syrup', null],
      [1, 1, 12, null],
      [3, 1, null, '=A1*2'],
    ].map(([r, c, value, formula]) => [`${r}:${c}`, { r, c, value, formula }]),
  ),
});
const at = (list) => list.map((m) => `${m.r}:${m.c}`);
const writes = (plan) => plan.ops.flatMap((o) => o.payload.cells.map((c) => [c.value, c.formula]));

describe('finding', () => {
  it('goes row by row and ignores capitals unless asked', () => {
    expect(at(findMatches(sheet(), 'panadol'))).toEqual(['1:2', '2:1']);
    expect(at(findMatches(sheet(), 'Panadol', { matchCase: true }))).toEqual(['2:1']);
    expect(at(findMatches(sheet(), 'panadol', { wholeCell: true }))).toEqual(['2:1']);
  });
  it('finds a formula by its text and by its result', () => {
    expect(at(findMatches(sheet(), 'a1*'))).toEqual(['3:1']);
    expect(at(findMatches(sheet(), '24'))).toEqual(['3:1']);
  });
});

describe('replacing', () => {
  it('replaces every occurrence and reads the result as typed input', () => {
    expect(writes(replacePlan(sheet(), 'panadol', 'Calpol', {}, 1))).toEqual([
      ['Calpol syrup', null],
      ['Calpol', null],
    ]);
    expect(writes(replacePlan(sheet(), '12', '15', { wholeCell: true }, 1))).toEqual([[15, null]]);
    expect(writes(replacePlan(sheet(), '*2', '*3', {}, 1))).toEqual([[null, '=A1*3']]);
  });
  it('takes $ in the new text literally', () => {
    expect(writes(replacePlan(sheet(), 'A1', '$A$1', {}, 1))).toEqual([[null, '=$A$1*2']]);
  });
  it('leaves a formula alone when the new text would break it', () => {
    const plan = replacePlan(sheet(), '*2', '*(', {}, 1);
    expect(plan).toMatchObject({ ok: false });
  });
  it('can be limited to one cell', () => {
    expect(replacePlan(sheet(), 'panadol', 'x', {}, 1, { r: 2, c: 1 }).changed).toBe(1);
  });
});

describe('the bar', () => {
  it('steps through matches and replaces through act', async () => {
    const host = document.createElement('div');
    const select = vi.fn();
    const act = vi.fn(async (build) => {
      build({ sheet: sheet(), baseSeq: 1 });
      return { kind: 'applied' };
    });
    const bar = createFindBar(host, { getSheet: sheet, select, act, canEdit: () => true });
    bar.open();
    const [find] = host.querySelectorAll('input');
    find.value = 'panadol';
    const button = (name) => host.querySelector(`[data-find="${name}"]`);
    button('next').click();
    button('next').click();
    button('next').click();
    expect(select.mock.calls.map((c) => c.join(':'))).toEqual(['1:2', '2:1', '1:2']);
    button('all').click();
    await vi.waitFor(() => expect(host.textContent).toContain('Replaced 2 cells.'));
  });
});
