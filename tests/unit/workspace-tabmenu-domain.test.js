import { describe, expect, it } from 'vitest';
import { suggestCopyName } from '../../js/modules/workspace/domain/sheetManage.js';
import { LONG_PRESS_MS, movedTooFar, tabMenuItems } from '../../js/modules/workspace/domain/tabMenu.js';

const sheets = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `S${i}` }));

describe('tabMenuItems', () => {
  it('offers Rename, Duplicate, Move left, Move right and Delete to someone who can edit', () => {
    const items = tabMenuItems(sheets(3), 's1', { canEdit: true });
    expect(items.map((i) => i.act)).toEqual(['rename', 'duplicate', 'earlier', 'later', 'delete']);
    expect(items.every((i) => i.enabled)).toBe(true);
  });
  it('offers nothing to a viewer, or for a sheet that does not exist', () => {
    expect(tabMenuItems(sheets(3), 's1', { canEdit: false })).toEqual([]);
    expect(tabMenuItems(sheets(3), 'nope', { canEdit: true })).toEqual([]);
  });
  it('the first sheet cannot go left and the last cannot go right, with a reason', () => {
    const first = tabMenuItems(sheets(3), 's0', { canEdit: true }).find((i) => i.act === 'earlier');
    const last = tabMenuItems(sheets(3), 's2', { canEdit: true }).find((i) => i.act === 'later');
    expect(first).toMatchObject({ enabled: false });
    expect(first.reason).toContain('first');
    expect(last).toMatchObject({ enabled: false });
    expect(last.reason).toContain('last');
  });
  it('Duplicate is greyed out at 20 sheets, with the reason', () => {
    const dup = tabMenuItems(sheets(20), 's3', { canEdit: true }).find((i) => i.act === 'duplicate');
    expect(dup).toMatchObject({ enabled: false, reason: 'A workbook can have at most 20 sheets.' });
    expect(tabMenuItems(sheets(19), 's3', { canEdit: true }).find((i) => i.act === 'duplicate').enabled).toBe(true);
  });
  it('the only sheet cannot be deleted, in plain words', () => {
    const del = tabMenuItems(sheets(1), 's0', { canEdit: true }).find((i) => i.act === 'delete');
    expect(del.enabled).toBe(false);
    expect(del.reason).toBe('A workbook needs at least one sheet, so the last one cannot be deleted.');
  });
  it('unsaved text blocks Delete with its own reason', () => {
    const del = tabMenuItems(sheets(2), 's0', { canEdit: true, unsavedReason: 'Save first.' }).find((i) => i.act === 'delete');
    expect(del).toMatchObject({ enabled: false, reason: 'Save first.' });
  });
});

describe('long press', () => {
  it('is half a second, and a drift of more than 10 pixels is not a hold', () => {
    expect(LONG_PRESS_MS).toBe(500);
    expect(movedTooFar(3, 4)).toBe(false);
    expect(movedTooFar(10, 0)).toBe(false);
    expect(movedTooFar(8, 8)).toBe(true);
  });
});

describe('suggestCopyName', () => {
  const named = (...names) => names.map((name, i) => ({ id: `s${i}`, name }));
  it('offers "<name> copy", then "<name> copy 2", skipping names that are taken (ignoring capitals)', () => {
    expect(suggestCopyName(named('Stock'), 'Stock')).toBe('Stock copy');
    expect(suggestCopyName(named('Stock', 'STOCK COPY'), 'Stock')).toBe('Stock copy 2');
    expect(suggestCopyName(named('Stock', 'Stock copy', 'Stock copy 2'), 'Stock')).toBe('Stock copy 3');
  });
  it('keeps a long name within the 31 characters a sheet name may have', () => {
    const long = 'x'.repeat(31);
    const out = suggestCopyName(named(long), long);
    expect(out.length).toBeLessThanOrEqual(31);
    expect(out.endsWith(' copy')).toBe(true);
    expect(suggestCopyName(named(long, out), long).endsWith(' copy 2')).toBe(true);
    expect(suggestCopyName(named(long, out), long).length).toBeLessThanOrEqual(31);
  });
});
