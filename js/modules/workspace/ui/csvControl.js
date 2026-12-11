// Import and export on the screen (feature 5, part 1). The rules are in domain/csv.js and docs/modules/workspace.design.md.
// Import makes a NEW sheet from a CSV file; export hands the person a CSV file. Nothing here changes existing cells.
import { toCsv } from '../../../shared/csv.js';
import { deleteSheetOp, suggestSheetName } from '../domain/sheetManage.js';
import { createSheetCalc } from '../domain/formulas/sheetCalc.js';
import { decodeBytes, exportFileName, exportTable, MAX_CSV_BYTES, planImport, readTable, suggestImportName } from '../domain/csv.js';
import { liveSheets } from '../domain/spreadsheet.js';

const fmt = (n) => n.toLocaleString('en-US');

// Hands the person a file. Nothing is sent anywhere.
export function saveBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// Asks the browser for a file; resolves the File, or null if the person backs out.
export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files && input.files[0] ? input.files[0] : null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

// deps: getWorkbook(), getTitle(), getSheet(), getContext() -> { sheet, range } | null, getHidden() -> Set | null,
//       runBatch(ops) -> { kind, message }, canEdit(), notify(text), ask(options) -> { name, dates } | null,
//       selectSheet(id), pick (optional, for tests), save (optional, for tests)
export function createCsvControl({
  getWorkbook,
  getTitle,
  getSheet,
  getContext,
  getHidden = () => null,
  runBatch,
  canEdit,
  notify,
  ask,
  selectSheet,
  pick = pickFile,
  save = saveBlob,
}) {
  async function importFile() {
    if (!canEdit()) return notify('You can view this workbook but not change it.');
    const file = await pick('.csv,.txt,text/csv,text/plain');
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) {
      return notify(`That file is ${(file.size / 1048576).toFixed(1)} MB. The most that can be imported is 5 MB, so nothing was imported.`);
    }
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return notify('That file could not be read.');
    }
    const decoded = decodeBytes(bytes);
    if (!decoded.ok) return notify(`${decoded.error} Nothing was imported.`);
    const table = readTable(decoded.text);
    if (table.error) return notify(table.error);
    const wb = getWorkbook();
    const sheets = liveSheets(wb);
    const answer = await ask({
      file: { name: file.name, encoding: decoded.encoding, delimiter: table.delimiter, rows: table.rows },
      suggestedName: sheets.length > 0 ? suggestImportName(sheets, file.name) : suggestSheetName(sheets),
    });
    if (!answer) return;
    const now = getWorkbook(); // the workbook may have been refreshed while the person was answering
    const plan = planImport(now, table.rows, { name: answer.name, dates: answer.dates, baseSeq: now.head_seq });
    if (!plan.ok) return notify(plan.error);
    const out = await runBatch(plan.ops);
    if (out.kind === 'applied') {
      selectSheet(plan.sheetId);
      notify(
        `Imported "${plan.name}": ${fmt(plan.summary.rows)} rows, ${fmt(plan.summary.cols)} columns. Undo does not cover an import; delete the sheet from its tab menu to remove it.`,
      );
      return;
    }
    if (out.kind === 'offline') return notify(out.message);
    if (out.kind === 'failed') return notify(`${out.message} Nothing was imported.`); // the very first step (making the sheet) was refused
    // A batch is not all-or-nothing: take away whatever part of the new sheet got in.
    const cleanup = await runBatch([deleteSheetOp(plan.sheetId)]);
    notify(
      cleanup.kind === 'applied'
        ? `${out.message} Nothing was imported.`
        : `${out.message} The import stopped part of the way: the sheet "${plan.name}" holds only part of the file. Delete it and try again.`,
    );
  }

  // scope: 'sheet' (A1 to the last filled cell) or 'selection'
  function download(scope) {
    const sheet = getSheet();
    if (!sheet) return notify('There is no sheet to export.');
    const ctx = getContext();
    if (scope === 'selection' && !ctx) return notify('Select some cells first.');
    const out = exportTable(sheet, createSheetCalc(sheet), { range: scope === 'selection' ? ctx.range : null, hidden: getHidden() });
    if (!out.ok) return notify(out.error);
    const name = exportFileName(getTitle(), sheet.name);
    save(name, new Blob([toCsv(out.table)], { type: 'text/csv;charset=utf-8' }));
    const left =
      out.left > 0
        ? ` ${fmt(out.left)} ${out.left === 1 ? 'row' : 'rows'} hidden by the filter ${out.left === 1 ? 'was' : 'were'} left out.`
        : '';
    notify(`Saved ${name}: ${fmt(out.rows)} rows, ${fmt(out.cols)} columns (values only: no formatting or formulas).${left}`);
  }

  return { importFile, download };
}
