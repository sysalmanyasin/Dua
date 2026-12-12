// What goes on the printed page (feature 5, part 3). Pure: no DOM, no network. The rules are in docs/modules/workspace.design.md,
// "Print and PDF". The screen turns this model into a table with DOM calls only; nothing here touches the page.
import { describeCell, GRID } from './grid.js';
import { colLabel } from './spreadsheet.js';

export const PRINT_WIDTH = Object.freeze({ portrait: 718, landscape: 1047 }); // printable width of A4 with 10 mm margins, in px at 96 per inch
export const MAX_PRINT_CELLS = 100000;
export const MIN_FIT = 0.4;
export const ROW_LABEL_WIDTH = 44;

const TEXT_ALIGN = { 'flex-start': 'left', center: 'center', 'flex-end': 'right' };
const VERTICAL_ALIGN = { 'flex-start': 'top', center: 'middle', 'flex-end': 'bottom' };
const fmt = (n) => n.toLocaleString('en-US');

// "12 Dec 2026, 14:30" in Pakistan time.
export function printedAt(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}

const sizeOf = (map, id) => {
  const v = map && typeof map === 'object' ? map[String(id)] : undefined;
  return Number.isFinite(v) ? v : undefined;
};

// The rows and columns to print: the selection, or from A1 to the last filled cell; without what is hidden by hand or by a filter.
// -> { ok: true, rowIds, colIds, left } | { ok: false, error }. `left` counts the rows a filter left out.
export function printArea(sheet, { range = null, hidden = null } = {}) {
  let rowIds;
  let colIds;
  if (range) {
    rowIds = range.rowIds;
    colIds = range.colIds;
  } else {
    const rowAt = new Map(sheet.row_order.map((id, i) => [id, i]));
    const colAt = new Map(sheet.col_order.map((id, i) => [id, i]));
    let lastRow = -1;
    let lastCol = -1;
    for (const cell of sheet.cells.values()) {
      if (!rowAt.has(cell.r) || !colAt.has(cell.c)) continue;
      const filled = cell.value !== null || cell.formula !== null || cell.style_id !== null;
      if (!filled) continue;
      lastRow = Math.max(lastRow, rowAt.get(cell.r));
      lastCol = Math.max(lastCol, colAt.get(cell.c));
    }
    if (lastRow < 0) return { ok: false, error: 'This sheet has nothing in it to print.' };
    rowIds = sheet.row_order.slice(0, lastRow + 1);
    colIds = sheet.col_order.slice(0, lastCol + 1);
  }
  const shownRows = rowIds.filter((id) => sizeOf(sheet.row_sizes, id) !== 0);
  const kept = hidden ? shownRows.filter((id) => !hidden.has(id)) : shownRows;
  const cols = colIds.filter((id) => sizeOf(sheet.col_sizes, id) !== 0);
  if (kept.length === 0 || cols.length === 0) return { ok: false, error: 'Everything there is hidden, so there is nothing to print.' };
  const cells = kept.length * cols.length;
  if (cells > MAX_PRINT_CELLS) {
    return {
      ok: false,
      error: `That is ${fmt(cells)} cells (${fmt(kept.length)} rows by ${fmt(cols.length)} columns). Printing is limited to ${fmt(MAX_PRINT_CELLS)} cells at once: select part of the sheet and print that.`,
    };
  }
  return { ok: true, rowIds: kept, colIds: cols, left: shownRows.length - kept.length };
}

// The width of the printed table in px with nothing scaled.
export function naturalWidth(sheet, colIds, { labels = false } = {}) {
  return colIds.reduce((w, id) => w + (sizeOf(sheet.col_sizes, id) ?? GRID.colWidth), labels ? ROW_LABEL_WIDTH : 0);
}

// How much smaller the table must be to fit a printable width: 1 (no change) or less.
export const fitScale = (width, available) => (width <= available ? 1 : Math.round((available / width) * 1000) / 1000);

