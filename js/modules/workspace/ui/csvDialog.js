// The "Import a CSV or Excel file" dialog: says what the file holds and what will happen to it, lets the person name the new sheet and choose
// how dates are read (CSV) or which worksheet to take (Excel). Resolves { name, dates, sheetIndex } or null if the person cancels.
// The rules are in domain/csv.js and domain/xlsxRead.js.
import { DATE_CHOICES, describeSummary, summarizeTyped, readRows } from '../domain/csv.js';
import { openPanel } from './panel.js';

const make = (tag, className, parent, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  parent?.append(n);
  return n;
};

const DATE_WORDS = {
  dmy: 'Day / month / year (5/3/2026 is 5 March)',
  mdy: 'Month / day / year (5/3/2026 is 3 May)',
  text: 'Leave dates as text',
};

// file: CSV { name, kind: 'csv', encoding, delimiter, rows } or Excel { name, kind: 'xlsx', first, choices: [{ label, summary, formulas, noResult,
// suggestedName }] }; suggestedName: the free name for the new sheet.
export function askImport({ file, suggestedName }) {
  return new Promise((resolve) => {
    let answer = null;
    const xlsx = file.kind === 'xlsx';
    const p = openPanel({ title: xlsx ? 'Import an Excel file' : 'Import a CSV file', onClose: () => resolve(answer) });
    make('p', '', p.body, `${file.name}: it will be added as a NEW sheet. Nothing in your other sheets changes.`);
    if (xlsx) {
      make(
        'p',
        'muted',
        p.body,
        'Values and dates only. Formulas become their results; colours, widths, merged cells, notes and pictures are not imported.',
      );
    } else {
      const sep = { ',': 'commas', ';': 'semicolons', '\t': 'tabs', '|': 'bars' }[file.delimiter] ?? 'commas';
      make('p', 'muted', p.body, `Columns are separated by ${sep}.`);
      if (file.encoding === 'windows-1252') {
        make(
          'p',
          'note-error',
          p.body,
          'This file is not saved as UTF-8, so it was read as Windows-1252. Urdu text in it would not have survived; save it again from Excel as "CSV UTF-8" if it has Urdu.',
        );
      }
    }

    let which = null;
    if (xlsx && file.choices.length > 1) {
      const row = make('label', 'ws-import-field', p.body);
      make('span', '', row, 'Worksheet to import');
      which = make('select', '', row);
      which.setAttribute('aria-label', 'Worksheet to import');
      file.choices.forEach((c, i) => {
        const o = make('option', '', which, `${c.label} (${c.summary.rows} × ${c.summary.cols})`);
        o.value = String(i);
      });
      which.value = String(file.first);
    }
    const index = () => (xlsx ? (which ? Number(which.value) : file.first) : 0);

    const nameRow = make('label', 'ws-import-field', p.body);
    make('span', '', nameRow, 'Name of the new sheet');
    const name = make('input', '', nameRow);
    name.type = 'text';
    name.maxLength = 31;
    name.value = suggestedName;
    name.setAttribute('aria-label', 'Name of the new sheet');
    let edited = false;
    name.addEventListener('input', () => {
      edited = true;
    });

    let dates = null;
    if (!xlsx) {
      const dateRow = make('label', 'ws-import-field', p.body);
      make('span', '', dateRow, 'Dates in the file');
      dates = make('select', '', dateRow);
      dates.setAttribute('aria-label', 'How to read dates');
      for (const choice of DATE_CHOICES) make('option', '', dates, DATE_WORDS[choice]).value = choice;
      dates.value = 'dmy';
    }

    const sum = make('p', 'ws-import-summary', p.body);
    const redraw = () => {
      if (xlsx) {
        const c = file.choices[index()];
        const extra =
          c.formulas > 0
            ? `; ${c.formulas} ${c.formulas === 1 ? 'formula' : 'formulas'} replaced by results${c.noResult > 0 ? ` (${c.noResult} with no stored result left empty)` : ''}`
            : '';
        sum.textContent = `${describeSummary(c.summary)}${extra}`;
      } else {
        sum.textContent = describeSummary(summarizeTyped(readRows(file.rows, { dates: dates.value })));
      }
    };
    dates?.addEventListener('change', redraw);
    which?.addEventListener('change', () => {
      if (!edited) name.value = file.choices[index()].suggestedName;
      redraw();
    });
    redraw();

    const actions = make('div', 'actions', p.body);
    const cancel = make('button', 'btn', actions, 'Cancel');
    cancel.type = 'button';
    const ok = make('button', 'btn btn-primary', actions, 'Import');
    ok.type = 'button';
    cancel.addEventListener('click', () => p.close());
    ok.addEventListener('click', () => {
      answer = { name: name.value, dates: dates ? dates.value : 'dmy', sheetIndex: index() };
      p.close();
    });
    name.focus();
  });
}
