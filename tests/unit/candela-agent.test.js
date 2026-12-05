import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fakeDb, loadHandler } from '../helpers/edgeHarness.js';

const KEY = 'k'.repeat(40);
const ENV = { CANDELA_AGENT_KEY: KEY, SUPABASE_URL: 'https://p.supabase.co' };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// An export in the shape the PowerShell script writes (made-up values only).
const exportFile = (over = {}) => ({
  products: [
    { code: 'P-001', name: 'Test item A', stock: 12, unitPrice: 55.5, conversionFactor: 10, netQty30Days: 3, isTaxable: true },
    { code: 'P-002', name: 'Test item B', stock: 0, unitPrice: 10 },
    { code: 'P-003', name: '' }, // dropped: no name
  ],
  paymentSummaryLast4Days: [{ saleDay: '2026-12-04', cashSale: 100, cardSale: 50, creditSale: 5, totalSale: 155 }],
  creditByCustomerLast4Days: [{ saleDay: '2026-12-04', customerName: 'Test customer', creditAmount: 5, receiptCount: 1 }],
  strLast7Days: [{ strId: 9, strNumber: '9', direction: 'in', strDate: '2026-12-03' }],
  strLineItemsLast7Days: [
    { strId: 9, strItemId: 1, productCode: 'P-001', strQty: 4, dispatchQty: 4, receiveQty: null },
    { strId: 77, strItemId: 2, productCode: 'P-002' }, // dropped: header not in this batch
  ],
  ...over,
});

function send(handler, { file = exportFile(), gzip = true, key = KEY, headers = {}, raw } = {}) {
  const plain = raw ?? Buffer.from(JSON.stringify(file));
  const body = gzip ? zlib.gzipSync(plain) : plain;
  return handler(
    new Request('https://example.test/functions/v1/candela-agent', {
      method: 'POST',
      headers: {
        'x-agent-key': key,
        'x-content-hash': sha(plain),
        ...(gzip ? { 'x-body-encoding': 'gzip' } : {}),
        ...headers,
      },
      body,
    }),
  );
}

async function setup(cfg = {}) {
  const db = fakeDb(cfg);
  const handler = await loadHandler('candela-agent', { env: ENV, clients: { serviceClient: () => db } });
  return { db, handler };
}
const rpcs = (db, name) => db.calls.filter((c) => c.kind === 'rpc' && c.name === name);

describe('candela-agent: who may call', () => {
  it('refuses anything but POST', async () => {
    const { handler } = await setup();
    expect((await handler(new Request('https://example.test/', { method: 'GET' }))).status).toBe(405);
  });
  it('refuses a missing or wrong key and writes nothing', async () => {
    const { db, handler } = await setup();
    expect((await send(handler, { key: '' })).status).toBe(401);
    expect((await send(handler, { key: 'wrong' })).status).toBe(401);
    expect(db.calls).toHaveLength(0);
  });
  it('refuses to run when the secret is missing or short', async () => {
    const db = fakeDb();
    const handler = await loadHandler('candela-agent', { env: { CANDELA_AGENT_KEY: 'short' }, clients: { serviceClient: () => db } });
    expect((await send(handler)).status).toBe(500);
    expect(db.calls).toHaveLength(0);
  });
  it('needs the content hash header', async () => {
    const { handler } = await setup();
    const res = await handler(new Request('https://example.test/', { method: 'POST', headers: { 'x-agent-key': KEY }, body: '{}' }));
    expect(res.status).toBe(400);
  });
});

describe('candela-agent: probe', () => {
  const probe = (handler, hash) =>
    handler(
      new Request('https://example.test/', { method: 'POST', headers: { 'x-agent-key': KEY, 'x-content-hash': hash, 'x-probe': '1' } }),
    );
  it('records "checked" and applies nothing when the hash is the last one applied', async () => {
    const hash = 'a'.repeat(64);
    const { db, handler } = await setup({ single: { inventory_sync_state: { data: { content_hash: `agent:${hash}` }, error: null } } });
    const body = await (await probe(handler, hash)).json();
    expect(body.result).toBe('unchanged');
    expect(rpcs(db, 'inventory_note_unchanged')[0].args).toMatchObject({ p_content_hash: `agent:${hash}`, p_source: 'agent' });
    expect(rpcs(db, 'inventory_apply_sync_body')).toHaveLength(0);
  });
  it('says "changed" and writes nothing for a new hash (or a Dropbox hash from the other feed)', async () => {
    const { db, handler } = await setup({
      single: { inventory_sync_state: { data: { content_hash: 'dropbox-style-hash' }, error: null } },
    });
    expect((await (await probe(handler, 'b'.repeat(64))).json()).result).toBe('changed');
    expect(db.calls.filter((c) => c.kind === 'rpc')).toHaveLength(0);
  });
});

