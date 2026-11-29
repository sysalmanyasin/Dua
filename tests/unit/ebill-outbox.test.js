import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearOutboxRegistry, unsentSummary, discardAll } from '../../js/shared/outbox.js';

// Emergency Billing registers with the shell's sign-out guard: the signed-in person's PENDING invoices block signing out.
let userId = 'u1';
const rows = [];
vi.mock('../../js/modules/ebill/data/api.js', () => ({ currentUserId: async () => userId }));
vi.mock('../../js/modules/ebill/data/localDb.js', () => ({
  openLocalDb: async () => ({ durable: true, allInvoices: async () => rows.map((r) => ({ ...r })), deleteInvoice: vi.fn() }),
}));
const { default: register, pendingInvoices, HELP } = await import('../../js/modules/ebill/data/outbox.js');
const manifest = (await import('../../js/modules/ebill/manifest.js')).default;

const inv = (id, user_id, status) => ({ invoice_id: id, user_id, status });
beforeEach(() => {
  clearOutboxRegistry();
  rows.length = 0;
  userId = 'u1';
  register();
});

describe('Emergency Billing sign-out guard registration', () => {
  it('is declared by the module manifest, so the shell registers it before any page opens', () => {
    expect(typeof manifest.outbox).toBe('function');
  });
  it('counts only this person’s pending invoices: synced, refused and other people’s do not block', async () => {
    rows.push(
      inv('a', 'u1', 'pending'),
      inv('b', 'u1', 'pending'),
      inv('c', 'u1', 'synced'),
      inv('d', 'u1', 'failed'),
      inv('e', 'u2', 'pending'),
    );
    expect(await unsentSummary()).toEqual([{ id: 'ebill', label: 'invoices', count: 2, blocking: true, help: HELP }]);
  });
  it('says "invoice" for one', async () => {
    rows.push(inv('a', 'u1', 'pending'));
    expect((await unsentSummary())[0]).toMatchObject({ label: 'invoice', count: 1 });
  });
  it('reports nothing when there is no signed-in person or nothing is waiting', async () => {
    rows.push(inv('a', 'u1', 'pending'));
    userId = null;
    expect(await unsentSummary()).toEqual([]);
    userId = 'u1';
    rows.length = 0;
    expect(await unsentSummary()).toEqual([]);
    expect(await pendingInvoices({ allInvoices: async () => [inv('a', 'u1', 'pending')] }, '')).toBe(0);
  });
  it('tells the person where to send them from', () => {
    expect(HELP).toMatch(/History/);
    expect(HELP).toMatch(/Upload now/);
  });
  it('never deletes an invoice, even when everything else is discarded', async () => {
    rows.push(inv('a', 'u1', 'pending'));
    await discardAll();
    expect(rows).toHaveLength(1);
  });
});
