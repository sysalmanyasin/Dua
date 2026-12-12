// Import and export on the screen (feature 5, part 1). The rules are in domain/csv.js and docs/modules/workspace.design.md.
// Import makes a NEW sheet from a CSV file; export hands the person a CSV file. Nothing here changes existing cells.
import { toCsv } from '../../../shared/csv.js';
import { deleteSheetOp, suggestSheetName } from '../domain/sheetManage.js';
import { createSheetCalc } from '../domain/formulas/sheetCalc.js';
import {
  decodeBytes,
  exportFileName,
  exportTable,
  MAX_CSV_BYTES,
  planImportTyped,
  readRows,
  readTable,
  suggestImportName,
  summarizeTyped,
} from '../domain/csv.js';
import { liveSheets } from '../domain/spreadsheet.js';
import { readXlsx } from '../domain/xlsxRead.js';
import { buildXlsx, worksheetModel } from '../domain/xlsxWrite.js';
import { XLSX_MIME } from '../../../shared/xlsx.js';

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
    const file = await pick('.csv,.txt,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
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
    const wb0 = getWorkbook();
    const sheets = liveSheets(wb0);
    const nameFor = (stem) => (sheets.length > 0 ? suggestImportName(sheets, stem) : suggestSheetName(sheets));

    // What the file holds, as a list of choices (CSV: one; Excel: one per worksheet), each with typed rows read by the rules.
    let source;
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const book = await readXlsx(bytes);
      if (!book.ok) return notify(`${book.error} Nothing was imported.`);
      source = {
        kind: 'xlsx',
        first: book.first,
        choices: book.sheets.map((w) => ({
          label: `${w.name}${w.hidden ? ' (hidden)' : ''}`,
          typed: w.rows,
          summary: summarizeTyped(w.rows),
          formulas: w.formulas,
          noResult: w.noResult,
          suggestedName: nameFor(w.name),
        })),
      };
    } else {
      const decoded = decodeBytes(bytes);
      if (!decoded.ok) return notify(`${decoded.error} Nothing was imported.`);
      const table = readTable(decoded.text);
      if (table.error) return notify(table.error);
      source = { kind: 'csv', encoding: decoded.encoding, delimiter: table.delimiter, rows: table.rows, suggestedName: nameFor(file.name) };
    }

    const answer = await ask({
      file: { name: file.name, ...source },
      suggestedName: source.suggestedName ?? source.choices[source.first].suggestedName,
    });
    if (!answer) return;
    let typed;
    if (source.kind === 'xlsx') {
      const choice = source.choices[answer.sheetIndex ?? source.first];
      if (!choice || choice.typed.length === 0) return notify('That worksheet has nothing in it, so nothing was imported.');
      typed = choice.typed;
    } else {
      typed = readRows(source.rows, { dates: answer.dates });
    }
    const now = getWorkbook(); // the workbook may have been refreshed while the person was answering
    const plan = planImportTyped(now, typed, { name: answer.name, baseSeq: now.head_seq });
    if (!plan.ok) return notify(plan.error);
    const out = await runBatch(plan.ops);
    if (out.kind === 'applied') {
      selectSheet(plan.sheetId);
      const converted = source.kind === 'xlsx' ? source.choices[answer.sheetIndex ?? source.first].formulas : 0;
      const note =
        converted > 0
          ? ` ${fmt(converted)} ${converted === 1 ? 'formula was' : 'formulas were'} replaced by ${converted === 1 ? 'its result' : 'their results'}.`
          : '';
      notify(
        `Imported "${plan.name}": ${fmt(plan.summary.rows)} rows, ${fmt(plan.summary.cols)} columns.${note} Undo does not cover an import; delete the sheet from its tab menu to remove it.`,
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

  // scope: 'sheet' (A1 to the last filled cell) or 'selection'; format: 'csv' or 'xlsx'
  function download(scope, format = 'csv') {
    const sheet = getSheet();
    if (!sheet) return notify('There is no sheet to export.');
    const ctx = getContext();
    if (scope === 'selection' && !ctx) return notify('Select some cells first.');
    const options = { range: scope === 'selection' ? ctx.range : null, hidden: getHidden() };
    const calc = createSheetCalc(sheet);
    let out;
    let blob;
    if (format === 'xlsx') {
      out = worksheetModel(sheet, calc, options);
      if (out.ok) {
        out.rows = out.model.rows;
        out.cols = out.model.cols;
        blob = new Blob([buildXlsx(out.model)], { type: XLSX_MIME });
      }
    } else {
      out = exportTable(sheet, calc, options);
      if (out.ok) blob = new Blob([toCsv(out.table)], { type: 'text/csv;charset=utf-8' });
    }
    if (!out.ok) return notify(out.error);
    const name = exportFileName(getTitle(), sheet.name, format);
    save(name, blob);
    const left =
      out.left > 0
        ? ` ${fmt(out.left)} ${out.left === 1 ? 'row' : 'rows'} hidden by the filter ${out.left === 1 ? 'was' : 'were'} left out.`
        : '';
    const what =
      format === 'xlsx' ? '(values and formatting; formulas are saved as their results)' : '(values only: no formatting or formulas)';
    notify(`Saved ${name}: ${fmt(out.rows)} rows, ${fmt(out.cols)} columns ${what}.${left}`);
  }

  return { importFile, download };
}
