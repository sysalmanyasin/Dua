// Print or save as PDF (feature 5, part 3). The page to print is built into its own block, the rest of the app is hidden while the
// browser prints (css/workspace.css, "@media print"), and the block is removed afterwards. Nothing is sent anywhere.
// Cell text goes in with textContent and looks with element.style (the CSP allows script-set styles); never innerHTML.
import { buildPrintModel, measurePrint } from '../domain/printLayout.js';
import { createSheetCalc } from '../domain/formulas/sheetCalc.js';

const el = (doc, tag, className, parent, text) => {
  const n = doc.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  parent?.append(n);
  return n;
};

// The printable block for a model from buildPrintModel.
export function renderPrint(model, doc = document) {
  const root = el(doc, 'div', `ws-print-root ws-print-${model.orientation}`);
  root.id = 'ws-print-root';
  if (model.title) {
    const head = el(doc, 'div', 'ws-print-title', root);
    el(doc, 'strong', '', head, model.title.text);
    if (model.title.printed) el(doc, 'span', 'ws-print-when', head, ` ${model.title.printed}`);
  }
  const table = el(doc, 'table', `ws-print-table${model.gridlines ? ' ws-print-grid' : ''}`, root);
  const total = model.colWidths.reduce((a, b) => a + b, 0) + (model.labels ? 44 : 0);
  table.style.width = `${total}px`;
  if (model.scale < 1) table.style.zoom = String(model.scale);
  const group = el(doc, 'colgroup', '', table);
  if (model.labels) el(doc, 'col', '', group).style.width = '44px';
  for (const w of model.colWidths) el(doc, 'col', '', group).style.width = `${w}px`;

  const thead = el(doc, 'thead', '', table);
  const tbody = el(doc, 'tbody', '', table);
  if (model.labels) {
    const tr = el(doc, 'tr', 'ws-print-letters', thead);
    el(doc, 'th', 'ws-print-corner', tr);
    for (const label of model.colLabels) el(doc, 'th', '', tr, label);
  }
  model.rows.forEach((row, i) => {
    const tr = el(doc, 'tr', '', i < model.headerRows ? thead : tbody);
    tr.style.height = `${row.height}px`;
    if (model.labels) el(doc, 'th', 'ws-print-rownum', tr, row.label);
    for (const cell of row.cells) {
      const td = el(doc, 'td', '', tr);
      if (cell.text !== '') {
        td.textContent = cell.text;
        td.dir = 'auto';
      }
      for (const [k, v] of Object.entries(cell.css)) td.style[k] = v;
    }
  });
  return root;
}

// deps: getSheet(), getContext() -> { sheet, range } | null, getHidden() -> Set | null, getTitle(), ask(facts) -> { scope, options } | null,
//       notify(text); doc, win, now (for tests)
export function createPrintControl({
  getSheet,
  getContext,
  getHidden = () => null,
  getTitle,
  ask,
  notify,
  doc = document,
  win = window,
  now = () => new Date(),
}) {
  async function open() {
    const sheet = getSheet();
    if (!sheet) return notify('There is no sheet to print.');
    const hidden = getHidden();
    const ctx = getContext();
    const range = ctx && ctx.range.count > 1 ? ctx.range : null;
    const whole = measurePrint(sheet, { hidden });
    if (!whole.ok) return notify(whole.error);
    const part = range ? measurePrint(sheet, { range, hidden }) : null;
    const answer = await ask({
      sheetName: sheet.name,
      sheet: whole,
      selection: part && part.ok ? part : null,
      selectionText: range ? `${range.rowIds.length} × ${range.colIds.length}` : '',
    });
    if (!answer) return;
    const out = buildPrintModel(sheet, createSheetCalc(sheet), {
      range: answer.scope === 'selection' && range ? range : null,
      hidden,
      options: answer.options,
      context: { workbook: getTitle(), now: now() },
    });
    if (!out.ok) return notify(out.error);
    doc.getElementById('ws-print-root')?.remove(); // a block left from an earlier print
    const root = renderPrint(out.model, doc);
    doc.body.append(root);
    doc.body.classList.add('ws-printing');
    const done = () => {
      doc.body.classList.remove('ws-printing');
      root.remove();
      win.removeEventListener('afterprint', done);
    };
    win.addEventListener('afterprint', done);
    if (out.left > 0)
      notify(`${out.left} ${out.left === 1 ? 'row' : 'rows'} hidden by the filter ${out.left === 1 ? 'is' : 'are'} not printed.`);
    win.print();
  }
  return { open };
}
