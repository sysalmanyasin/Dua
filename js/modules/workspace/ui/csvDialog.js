// The "Import a CSV file" dialog: says what the file holds and what will happen to it, lets the person name the new sheet and choose
// how dates are read. Resolves { name, dates } or null if the person cancels. The rules are in domain/csv.js.
import { DATE_CHOICES, describeSummary, summarize } from '../domain/csv.js';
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

// file: { name, encoding, delimiter, rows }; suggestedName: the free name for the new sheet.
export function askImport({ file, suggestedName }) {
  return new Promise((resolve) => {
    let answer = null;
    const p = openPanel({ title: 'Import a CSV file', onClose: () => resolve(answer) });
    make('p', '', p.body, `${file.name}: it will be added as a NEW sheet. Nothing in your other sheets changes.`);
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

    const nameRow = make('label', 'ws-import-field', p.body);
    make('span', '', nameRow, 'Name of the new sheet');
    const name = make('input', '', nameRow);
    name.type = 'text';
    name.maxLength = 31;
    name.value = suggestedName;
    name.setAttribute('aria-label', 'Name of the new sheet');

    const dateRow = make('label', 'ws-import-field', p.body);
    make('span', '', dateRow, 'Dates in the file');
    const dates = make('select', '', dateRow);
    dates.setAttribute('aria-label', 'How to read dates');
    for (const choice of DATE_CHOICES) make('option', '', dates, DATE_WORDS[choice]).value = choice;
    dates.value = 'dmy';

    const sum = make('p', 'ws-import-summary', p.body);
    const redraw = () => {
      sum.textContent = describeSummary(summarize(file.rows, { dates: dates.value }));
    };
    dates.addEventListener('change', redraw);
    redraw();

    const msg = make('p', 'note-error', p.body);
    msg.hidden = true;
    msg.setAttribute('role', 'alert');
    const actions = make('div', 'actions', p.body);
    const cancel = make('button', 'btn', actions, 'Cancel');
    cancel.type = 'button';
    const ok = make('button', 'btn btn-primary', actions, 'Import');
    ok.type = 'button';
    cancel.addEventListener('click', () => p.close());
    ok.addEventListener('click', () => {
      answer = { name: name.value, dates: dates.value };
      p.close();
    });
    name.focus();
  });
}
