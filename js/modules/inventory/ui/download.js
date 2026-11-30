// Hand a file to the person: build it in memory and let the browser save it. Nothing is sent anywhere.
import { todayPkt } from '../../../shared/format.js';
import { toCsv } from '../../../shared/csv.js';
import { toXlsx, XLSX_MIME } from '../../../shared/xlsx.js';

function save(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadCsv(filename, table) {
  save(filename, new Blob([toCsv(table)], { type: 'text/csv;charset=utf-8' }));
}

/** @param {Array<{ name: string, table: Array<Array<unknown>> }>} sheets */
export function downloadXlsx(filename, sheets) {
  save(filename, new Blob([toXlsx(sheets)], { type: XLSX_MIME }));
}

/** inventory-ledger-never-sold-2026-11-14.xlsx (the day is the Pakistan business day, not the UTC day) */
export const stampAs = (name, ext, now = new Date()) => `inventory-${name}-${todayPkt(now)}.${ext}`;

/** inventory-ledger-never-sold-2026-11-14.csv */
export const stamp = (name, now = new Date()) => stampAs(name, 'csv', now);
