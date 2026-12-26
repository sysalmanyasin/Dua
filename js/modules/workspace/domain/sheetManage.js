import { renameSheetRefs } from './formulas/rewrite.js';
import { otherSheetOps } from './toolbarOps.js';
// Sheet management rules (Phase 5, increment 6). Pure: no DOM, no network, no storage.
// The database is the judge (workspace_apply_ops: add_sheet, rename_sheet, delete_sheet, reorder_sheets) and the reference
// model mirrors it. These functions only let the screen say "no" early, in plain words, and build the operations.
import { buildOp, charLength, LIMITS } from './spreadsheet.js';
import { newId } from './documents.js';

export const MAX_SHEETS = LIMITS.sheets;
export const MAX_NAME = LIMITS.sheetName;

// PostgreSQL trim() removes spaces only, so the same is done here.
export const cleanSheetName = (raw) => (typeof raw === 'string' ? raw.replace(/^ +| +$/g, '') : '');

// Checks a name against the sheets that exist. `exceptId` is the sheet being renamed (it may keep its own name, even
// changing only the capital letters). Names are compared without regard to capitals, as the database does.
export function checkSheetName(raw, sheets, exceptId = null) {
  const name = cleanSheetName(raw);
  const length = charLength(name);
  if (length < 1) return { ok: false, reason: 'A sheet needs a name.' };
  if (length > MAX_NAME) return { ok: false, reason: `A sheet name can have at most ${MAX_NAME} characters.` };
  const clash = sheets.some((s) => s.id !== exceptId && s.name.toLowerCase() === name.toLowerCase());
  if (clash) return { ok: false, reason: 'Another sheet already has that name.' };
  return { ok: true, name };
}

// "Sheet2", "Sheet3"...: the first number above the count that is not taken.
export function suggestSheetName(sheets) {
  const taken = new Set(sheets.map((s) => s.name.toLowerCase()));
  for (let n = sheets.length + 1; n < sheets.length + 1000; n += 1) {
    if (!taken.has(`sheet${n}`)) return `Sheet${n}`;
  }
  return 'Sheet';
}

