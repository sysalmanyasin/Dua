// @vitest-environment jsdom
// The "Print or save as PDF" dialog with the real panel: what it shows and what it hands back.
import { afterEach, describe, expect, it } from 'vitest';
import { askPrint } from '../../js/modules/workspace/ui/printDialog.js';

const measure = (over = {}) => ({
  ok: true,
  rows: 40,
  cols: 6,
  cells: 240,
  width: 576,
  fit: { portrait: 1, landscape: 1 },
  frozenRows: 0,
  ...over,
});
const open = (facts = {}) => {
  const promise = askPrint({ sheetName: 'Stock', sheet: measure(), selection: null, selectionText: '', ...facts });
  return promise;
};
const panel = () => document.querySelector('.ws-panel');
const byLabel = (label) => panel().querySelector(`[aria-label="${label}"]`);
const button = (text) => [...panel().querySelectorAll('button')].find((b) => b.textContent === text);
const checks = () =>
  [...panel().querySelectorAll('.ws-print-check')].map((l) => [l.textContent.trim(), l.querySelector('input').checked, l.hidden]);
const note = () => panel().querySelector('.ws-print-note').textContent;

afterEach(() => {
  document.querySelectorAll('.ws-backdrop').forEach((n) => n.remove());
});

describe('the print dialog', () => {
  it('starts with the usual choices and hands them back on Print', async () => {
    const p = open();
    expect(panel().querySelector('h2').textContent).toBe('Print or save as PDF');
    expect(panel().textContent).toContain('choose "Save as PDF" in the print window');
    expect(checks()).toEqual([
      ['Make it fit the width of the page', true, false],
      ['Gridlines', true, false],
      ['Row numbers and column letters', false, false],
      ['Title line with the date', true, false],
      ['Repeat the frozen rows on every page', true, true], // hidden: this sheet has no frozen rows
    ]);
    expect(byLabel('What to print')).toBeNull(); // no selection to choose
    button('Print').click();
    expect(await p).toEqual({
      scope: 'sheet',
      options: { orientation: 'portrait', fit: true, gridlines: true, labels: false, title: true, repeatFrozen: true },
    });
    expect(panel()).toBeNull();
  });

  it('hands back what was changed', async () => {
    const p = open();
    byLabel('Page orientation').value = 'landscape';
    const boxes = [...panel().querySelectorAll('.ws-print-check input')];
    boxes[1].checked = false; // gridlines
    boxes[2].checked = true; // labels
    boxes[3].checked = false; // title
    button('Print').click();
    expect(await p).toEqual({
      scope: 'sheet',
      options: { orientation: 'landscape', fit: true, gridlines: false, labels: true, title: false, repeatFrozen: true },
    });
  });

  it('Cancel and Close print nothing', async () => {
    const a = open();
    button('Cancel').click();
    expect(await a).toBeNull();
    const b = open();
    button('Close').click();
    expect(await b).toBeNull();
  });

  it('says how small a wide sheet will print, for the orientation chosen, and what not fitting means', async () => {
    const p = open({ sheet: measure({ width: 2000, fit: { portrait: 0.359, landscape: 0.5235 } }) });
    expect(note()).toBe(
      'This is wide: fitted to the page it prints at 36% size, which is hard to read. Try landscape, or print a selection.',
    );
    const orientation = byLabel('Page orientation');
    orientation.value = 'landscape';
    orientation.dispatchEvent(new Event('change'));
    expect(note()).toBe('Fitted to the page width it prints at 52% size.');
    const fit = panel().querySelector('.ws-print-check input');
    fit.checked = false;
    fit.dispatchEvent(new Event('change'));
    expect(note()).toBe('Real size: a wide sheet continues on more pages.');
    fit.checked = true;
    fit.dispatchEvent(new Event('change'));
    expect(note()).toBe('Fitted to the page width it prints at 52% size.');
    button('Cancel').click();
    await p;
  });

  it('a sheet that already fits says nothing', async () => {
    const p = open();
    expect(note()).toBe('');
    button('Cancel').click();
    await p;
  });

  it('offers the selection, and its own measure drives the note and the frozen-rows choice', async () => {
    const p = open({
      sheet: measure({ frozenRows: 1, fit: { portrait: 0.5, landscape: 0.8 } }),
      selection: measure({ rows: 2, cols: 2, cells: 4, frozenRows: 0, fit: { portrait: 1, landscape: 1 } }),
      selectionText: '2 × 2',
    });
    const scope = byLabel('What to print');
    expect([...scope.options].map((o) => o.textContent)).toEqual([
      'The whole sheet (40 rows × 6 columns)',
      'Only the selected cells (2 × 2)',
    ]);
    expect(note()).toBe('Fitted to the page width it prints at 50% size.');
    expect(checks()[4]).toEqual(['Repeat the frozen rows on every page', true, false]); // this sheet has a frozen row
    scope.value = 'selection';
    scope.dispatchEvent(new Event('change'));
    expect(note()).toBe('');
    expect(checks()[4][2]).toBe(true); // a selection has none
    button('Print').click();
    expect((await p).scope).toBe('selection');
  });

  it('the frozen-rows choice can be turned off', async () => {
    const p = open({ sheet: measure({ frozenRows: 2 }) });
    panel().querySelectorAll('.ws-print-check input')[4].checked = false;
    button('Print').click();
    expect((await p).options.repeatFrozen).toBe(false);
  });
});
