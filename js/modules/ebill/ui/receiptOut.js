// Where a receipt goes when the person presses Print. In the Windows app with a receipt printer ticked in the tray it goes straight to that
// printer (thermalPrint.js); everywhere else, and if the printer fails, it takes the normal browser print box (receiptPrint.js, whose
// slip layout is frozen and is not touched here). Every screen that prints calls these two functions.
import { buildReceipt } from '../domain/receipt.js';
import { toast } from '../../../shared/toast.js';
import { printReceipts as printWithDialog, receiptHtml } from './receiptPrint.js';
import { printThermal, thermalReady } from './thermalPrint.js';

let busy = false;

/**
 * Print one or more receipts (each on its own slip). Resolves when printing is finished or the print box closes.
 * @param {ReturnType<import('../domain/receipt.js').buildReceipt>[]} models
 */
export async function printReceipts(models) {
  if (busy || !models.length) return false;
  busy = true;
  try {
    if (await thermalReady()) {
      try {
        await printThermal(models, receiptHtml);
        return true;
      } catch (e) {
        toast(`The receipt printer did not print: ${typeof e === 'string' ? e : 'unknown problem'}. Using the print box instead.`, 'error');
      }
    }
  } finally {
    busy = false;
  }
  return printWithDialog(models);
}

/** Print N copies (1 to 5) of one invoice. Copies after the first are marked Duplicate. */
export function printCopies(data, settings, { type, copies = 1, reprint = false } = {}) {
  const n = Math.max(1, Math.min(5, Math.trunc(Number(copies)) || 1));
  return printReceipts(Array.from({ length: n }, (_, i) => buildReceipt(data, settings, { type, copy: i + 1, copies: n, reprint })));
}
