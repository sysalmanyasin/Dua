import { describe, expect, it, vi } from 'vitest';

// The real data layer and the real uploader, with the database client answering as the library does for an HTTP error.
let answer;
vi.mock('../../js/core/supabase.js', () => ({ db: () => ({ rpc: async () => answer }) }));
const api = await import('../../js/modules/ebill/data/api.js');
const { createSync } = await import('../../js/modules/ebill/data/sync.js');

function harness() {
  const rows = new Map([['a', { invoice_id: 'a', user_id: 'u1', status: 'pending', payload: {}, created_at: '1' }]]);
  const store = {
    allInvoices: async () => [...rows.values()].map((r) => ({ ...r })),
    patchInvoice: async (id, patch) => void rows.set(id, { ...rows.get(id), ...patch }),
    deleteInvoice: async () => {},
    allHeld: async () => [],
    kvGet: async () => null,
    kvSet: async () => {},
  };
  const sync = createSync({ store, api, userId: async () => 'u1', deviceId: 'd', online: () => true });
  return { sync, row: () => rows.get('a') };
}
const httpError = (status, message) => ({ data: null, error: { message }, status });

describe('uploading while the server is unavailable', () => {
  it.each([
    [502, '<html>Bad Gateway</html>'],
    [503, 'Could not query the database for the schema cache. Retrying.'],
    [504, ''],
    [429, 'Too many requests'],
    [408, ''],
  ])('keeps the invoice pending on %i, to be tried again', async (status, message) => {
    answer = httpError(status, message);
    const h = harness();
    await h.sync.syncNow();
    expect(h.row().status).toBe('pending');
  });

  it.each([
    [400, 'invalid input syntax'],
    [409, 'duplicate key value'],
    [500, 'internal error'],
  ])('still marks it failed on %i, which a retry would not get past', async (status, message) => {
    answer = httpError(status, message);
    const h = harness();
    await h.sync.syncNow();
    expect(h.row().status).toBe('failed');
  });
});