// The facts the dialog shows before anything is chosen. -> { ok: true, rows, cols, cells, width, fit: { portrait, landscape }, frozenRows }
export function measurePrint(sheet, options = {}) {
  const area = printArea(sheet, options);
  if (!area.ok) return area;
  const width = naturalWidth(sheet, area.colIds);
  const frozenIds = new Set(options.range ? [] : sheet.row_order.slice(0, sheet.frozen_rows ?? 0));
  return {
    ok: true,
    rows: area.rowIds.length,
    cols: area.colIds.length,
    cells: area.rowIds.length * area.colIds.length,
    width,
    fit: { portrait: fitScale(width, PRINT_WIDTH.portrait), landscape: fitScale(width, PRINT_WIDTH.landscape) },
    frozenRows: area.rowIds.filter((id) => frozenIds.has(id)).length,
  };
}

// What `fit` says in words for the dialog (empty when the table fits as it is).
export function fitWarning(scale) {
  if (scale >= 1) return '';
  const pct = Math.round(scale * 100);
  return scale < MIN_FIT
    ? `This is wide: fitted to the page it prints at ${pct}% size, which is hard to read. Try landscape, or print a selection.`
    : `Fitted to the page width it prints at ${pct}% size.`;
}

// The CSS of one cell as a table cell (the grid draws cells with flexbox; a table cell needs alignment properties instead).
function tableCss(css, wrap) {
  const out = {};
  for (const [k, v] of Object.entries(css)) {
    if (k === 'justifyContent') out.textAlign = TEXT_ALIGN[v] ?? 'left';
    else if (k === 'alignItems') out.verticalAlign = VERTICAL_ALIGN[v] ?? 'middle';
    else out[k] = v;
  }
  out.whiteSpace = wrap ? 'pre-wrap' : 'nowrap';
  if (!wrap) out.overflow = 'hidden';
  return out;
}

// options: { orientation: 'portrait' | 'landscape', fit, labels, gridlines, repeatFrozen, title }; context: { workbook, now }
// -> { ok: true, model } | { ok: false, error }
export function buildPrintModel(sheet, calc, { range = null, hidden = null, options = {}, context = {} } = {}) {
  const o = { orientation: 'portrait', fit: true, labels: false, gridlines: true, repeatFrozen: true, title: true, ...options };
  const area = printArea(sheet, { range, hidden });
  if (!area.ok) return area;
  const { rowIds, colIds } = area;
  const width = naturalWidth(sheet, colIds, { labels: o.labels });
  const available = PRINT_WIDTH[o.orientation] ?? PRINT_WIDTH.portrait;
  const scale = o.fit ? fitScale(width, available) : 1;
  const frozenIds = new Set(range ? [] : sheet.row_order.slice(0, sheet.frozen_rows ?? 0));
  let headerRows = 0;
  if (o.repeatFrozen) while (headerRows < rowIds.length && frozenIds.has(rowIds[headerRows])) headerRows += 1;
  const rowAt = new Map(sheet.row_order.map((id, i) => [id, i]));
  const colAt = new Map(sheet.col_order.map((id, i) => [id, i]));
  const rows = rowIds.map((rowId) => ({
    label: String(rowAt.get(rowId) + 1),
    height: sizeOf(sheet.row_sizes, rowId) ?? GRID.rowHeight,
    cells: colIds.map((colId) => {
      const d = describeCell(sheet, rowId, colId, calc);
      return { text: d.text, kind: d.kind, css: d.kind === 'empty' && Object.keys(d.css).length === 0 ? {} : tableCss(d.css, d.wrap) };
    }),
  }));
  return {
    ok: true,
    left: area.left,
    model: {
      orientation: o.orientation === 'landscape' ? 'landscape' : 'portrait',
      scale,
      tooSmall: scale < MIN_FIT,
      gridlines: o.gridlines === true,
      labels: o.labels === true,
      colLabels: colIds.map((id) => colLabel(colAt.get(id))),
      colWidths: colIds.map((id) => sizeOf(sheet.col_sizes, id) ?? GRID.colWidth),
      headerRows,
      rows,
      title: o.title
        ? {
            text: [context.workbook, sheet.name].filter(Boolean).join(' - '),
            printed: context.now ? `Printed ${printedAt(context.now)}` : '',
          }
        : null,
    },
  };
}
