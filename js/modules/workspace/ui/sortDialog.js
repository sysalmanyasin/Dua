// The "Sort range" dialog: pick up to three columns to sort by, each A to Z or Z to A, and say whether the first row is a header.
// Resolves { header, keys: [{ col, dir }] } (col = the position of the column on the sheet), or null if the person cancels.
import { MAX_SORT_KEYS } from '../domain/sort.js';
import { openPanel } from './panel.js';

const make = (tag, className, parent, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  parent?.append(n);
  return n;
};

// columns: [{ pos, letter, title }] for the columns of the block (title = the text in its first row, or ''); header: the first guess;
// keys: the keys to start with.
export function askSort({ columns, header = false, keys }) {
  return new Promise((resolve) => {
    let answer = null;
    const p = openPanel({ title: 'Sort range', onClose: () => resolve(answer) });
    const headRow = make('label', 'ws-sort-header', p.body);
    const headBox = make('input', '', headRow);
    headBox.type = 'checkbox';
    headBox.checked = header;
    make('span', '', headRow, ' My data has a header row (the first row stays where it is)');

    // what each of the three lines holds: the column position (null = none) and the direction
    const chosen = Array.from({ length: MAX_SORT_KEYS }, (_, k) => ({
      col: keys[k]?.col ?? (k === 0 ? columns[0].pos : null),
      dir: keys[k]?.dir ?? 'asc',
    }));
    const lines = chosen.map((state, k) => {
      const row = make('div', 'ws-sort-key', p.body);
      make('span', 'ws-sort-key-label', row, k === 0 ? 'Sort by' : 'Then by');
      const col = make('select', '', row);
      col.setAttribute('aria-label', k === 0 ? 'Sort by column' : `Then by column ${k}`);
      const dir = make('select', '', row);
      dir.setAttribute('aria-label', k === 0 ? 'Order' : `Order for then-by ${k}`);
      for (const [v, t] of [
        ['asc', 'A to Z (smallest first)'],
        ['desc', 'Z to A (largest first)'],
      ]) {
        make('option', '', dir, t).value = v;
      }
      col.addEventListener('change', () => {
        state.col = col.value === '' ? null : Number(col.value);
        draw();
      });
      dir.addEventListener('change', () => (state.dir = dir.value));
      return { col, dir };
    });
    const nameOf = (c) => (headBox.checked && c.title ? `Column ${c.letter} (${c.title})` : `Column ${c.letter}`);
    function draw() {
      lines.forEach(({ col, dir }, k) => {
        col.replaceChildren();
        if (k > 0) make('option', '', col, '(none)').value = '';
        for (const c of columns) make('option', '', col, nameOf(c)).value = String(c.pos);
        col.value = chosen[k].col === null ? '' : String(chosen[k].col);
        dir.value = chosen[k].dir;
        dir.disabled = chosen[k].col === null;
      });
    }
    headBox.addEventListener('change', draw);
    draw();

    const msg = make('p', 'note-error', p.body);
    msg.hidden = true;
    msg.setAttribute('role', 'alert');
    const actions = make('div', 'actions', p.body);
    const cancel = make('button', 'btn', actions, 'Cancel');
    cancel.type = 'button';
    const ok = make('button', 'btn btn-primary', actions, 'Sort');
    ok.type = 'button';
    cancel.addEventListener('click', () => p.close());
    ok.addEventListener('click', () => {
      const picked = chosen.filter((c) => c.col !== null).map((c) => ({ col: c.col, dir: c.dir }));
      if (new Set(picked.map((c) => c.col)).size !== picked.length) {
        msg.textContent = 'Each column can be used once.';
        msg.hidden = false;
        return;
      }
      answer = { header: headBox.checked, keys: picked };
      p.close();
    });
    lines[0].col.focus();
  });
}
