// Emergency Billing's side of the shell's sign-out guard (js/shared/outbox.js). An invoice waiting on this device is a sale the
// server does not know about yet, so signing out is REFUSED while the signed-in person has any: there is no "discard" choice, and
// nothing is ever deleted here. (Invoices the server refused stay on the device for a manager; they do not block, because there
// is nothing the person could do to send them and the block would never end.)
import { registerOutbox } from '../../../shared/outbox.js';
import { currentUserId } from './api.js';
import { openLocalDb } from './localDb.js';

let opened = null;
// Kept once it is a real IndexedDB; a failed open falls back to memory and is tried again next time.
async function store() {
  if (opened) return opened;
  const s = await openLocalDb();
  if (s.durable) opened = s;
  return s;
}

/** How many of this person's invoices have not reached the server (status "pending"). Another person's wait for their own login. */
export async function pendingInvoices(s, userId) {
  if (!userId) return 0;
  return (await s.allInvoices()).filter((r) => r.user_id === userId && r.status === 'pending').length;
}

export const HELP = 'Connect to the internet, then open Emergency Billing › History and tap "Upload now".';

export default function register() {
  registerOutbox({
    id: 'ebill',
    label: 'invoice',
    plural: 'invoices',
    blocking: true,
    help: HELP,
    count: async () => pendingInvoices(await store(), await currentUserId()),
    discard: async () => {}, // never forget an invoice
  });
}