// The name offered for a copy: "Stock copy", then "Stock copy 2" ... kept to the 31 characters a name may have, and free.
export function suggestCopyName(sheets, name) {
  const taken = new Set(sheets.map((s) => s.name.toLowerCase()));
  for (let n = 1; n < 1000; n += 1) {
    const tail = n === 1 ? ' copy' : ` copy ${n}`;
    const candidate = `${[...name].slice(0, Math.max(MAX_NAME - tail.length, 1)).join('')}${tail}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return 'Copy';
}
export const duplicateSheetOp = (sourceId, name) =>
  buildOp('duplicate_sheet', { sheet_id: sourceId, new_id: newId(), name: cleanSheetName(name) });

export function canAddSheet(sheets) {
  return sheets.length >= MAX_SHEETS
    ? { ok: false, reason: `A workbook can have at most ${MAX_SHEETS} sheets.` }
    : { ok: true, reason: '' };
}

export function canDeleteSheet(sheets) {
  return sheets.length <= 1
    ? { ok: false, reason: 'A workbook needs at least one sheet, so the last one cannot be deleted.' }
    : { ok: true, reason: '' };
}

// The ids in their new order after moving `id` one place (direction -1 earlier, +1 later), or null at the edge or for an
// unknown id. `sheets` must already be in display order.
export function moveSheet(sheets, id, direction) {
  const order = sheets.map((s) => s.id);
  const at = order.indexOf(id);
  const to = at + direction;
  if (at < 0 || (direction !== -1 && direction !== 1) || to < 0 || to >= order.length) return null;
  [order[at], order[to]] = [order[to], order[at]];
  return order;
}

// ───────── operations ─────────
export const addSheetOp = (name) => buildOp('add_sheet', { sheet_id: newId(), name: cleanSheetName(name) });
export const renameSheetOp = (sheetId, name) => buildOp('rename_sheet', { sheet_id: sheetId, name: cleanSheetName(name) });
export const deleteSheetOp = (sheetId) => buildOp('delete_sheet', { sheet_id: sheetId });
export const reorderSheetsOp = (order) => buildOp('reorder_sheets', { order: [...order] });

// What the person is told when the database says no (it can, when someone else changed the workbook a moment ago).
const WHY = [
  [/at most 20 sheets/, 'A workbook can have at most 20 sheets.'],
  [/already exists/, 'Another sheet already has that name.'],
  [/at least one sheet/, 'A workbook needs at least one sheet, so the last one cannot be deleted.'],
  [/sheet not found/, 'That sheet no longer exists. Someone else may have deleted it.'],
  [/every sheet of the workbook/, 'The sheets changed while you were reordering them. The list was refreshed, so try again.'],
  [/1 to 31 characters/, `A sheet name must be 1 to ${MAX_NAME} characters.`],
];
export function sheetReason(reason) {
  const text = typeof reason === 'string' ? reason : '';
  const hit = WHY.find(([re]) => re.test(text));
  return hit ? hit[1] : 'The change was not accepted.';
}

// What a conflict answer means, in words. `conflicts` is the list the database returns.
export function conflictReason(conflicts) {
  const kind = Array.isArray(conflicts) ? conflicts[0]?.kind : undefined;
  if (kind === 'structure')
    return 'Rows or columns of this sheet were changed by someone else while you were working. The sheet was refreshed: please try again.';
  if (kind === 'target_deleted') return 'Some of those rows or columns were deleted by someone else.';
  if (kind === 'cell')
    return 'Someone else changed some of these cells at the same moment. The sheet was refreshed: check it and try again.';
  return 'The change was not accepted.';
}

// Reads what a sender.flush() returned for ONE operation. kind is:
//  'applied'  the change is in; refresh to see it
//  'failed'   the database said no (message says why); refresh anyway, the workbook may have changed
//  'offline'  not answered: the same change stays queued and is resent with the same id
//  'refused'  the whole call was refused and will never work (message); the caller takes the refused batch
//  'other'    the answer did not include this operation (another change was in the same batch)
export function readAnswer(flushed, operationId) {
  if (!flushed || flushed.status === 'idle') return { kind: 'other', message: '' };
  if (flushed.status === 'offline') {
    return { kind: 'offline', message: 'You seem to be offline. The change is waiting and has not been made yet.' };
  }
  if (flushed.status === 'refused') {
    return { kind: 'refused', message: flushed.error?.message ?? 'The change was not accepted.' };
  }
  const mine = (flushed.results ?? []).find((r) => r.operation.operation_id === operationId);
  if (!mine) return { kind: 'other', message: '' };
  const res = mine.result;
  const outcome = res.status === 'duplicate' ? (res.original_status ?? 'applied') : res.status;
  if (outcome === 'applied') return { kind: 'applied', message: '' };
  if (outcome === 'conflict') return { kind: 'failed', message: conflictReason(res.conflicts) };
  return { kind: 'failed', message: sheetReason(res.reason) };
}

// Reads what a sender.flush() returned for a BATCH of operations (one action of the toolbar: an insert and the formulas it
// rewrites, a format and the styles it needs). kind is applied, failed (nothing was done), partial (the first operation was
// done but a later one was not: the message says so), offline, refused or other, as for readAnswer.
export function readBatch(flushed, ops) {
  if (ops.length === 1) return readAnswer(flushed, ops[0].operation_id);
  if (!flushed || flushed.status === 'idle') return { kind: 'other', message: '' };
  if (flushed.status === 'offline' || flushed.status === 'refused') return readAnswer(flushed, ops[0].operation_id);
  const answers = ops.map((op) => (flushed.results ?? []).find((r) => r.operation.operation_id === op.operation_id)?.result);
  if (answers.some((a) => !a)) return { kind: 'other', message: '' };
  let firstFailure = -1;
  let message = '';
  let partialCells = false;
  answers.forEach((res, i) => {
    const outcome = res.status === 'duplicate' ? (res.original_status ?? 'applied') : res.status;
    if (outcome === 'applied') return;
    if (firstFailure < 0) {
      firstFailure = i;
      message = outcome === 'conflict' ? conflictReason(res.conflicts) : sheetReason(res.reason);
      partialCells = outcome === 'conflict' && (res.applied_cells ?? 0) > 0;
    }
  });
  if (firstFailure < 0) return { kind: 'applied', message: '' };
  if (firstFailure === 0 && !partialCells) return { kind: 'failed', message };
  return {
    kind: 'partial',
    message: `Part of the change was made, but not all of it. ${message} Check the cells and formulas that were affected.`,
  };
}

// Rename or delete a sheet together with the formulas on other sheets that name it, as one batch.
export function renameOps(sheets, sheetId, name, baseSeq) {
  const sheet = sheets.find((s) => s.id === sheetId);
  const op = renameSheetOp(sheetId, name);
  return [op, ...otherSheetOps(sheets, sheet, baseSeq, (text) => renameSheetRefs(text, sheet.name, op.payload.name))];
}
export function deleteOps(sheets, sheetId, baseSeq) {
  const sheet = sheets.find((s) => s.id === sheetId);
  return [deleteSheetOp(sheetId), ...otherSheetOps(sheets, sheet, baseSeq, (text) => renameSheetRefs(text, sheet.name, null))];
}
