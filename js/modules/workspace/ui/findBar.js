// The find and replace bar above the grid. It is not a dialog, so the grid stays visible while stepping through matches.
// deps: getSheet(); select(rowId, colId); act(build) -> Promise<{ kind, message }> (the toolbar's way of writing, so Undo and the
// filter guard apply); canEdit().
import { findMatches, replacePlan } from '../domain/findReplace.js';

const make = (tag, className, parent, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.append(node);
  return node;
};
const count = (n) => `${n.toLocaleString('en-US')} cell${n === 1 ? '' : 's'}`;

export function createFindBar(host, { getSheet, select, act, canEdit }) {
  const root = make('div', 'ws-find', host);
  root.hidden = true;
  root.setAttribute('role', 'search');
  let current = null; // the match shown: { r, c, row, col }

  const line = () => make('div', 'ws-find-line', root);
  const field = (parent, label) => {
    const input = make('input', 'ws-find-input', parent);
    input.type = 'text';
    input.placeholder = label;
    input.setAttribute('aria-label', label);
    return input;
  };
  const button = (parent, name, text) => {
    const b = make('button', 'btn btn-sm', parent, text);
    b.type = 'button';
    b.dataset.find = name;
    return b;
  };
  const check = (parent, text) => {
    const label = make('label', 'ws-find-check', parent);
    const box = make('input', '', label);
    box.type = 'checkbox';
    make('span', '', label, ` ${text}`);
    return box;
  };

  const first = line();
  const find = field(first, 'Find');
  button(first, 'previous', 'Previous');
  button(first, 'next', 'Next');
  button(first, 'close', 'Close');
  const second = line();
  const replace = field(second, 'Replace with');
  button(second, 'one', 'Replace');
  button(second, 'all', 'Replace all');
  const third = line();
  const matchCase = check(third, 'Match capitals');
  const wholeCell = check(third, 'Whole cell only');
  const status = make('span', 'ws-find-status', third);
  status.setAttribute('role', 'status');

  const options = () => ({ matchCase: matchCase.checked, wholeCell: wholeCell.checked });
  const after = (a, b) => a.row > b.row || (a.row === b.row && a.col > b.col);

  function step(back = false) {
    const sheet = getSheet();
    const list = sheet ? findMatches(sheet, find.value, options()) : [];
    if (list.length === 0) {
      current = null;
      status.textContent = find.value ? 'Not found on this sheet.' : '';
      return;
    }
    let next;
    if (!current) next = back ? list.at(-1) : list[0];
    else if (back) next = list.findLast((m) => after(current, m)) ?? list.at(-1);
    else next = list.find((m) => after(m, current)) ?? list[0];
    current = next;
    select(next.r, next.c);
    status.textContent = `${list.indexOf(next) + 1} of ${list.length}`;
  }

  async function replaceNow(all) {
    if (!canEdit()) return void (status.textContent = 'You can view this workbook but not change it.');
    if (!find.value) return;
    if (!all && !current) return step();
    let plan = null;
    const out = await act((ctx) => {
      plan = replacePlan(ctx.sheet, find.value, replace.value, options(), ctx.baseSeq, all ? null : current);
      return plan;
    });
    if (out.kind !== 'applied') status.textContent = out.message || plan?.error || '';
    else if (all) status.textContent = `Replaced ${count(plan.changed)}.${plan.skipped ? ` Skipped ${count(plan.skipped)}.` : ''}`;
    else step();
  }

  const close = () => {
    root.hidden = true;
  };
  root.addEventListener('click', (e) => {
    const name = e.target.closest('button[data-find]')?.dataset.find;
    if (name === 'next') step();
    else if (name === 'previous') step(true);
    else if (name === 'one') replaceNow(false);
    else if (name === 'all') replaceNow(true);
    else if (name === 'close') close();
  });
  root.addEventListener('input', (e) => {
    if (e.target !== replace) current = null;
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && e.target === find) step(e.shiftKey);
    else return;
    e.preventDefault();
  });

  return {
    open() {
      root.hidden = false;
      current = null;
      status.textContent = '';
      find.focus();
      find.select();
    },
    close,
  };
}
