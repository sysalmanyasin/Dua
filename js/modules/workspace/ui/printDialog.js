// The "Print or save as PDF" dialog: what to print and how. Resolves { scope, options } or null if the person cancels.
// The rules are in domain/printLayout.js and docs/modules/workspace.design.md ("Print and PDF").
import { fitWarning } from '../domain/printLayout.js';
import { openPanel } from './panel.js';

const make = (tag, className, parent, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  parent?.append(n);
  return n;
};

// facts: { sheet: measure | null, selection: measure | null, selectionText } (a measure is from measurePrint).
export function askPrint({ sheetName, sheet, selection, selectionText }) {
  return new Promise((resolve) => {
    let answer = null;
    const p = openPanel({ title: 'Print or save as PDF', onClose: () => resolve(answer) });
    make('p', 'muted', p.body, `${sheetName}. To get a PDF, choose "Save as PDF" in the print window that opens next.`);

    let scope = null;
    if (selection) {
      const row = make('label', 'ws-import-field', p.body);
      make('span', '', row, 'What to print');
      scope = make('select', '', row);
      scope.setAttribute('aria-label', 'What to print');
      make('option', '', scope, `The whole sheet (${sheet.rows} rows × ${sheet.cols} columns)`).value = 'sheet';
      make('option', '', scope, `Only the selected cells (${selectionText})`).value = 'selection';
    }
    const measure = () => (scope && scope.value === 'selection' ? selection : sheet);

    const oRow = make('label', 'ws-import-field', p.body);
    make('span', '', oRow, 'Page');
    const orientation = make('select', '', oRow);
    orientation.setAttribute('aria-label', 'Page orientation');
    make('option', '', orientation, 'Portrait').value = 'portrait';
    make('option', '', orientation, 'Landscape').value = 'landscape';

    const box = (text, checked) => {
      const line = make('label', 'ws-print-check', p.body);
      const input = make('input', '', line);
      input.type = 'checkbox';
      input.checked = checked;
      make('span', '', line, ` ${text}`);
      return input;
    };
    const fit = box('Make it fit the width of the page', true);
    const gridlines = box('Gridlines', true);
    const labels = box('Row numbers and column letters', false);
    const title = box('Title line with the date', true);
    const repeat = box('Repeat the frozen rows on every page', true);
    const repeatLine = repeat.parentElement;

    const note = make('p', 'muted ws-print-note', p.body);
    note.setAttribute('role', 'status');
    const redraw = () => {
      const m = measure();
      repeatLine.hidden = m.frozenRows === 0;
      note.textContent = fit.checked ? fitWarning(m.fit[orientation.value]) : 'Real size: a wide sheet continues on more pages.';
    };
    for (const el of [scope, orientation, fit]) el?.addEventListener('change', redraw);
    redraw();

    const actions = make('div', 'actions', p.body);
    const cancel = make('button', 'btn', actions, 'Cancel');
    cancel.type = 'button';
    const ok = make('button', 'btn btn-primary', actions, 'Print');
    ok.type = 'button';
    cancel.addEventListener('click', () => p.close());
    ok.addEventListener('click', () => {
      answer = {
        scope: scope ? scope.value : 'sheet',
        options: {
          orientation: orientation.value,
          fit: fit.checked,
          gridlines: gridlines.checked,
          labels: labels.checked,
          title: title.checked,
          repeatFrozen: repeat.checked,
        },
      };
      p.close();
    });
    ok.focus();
  });
}
