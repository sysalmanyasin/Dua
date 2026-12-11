// Filter on the screen (feature 4, part 2). The rules are in domain/filter.js and docs/modules/workspace.design.md ("Filter").
// A filter is the person's own view: it lives in session storage, hides rows without changing data, and is never sent anywhere.
import { colLabel } from '../domain/spreadsheet.js';
import { createSheetCalc } from '../domain/formulas/sheetCalc.js';
import { currentRegion, looksLikeHeader } from '../domain/sort.js';
import {
  distinctValues,
  evaluateFilter,
  filterGuard,
  hasConditions,
  loadFilter,
  newFilter,
  saveFilter,
  summaryText,
  withCondition,
} from '../domain/filter.js';

// deps: bar (element for the "12 of 40 rows shown" line); getContext() -> { sheet, range } | null; workbookId; storage (session storage);
//       getSheet() -> the sheet on screen (or null);
//       ask(options) -> Promise<{ condition, header } | null>; notify(text); setView({ hiddenRows, columns }) tells the grid.
export function createFilterControl({ bar, getContext, getSheet, workbookId, storage, ask, notify, setView }) {
  let filter = null; // the filter of the sheet on screen
  let forSheet = null; // the sheet id it belongs to
  let hidden = new Set();

  const save = () => saveFilter(storage, workbookId, forSheet, filter);

  function drawBar(out) {
    bar.replaceChildren();
    if (!filter || !out || !out.active || !hasConditions(filter)) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const text = document.createElement('span');
    text.className = 'ws-filter-count-text';
    text.textContent = summaryText(out.shown, out.total);
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'btn btn-sm';
    clear.textContent = 'Clear';
    clear.setAttribute('aria-label', 'Clear the filter');
    clear.addEventListener('click', () => clearAll());
    bar.append(text, clear);
  }

  // Works out what is hidden for this sheet NOW. Called on every redraw of the sheet (my change, someone else's, an undo, another sheet).
  // Returns what the grid needs.
  function evaluate(sheet, calc) {
    if (!sheet) {
      filter = null;
      forSheet = null;
      hidden = new Set();
      drawBar(null);
      return { hiddenRows: null, columns: null };
    }
    if (forSheet !== sheet.id) {
      forSheet = sheet.id;
      filter = loadFilter(storage, workbookId, sheet.id);
    }
    if (!filter) {
      hidden = new Set();
      drawBar(null);
      return { hiddenRows: null, columns: null };
    }
    const out = evaluateFilter(sheet, filter, calc);
    if (!out.active) {
      filter = null;
      hidden = new Set();
      save();
      drawBar(null);
      notify(
        out.reason === 'column'
          ? 'The filter was removed because a column it used was deleted.'
          : 'The filter was removed because the rows it covered were deleted.',
      );
      return { hiddenRows: null, columns: null };
    }
    hidden = out.hidden;
    drawBar(out);
    return { hiddenRows: out.hidden, columns: new Set(Object.keys(filter.conditions).map(Number)) };
  }

  const columnName = (sheet, pos, block, header) => {
    const top = sheet.cells.get(`${sheet.row_order[block.r1]}:${sheet.col_order[pos]}`);
    const title = header && top && typeof top.value === 'string' && top.value.trim() !== '' ? ` (${top.value.trim().slice(0, 20)})` : '';
    return `column ${colLabel(pos)}${title}`;
  };

  // Opens the dialog for the column the cursor is in.
  async function open() {
    const ctx = getContext();
    if (!ctx) return notify('Select a cell in the column you want to filter first.');
    const { sheet, range } = ctx;
    const colPos = range.c1;
    const colId = sheet.col_order[colPos];
    let working = filter && forSheet === sheet.id ? filter : null;
    let block;
    let header;
    if (working) {
      block = { r1: sheet.row_order.indexOf(working.top), r2: sheet.row_order.indexOf(working.bottom) };
      header = working.header;
    } else {
      block = currentRegion(sheet, range.r1, colPos);
      header = looksLikeHeader(sheet, block);
      if (block.r2 - block.r1 < 1) return notify('Select a cell in a table of data (at least two rows) to filter it.');
      if (colPos < block.c1 || colPos > block.c2) return notify('Select a cell in the table you want to filter.');
      working = newFilter(sheet, block, header);
    }
    const calc = createSheetCalc(sheet);
    const list = distinctValues(sheet, working, colId, calc);
    const answer = await ask({
      columnName: columnName(sheet, colPos, block, header),
      list,
      current: working.conditions[String(colId)] ?? null,
      askHeader: !filter || forSheet !== sheet.id,
      header,
    });
    if (!answer) return;
    const next = withCondition({ ...working, header: answer.header }, colId, answer.condition);
    apply(next);
  }

  function apply(next) {
    filter = hasConditions(next) ? next : null;
    forSheet = getSheet()?.id ?? forSheet;
    if (!save() && filter) notify('The filter works, but it could not be kept if you leave this page.');
    refresh();
  }

  function refresh() {
    const sheet = getSheet();
    const view = evaluate(sheet, sheet ? createSheetCalc(sheet) : null);
    setView(view);
  }

  function clearAll() {
    if (!filter) return;
    apply(null);
    notify('Filter cleared. All rows are shown.');
  }

  return {
    evaluate,
    open,
    clear: clearAll,
    isOn: () => !!filter,
    // The Set of row ids the filter hides now (empty when there is no filter).
    hiddenRows: () => hidden,
    // Row ids from `ids` that the filter hides.
    hiddenAmong: (ids) => ids.filter((id) => hidden.has(id)),
    shown: (ids) => ids.filter((id) => !hidden.has(id)),
    // The one rule: nothing is written into a row you cannot see.
    guard(sheet, ops) {
      if (!filter) return { ok: true };
      const out = evaluateFilter(sheet, filter, createSheetCalc(sheet));
      return out.active ? filterGuard(sheet, filter, out.hidden, ops) : { ok: true };
    },
  };
}