describe('candela-agent: upload', () => {
  it('applies a gzipped export through the same database call as the Dropbox feed', async () => {
    const { db, handler } = await setup({
      rpc: { inventory_apply_sync_body: { data: { count: 2, paymentSummaryCount: 1 }, error: null } },
    });
    const res = await send(handler);
    expect(res.status).toBe(200);
    expect((await res.json()).count).toBe(2);
    const [call] = rpcs(db, 'inventory_apply_sync_body');
    expect(call.args.meta).toMatchObject({ source: 'agent', triggered_by: null, force: false });
    expect(call.args.meta.content_hash).toMatch(/^agent:[0-9a-f]{64}$/);
    expect(call.args.products.map((p) => p.code)).toEqual(['P-001', 'P-002']);
    expect(call.args.products[0]).toMatchObject({ qty: 12, price: 55.5, conversion_factor: 10, pack_valid: true, is_taxable: true });
    expect(call.args.payment_summary).toHaveLength(1);
    expect(call.args.str_line_items.map((l) => l.str_item_id)).toEqual([1]);
  });
  it('also accepts a plain (not gzipped) body', async () => {
    const { db, handler } = await setup({ rpc: { inventory_apply_sync_body: { data: { count: 2 }, error: null } } });
    expect((await send(handler, { gzip: false })).status).toBe(200);
    expect(rpcs(db, 'inventory_apply_sync_body')).toHaveLength(1);
  });
  it('refuses a body whose hash does not match, and applies nothing', async () => {
    const { db, handler } = await setup();
    const res = await send(handler, { headers: { 'x-content-hash': 'c'.repeat(64) } });
    expect(res.status).toBe(400);
    expect(db.calls.filter((c) => c.kind === 'rpc')).toHaveLength(0);
  });
  it('refuses bytes that are not valid gzip', async () => {
    const { handler } = await setup();
    const res = await handler(
      new Request('https://example.test/', {
        method: 'POST',
        headers: { 'x-agent-key': KEY, 'x-content-hash': 'd'.repeat(64), 'x-body-encoding': 'gzip' },
        body: 'not gzip at all',
      }),
    );
    expect(res.status).toBe(400);
  });
  it('stops a decompression bomb (small upload, huge when opened)', async () => {
    const { db, handler } = await setup();
    const bomb = Buffer.alloc(20 * 1024 * 1024, 0x20); // 20 MB of spaces
    const res = await send(handler, { raw: bomb });
    expect(res.status).toBe(413);
    expect(db.calls.filter((c) => c.kind === 'rpc')).toHaveLength(0);
  });
  it('logs a failure and keeps the old data when the export has no products', async () => {
    const { db, handler } = await setup();
    const res = await send(handler, { file: exportFile({ products: [] }) });
    expect(res.status).toBe(422);
    expect(rpcs(db, 'inventory_apply_sync_body')).toHaveLength(0);
    expect(rpcs(db, 'inventory_log_sync_failure')[0].args).toMatchObject({ p_source: 'agent', p_triggered_by: null });
  });
  it('logs a failure when the database apply errors', async () => {
    const { db, handler } = await setup({ rpc: { inventory_apply_sync_body: { data: null, error: { message: 'boom' } } } });
    expect((await send(handler)).status).toBe(500);
    expect(rpcs(db, 'inventory_log_sync_failure')[0].args.p_error).toContain('boom');
  });
  it('answers 409 when another sync is running and 422 when the removal guard refuses', async () => {
    const busy = await setup({ rpc: { inventory_apply_sync_body: { data: { busy: true }, error: null } } });
    expect((await send(busy.handler)).status).toBe(409);
    const refused = await setup({
      rpc: { inventory_apply_sync_body: { data: { refused: true, wouldRemove: 900, active: 1000 }, error: null } },
    });
    const res = await send(refused.handler);
    expect(res.status).toBe(422);
    expect((await res.json()).refused).toBe(true);
    expect(rpcs(refused.db, 'inventory_apply_sync_body')[0].args.meta.force).toBe(false);
  });
});

describe('candela-agent: stays in step with the Dropbox feed', () => {
  // While both feeds exist they must reshape the export identically. Delete this test when Dropbox is retired (CLV-8).
  it('has the same buildPayload as sync-inventory-from-dropbox', () => {
    const read = (n) => fs.readFileSync(path.resolve('supabase/functions', n, 'index.ts'), 'utf8');
    const cut = (s) => s.slice(s.indexOf('function buildPayload('), s.indexOf('Deno.serve('));
    expect(cut(read('candela-agent'))).toBe(cut(read('sync-inventory-from-dropbox')));
  });
});
