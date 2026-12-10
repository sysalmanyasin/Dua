// What the menu on a sheet tab offers, and when. Pure: no DOM. The database is still the judge (workspace_apply_ops); this only
// lets the screen explain a "no" in plain words before sending anything.
import { canAddSheet, canDeleteSheet } from './sheetManage.js';

export const LONG_PRESS_MS = 500; // a finger held this long on a tab opens the menu
export const LONG_PRESS_SLOP = 10; // pixels a finger may drift and still count as holding

// Has the finger moved too far to be a hold?
export const movedTooFar = (dx, dy) => Math.hypot(dx, dy) > LONG_PRESS_SLOP;

// The menu for the tab `id`: [{ act, label, enabled, reason }]. `reason` says, in words, why an item is not available.
// Nobody who cannot edit gets a menu. `unsavedReason` is why the sheet cannot be deleted right now (typed text not saved), or ''.
export function tabMenuItems(sheets, id, { canEdit, unsavedReason = '' }) {
  const at = sheets.findIndex((s) => s.id === id);
  if (!canEdit || at < 0) return [];
  const del = canDeleteSheet(sheets);
  return [
    { act: 'rename', label: 'Rename', enabled: true, reason: '' },
    { act: 'duplicate', label: 'Duplicate', enabled: canAddSheet(sheets).ok, reason: canAddSheet(sheets).reason },
    { act: 'earlier', label: 'Move left', enabled: at > 0, reason: at > 0 ? '' : 'This is already the first sheet.' },
    {
      act: 'later',
      label: 'Move right',
      enabled: at < sheets.length - 1,
      reason: at < sheets.length - 1 ? '' : 'This is already the last sheet.',
    },
    {
      act: 'delete',
      label: 'Delete',
      enabled: del.ok && !unsavedReason,
      reason: del.ok ? unsavedReason : del.reason,
    },
  ];
}
