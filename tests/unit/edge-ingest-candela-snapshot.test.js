// Handler-level tests for ingest-candela-snapshot (Candela Gateway phase 1): who may post, what is read and refused, shadow versus live
// behaviour, and that the payload is the same one the Dropbox function builds from the same file. Supabase is a fake; nothing touches a network.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENV, loadHandler } from '../helpers/edgeHarness.js';
import { checkSnapshotEnvelope, ingestMode } from '../../supabase/functions/_shared/gateway.ts';

const TOKEN = 'ab'.repeat(32);
const TOKEN_HASH = createHash('sha256').update(TOKEN).digest('hex');
const DEVICE = '11111111-1111-4111-8111-111111111111';
const HOUR = 3600 * 1000;

const FILE = {
  products: [
    {
      code: 'A1',
      name: 'Test Syrup',
      stock: 12,
      unitPrice: 55.5,
      supplier: 'Sup A',
      conversionFactor: 10,
      isTaxable: true,
      lastSaleDate: '2026-12-07',
    },
    { code: 'A2', name: 'Test Tablet', stock: 3 },
    { code: 'A3', stock: 9 },
  ],
  paymentSummaryLast4Days: [{ saleDay: '2026-12-07', cashSale: 100, cardSale: 25, creditSale: 5, totalSale: 130 }, { saleDay: '' }],
  creditByCustomerLast4Days: [{ saleDay: '2026-12-07', customerName: 'Mr X', creditAmount: 5, receiptCount: 1 }],
  strLast7Days: [{ strId: 1, strNumber: 'S1', direction: 'in', strDate: '2026-12-06', receiveDate: '' }],
  strLineItemsLast7Days: [
    { strId: 1, strItemId: 10, productCode: 'A1', strQty: 2, dispatchQty: null },
    { strId: 99, strItemId: 11, productCode: 'A1', strQty: 2 },
  ],
};
const snapshot = (over = {}, file = FILE) => {
  const base = {
    source: 'candela-gateway',
    schema_version: 1,
    extracted_at_utc: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    completed: true,
    ...file,
  };
  base.row_counts = Object.fromEntries(
    ['products', 'paymentSummaryLast4Days', 'creditByCustomerLast4Days', 'strLast7Days', 'strLineItemsLast7Days'].map((k) => [
      k,
      (file[k] ?? []).length,
    ]),
  );
  return { ...base, ...over };
};

const request = (body, headers = {}, method = 'POST') =>
  new Request('https://example.test/functions/v1/ingest-candela-snapshot', {
    method,
    headers: { 'x-gateway-token': TOKEN, ...headers },
    body: method === 'POST' ? body : undefined,
  });
const sendJson = (doc, headers = {}) => request(typeof doc === 'string' ? doc : JSON.stringify(doc), headers);
const sendGzip = (doc, headers = {}) =>
  request(gzipSync(Buffer.from(typeof doc === 'string' ? doc : JSON.stringify(doc))), { 'content-encoding': 'gzip', ...headers });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function setup({ mode = 'shadow', auth = DEVICE, authError = null, impl = {}, unsetMode = false } = {}) {
  const env = { ...ENV, ...(unsetMode ? {} : { GATEWAY_INGEST_MODE: mode }) };
  const defaults = {
    gw_auth_device: async () => (authError ? { data: null, error: authError } : { data: auth, error: null }),
    gw_shadow_report_body: async () => ({
      data: { ok: true, report_id: 'rep-1', headline: { products: { gateway_rows: 2, live_rows: 2, only_in_gateway: 0 } } },
      error: null,
    }),
    inventory_apply_sync_body: async () => ({ data: { ok: true, result: 'synced' }, error: null }),
  };
  const rpc = vi.fn(async (name, args) => {
    const f = impl[name] ?? defaults[name];
    return f ? f(args) : { data: null, error: null };
  });
  const handler = await loadHandler('ingest-candela-snapshot', { env, clients: { serviceClient: () => ({ rpc }) } });
  return { handler, rpc };
}
const names = (rpc) => rpc.mock.calls.map((c) => c[0]);
const callOf = (rpc, name) => rpc.mock.calls.find((c) => c[0] === name)?.[1];

describe('who may post', () => {
  it('answers the preflight and refuses GET', async () => {
    const { handler, rpc } = await setup();
    expect((await handler(new Request('https://x/fn', { method: 'OPTIONS', headers: { origin: ENV.ALLOWED_ORIGIN } }))).status).toBe(204);
    expect((await handler(request(undefined, {}, 'GET'))).status).toBe(405);
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each([
    ['no token', undefined],
    ['an empty token', ''],
    ['a short token', 'ab'.repeat(10)],
    ['an upper-case token', TOKEN.toUpperCase()],
    ['a token that is not hex', 'zz'.repeat(32)],
    ['a token with a space', `${TOKEN.slice(0, 63)} `],
  ])('refuses %s with 401 before any database call', async (_n, token) => {
    const { handler, rpc } = await setup();
    const headers = token === undefined ? { 'x-gateway-token': '' } : { 'x-gateway-token': token };
    expect((await handler(sendJson(snapshot(), headers))).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('an unknown, disabled or revoked token (the database answers null) is 401 and nothing else runs', async () => {
    const { handler, rpc } = await setup({ auth: null });
    const res = await handler(sendJson(snapshot()));
    expect(res.status).toBe(401);
    expect(names(rpc)).toEqual(['gw_auth_device']);
  });
  it('asks the database with the hash of the token, never the token', async () => {
    const { handler, rpc } = await setup();
    await handler(sendJson(snapshot()));
    expect(callOf(rpc, 'gw_auth_device')).toEqual({ p_token_hash: TOKEN_HASH });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(TOKEN);
  });
  it('a database error while checking the token is a plain 500', async () => {
    const { handler, rpc } = await setup({ authError: { message: 'boom' } });
    const res = await handler(sendJson(snapshot()));
    expect(res.status).toBe(500);
    expect(names(rpc)).toEqual(['gw_auth_device']);
  });
  it('never echoes the token in any answer', async () => {
    const { handler } = await setup();
    for (const body of [snapshot(), '{bad', snapshot({ completed: false })]) {
      const res = await handler(sendJson(body));
      expect(await res.text()).not.toContain(TOKEN);
    }
  });
});

describe('mode is decided by the function secret, not by the client', () => {
  it.each([
    [undefined, 'shadow'],
    ['', 'shadow'],
    ['shadow', 'shadow'],
    [' LIVE ', 'live'],
    ['off', 'off'],
    ['banana', 'off'],
  ])('GATEWAY_INGEST_MODE %j means %s', (value, expected) => {
    expect(ingestMode(value)).toBe(expected);
  });
  it('an unset secret runs shadow mode', async () => {
    const { handler, rpc } = await setup({ unsetMode: true });
    const res = await handler(sendJson(snapshot()));
    expect((await res.json()).mode).toBe('shadow');
    expect(names(rpc)).not.toContain('inventory_apply_sync_body');
  });
  it.each(['off', 'banana'])('mode %s answers 503, does not read the body and writes nothing', async (mode) => {
    const { handler, rpc } = await setup({ mode });
    const res = await handler(sendJson(snapshot()));
    expect(res.status).toBe(503);
    expect(names(rpc)).toEqual(['gw_auth_device']);
  });
  it('a client cannot switch to live by adding fields to the snapshot or the headers', async () => {
    const { handler, rpc } = await setup({ mode: 'shadow' });
    await handler(
      sendJson(snapshot({ meta: { shadow: false, source: 'dropbox' }, mode: 'live', shadow: false }), { 'x-gateway-mode': 'live' }),
    );
    expect(names(rpc)).toEqual(['gw_auth_device', 'gw_shadow_report_body', 'gw_record_run']);
  });
});

describe('what is read and refused', () => {
  it('accepts gzip and plain JSON, and a gzip body whose header was already stripped', async () => {
    for (const make of [
      () => sendJson(snapshot()),
      () => sendGzip(snapshot()),
      () => request(gzipSync(Buffer.from(JSON.stringify(snapshot())))),
    ]) {
      const { handler } = await setup();
      expect((await handler(make())).status).toBe(200);
    }
  });
  it('a plain body that merely claims content-encoding gzip is still read as plain JSON', async () => {
    const { handler } = await setup();
    expect((await handler(sendJson(snapshot(), { 'content-encoding': 'gzip' }))).status).toBe(200);
  });
  it('refuses a body whose declared length is over the cap with 413 without reading it', async () => {
    const { handler, rpc } = await setup();
    const res = await handler(sendJson(snapshot(), { 'content-length': String(9 * 1024 * 1024) }));
    expect(res.status).toBe(413);
    expect(names(rpc)).not.toContain('gw_shadow_report_body');
  });
  it('refuses a streamed body over the compressed cap with 413', async () => {
    const { handler } = await setup();
    const big = Buffer.alloc(9 * 1024 * 1024, 'x');
    expect((await handler(request(big))).status).toBe(413);
  });
  it('refuses a gzip bomb (small on the wire, huge once unpacked) with 413', async () => {
    const { handler, rpc } = await setup();
    const bomb = gzipSync(Buffer.alloc(41 * 1024 * 1024, 0x20));
    expect(bomb.length).toBeLessThan(1024 * 1024);
    expect((await handler(request(bomb))).status).toBe(413);
    expect(names(rpc)).not.toContain('gw_shadow_report_body');
  });
  it('a corrupt gzip is 400, and so are invalid JSON and an empty body', async () => {
    const good = gzipSync(Buffer.from(JSON.stringify(snapshot())));
    const corrupt = Buffer.concat([good.subarray(0, 20), Buffer.alloc(30, 7), good.subarray(50)]);
    for (const req of [request(corrupt), sendJson('{not json'), request('')]) {
      const { handler } = await setup();
      expect((await handler(req)).status).toBe(400);
    }
  });
  it.each([
    ['an array', []],
    ['the wrong source', snapshot({ source: 'dropbox' })],
    ['an unknown schema version', snapshot({ schema_version: 2 })],
    ['a snapshot not marked completed', snapshot({ completed: false })],
    ['a snapshot with completed missing', snapshot({ completed: undefined })],
    ['a missing products array', snapshot({ products: undefined })],
    ['a missing strLast7Days array', snapshot({ strLast7Days: 'x' })],
    ['row_counts that do not match the rows', snapshot({ row_counts: { products: 3000 } })],
    ['row_counts that is not an object', snapshot({ row_counts: [1] })],
    ['an unreadable extracted_at_utc', snapshot({ extracted_at_utc: 'yesterday-ish' })],
  ])('refuses %s with 422 and records the failure', async (_n, doc) => {
    const { handler, rpc } = await setup();
    expect((await handler(sendJson(doc))).status).toBe(422);
    expect(names(rpc)).toEqual(['gw_auth_device', 'gw_record_run']);
    expect(callOf(rpc, 'gw_record_run')).toMatchObject({ p_ok: false, p_mode: 'shadow', p_device: DEVICE });
  });
  it.each([
    ['no products', { ...FILE, products: [] }],
    ['products without names', { ...FILE, products: [{ code: 'x', stock: 1 }] }],
  ])('refuses a snapshot with %s with 422', async (_n, file) => {
    const { handler, rpc } = await setup();
    expect((await handler(sendJson(snapshot({}, file)))).status).toBe(422);
    expect(names(rpc)).not.toContain('gw_shadow_report_body');
  });
});

describe('shadow mode', () => {
  it('compares and records, and never calls any live write function', async () => {
    const { handler, rpc } = await setup({ mode: 'shadow' });
    const res = await handler(sendGzip(snapshot()));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, mode: 'shadow', reportId: 'rep-1', headline: { products: { gateway_rows: 2 } } });
    expect(names(rpc)).toEqual(['gw_auth_device', 'gw_shadow_report_body', 'gw_record_run']);
    for (const live of ['inventory_apply_sync_body', 'inventory_apply_sync', 'inventory_log_sync_failure', 'inventory_note_unchanged']) {
      expect(names(rpc)).not.toContain(live);
    }
  });
  it('sends the device and extraction time in meta, and records the row counts', async () => {
    const doc = snapshot();
    const { handler, rpc } = await setup();
    await handler(sendJson(doc));
    expect(callOf(rpc, 'gw_shadow_report_body').meta).toEqual({
      device_id: DEVICE,
      extracted_at_utc: new Date(doc.extracted_at_utc).toISOString(),
      mode: 'shadow',
    });
    expect(callOf(rpc, 'gw_record_run')).toMatchObject({
      p_ok: true,
      p_mode: 'shadow',
      p_error: null,
      p_schema: 1,
      p_row_counts: { products: 3, paymentSummaryLast4Days: 2, creditByCustomerLast4Days: 1, strLast7Days: 1, strLineItemsLast7Days: 2 },
    });
  });
  it('accepts an old snapshot (freshness is only enforced in live mode)', async () => {
    const { handler } = await setup();
    const old = snapshot({ extracted_at_utc: new Date(Date.now() - 30 * HOUR).toISOString() });
    expect((await handler(sendJson(old))).status).toBe(200);
  });
  it('a database error is a plain 500, is recorded, and does not touch the sync log', async () => {
    const { handler, rpc } = await setup({ impl: { gw_shadow_report_body: async () => ({ data: null, error: { message: 'boom' } }) } });
    const res = await handler(sendJson(snapshot()));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/nothing was changed/);
    expect(names(rpc)).toEqual(['gw_auth_device', 'gw_shadow_report_body', 'gw_record_run']);
    expect(callOf(rpc, 'gw_record_run')).toMatchObject({ p_ok: false });
  });
  it('a failure to record the run does not change the answer', async () => {
    const { handler } = await setup({
      impl: {
        gw_record_run: async () => {
          throw new Error('down');
        },
      },
    });
    expect((await handler(sendJson(snapshot()))).status).toBe(200);
  });
});

describe('live mode', () => {
  it('applies the snapshot through the same single-parameter function the Dropbox sync uses, as source gateway, never forcing a removal', async () => {
    const { handler, rpc } = await setup({ mode: 'live' });
    const res = await handler(sendGzip(snapshot({ confirmRemoval: true, force: true })));
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toMatchObject({ ok: true, mode: 'live' });
    expect(Date.parse(out.syncedAt)).not.toBeNaN();
    expect(names(rpc)).toEqual(['gw_auth_device', 'inventory_apply_sync_body', 'gw_record_run']);
    expect(callOf(rpc, 'inventory_apply_sync_body').meta).toEqual({
      source: 'gateway',
      triggered_by: null,
      force: false,
      content_hash: null,
    });
    expect(callOf(rpc, 'gw_record_run')).toMatchObject({ p_ok: true, p_mode: 'live' });
  });
  it('refuses a stale, future-dated or undated snapshot (live only), logs it in the sync log, and applies nothing', async () => {
    for (const t of [new Date(Date.now() - 4 * HOUR).toISOString(), new Date(Date.now() + HOUR).toISOString(), undefined]) {
      const { handler, rpc } = await setup({ mode: 'live' });
      expect((await handler(sendJson(snapshot({ extracted_at_utc: t })))).status).toBe(422);
      expect(names(rpc)).not.toContain('inventory_apply_sync_body');
      expect(callOf(rpc, 'inventory_log_sync_failure')).toMatchObject({ p_source: 'gateway', p_triggered_by: null });
    }
  });
  it('an empty-products snapshot is 422 and logged as a gateway failure', async () => {
    const { handler, rpc } = await setup({ mode: 'live' });
    expect((await handler(sendJson(snapshot({}, { ...FILE, products: [] })))).status).toBe(422);
    expect(callOf(rpc, 'inventory_log_sync_failure').p_source).toBe('gateway');
    expect(names(rpc)).not.toContain('inventory_apply_sync_body');
  });
  it('answers 409 when another sync is running and 422 when the removal guard refuses', async () => {
    let s = await setup({ mode: 'live', impl: { inventory_apply_sync_body: async () => ({ data: { busy: true }, error: null }) } });
    expect((await s.handler(sendJson(snapshot()))).status).toBe(409);
    s = await setup({
      mode: 'live',
      impl: { inventory_apply_sync_body: async () => ({ data: { refused: true, wouldRemove: 30, active: 100 }, error: null }) },
    });
    const res = await s.handler(sendJson(snapshot()));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ refused: true, wouldRemove: 30, active: 100 });
    expect(callOf(s.rpc, 'gw_record_run')).toMatchObject({ p_ok: false });
  });
  it('a database error is a plain 500 and is logged as a gateway failure', async () => {
    const { handler, rpc } = await setup({
      mode: 'live',
      impl: { inventory_apply_sync_body: async () => ({ data: null, error: { message: 'boom' } }) },
    });
    const res = await handler(sendJson(snapshot()));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('Sync failed; previous data kept');
    expect(callOf(rpc, 'inventory_log_sync_failure')).toMatchObject({ p_source: 'gateway' });
  });
  it('retries once after a statement timeout, then succeeds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    let n = 0;
    const { handler, rpc } = await setup({
      mode: 'live',
      impl: {
        inventory_apply_sync_body: async () =>
          n++ === 0
            ? { data: null, error: { message: 'canceling statement due to statement timeout' } }
            : { data: { ok: true }, error: null },
      },
    });
    const pending = handler(sendJson(snapshot()));
    await vi.waitFor(() => expect(n).toBe(1));
    await vi.advanceTimersByTimeAsync(5000);
    expect((await pending).status).toBe(200);
    expect(names(rpc).filter((x) => x === 'inventory_apply_sync_body')).toHaveLength(2);
    expect(names(rpc)).not.toContain('inventory_log_sync_failure');
  });
});

describe('the payload is the one the Dropbox function builds', () => {
  const withoutMeta = (body) => Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'meta'));
  it('builds identical rows from the same file (parity with sync-inventory-from-dropbox)', async () => {
    // Dropbox side first: loading a handler replaces the Deno stub, so the two are run one after the other.
    vi.stubGlobal('fetch', async (url) => {
      if (String(url).includes('oauth2/token')) return Response.json({ access_token: 'tok' });
      if (String(url).includes('get_metadata')) return Response.json({ content_hash: 'h-new' });
      return Response.json(FILE);
    });
    const dbxRpc = vi.fn(async () => ({ data: { ok: true }, error: null }));
    const dbxDb = {
      rpc: dbxRpc,
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { content_hash: 'h-old' }, error: null }) }) }) }),
    };
    const dropbox = await loadHandler('sync-inventory-from-dropbox', {
      env: { ...ENV, INVENTORY_SYNC_SECRET: 's3cret-value', DROPBOX_APP_KEY: 'k', DROPBOX_APP_SECRET: 's', DROPBOX_REFRESH_TOKEN: 'sl.r' },
      clients: { serviceClient: () => dbxDb },
    });
    const dres = await dropbox(
      new Request('https://x/fn', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-sync-secret': 's3cret-value' },
        body: '{}',
      }),
    );
    expect(dres.status).toBe(200);
    const expected = withoutMeta(dbxRpc.mock.calls.find((c) => c[0] === 'inventory_apply_sync_body')[1]);
    expect(expected.products.length).toBeGreaterThan(0);

    for (const mode of ['shadow', 'live']) {
      const { handler, rpc } = await setup({ mode });
      expect((await handler(sendJson(snapshot()))).status).toBe(200);
      const sent = callOf(rpc, mode === 'live' ? 'inventory_apply_sync_body' : 'gw_shadow_report_body');
      expect(withoutMeta(sent)).toEqual(expected);
    }
  });
  it('maps the file the way the database expects: nameless products dropped, defaults applied, orphan line items and blank days dropped', async () => {
    const { handler, rpc } = await setup();
    await handler(sendJson(snapshot()));
    const body = callOf(rpc, 'gw_shadow_report_body');
    expect(body.products.map((p) => p.code)).toEqual(['A1', 'A2']);
    expect(body.products[0]).toMatchObject({
      qty: 12,
      price: 55.5,
      supplier: 'Sup A',
      conversion_factor: 10,
      pack_valid: true,
      is_taxable: true,
      last_sale_date: '2026-12-07',
    });
    expect(body.products[1]).toMatchObject({ company: 'Unassigned Manufacturer', conversion_factor: 1, pack_valid: false });
    expect(body.payment_summary).toHaveLength(1);
    expect(body.str_headers[0]).toMatchObject({ str_id: 1, direction: 'in', receive_date: null });
    expect(body.str_line_items.map((l) => l.str_item_id)).toEqual([10]);
    expect(body.str_line_items[0].dispatch_qty).toBeNull();
  });
});

describe('snapshot envelope checks (pure)', () => {
  const now = Date.parse('2026-12-07T09:00:00Z');
  const doc = (o = {}) => snapshot({ extracted_at_utc: '2026-12-07T08:55:00Z', ...o });
  it('accepts a good snapshot and reports the real row counts', () => {
    const r = checkSnapshotEnvelope(doc(), now, true);
    expect(r.ok).toBe(true);
    expect(r.envelope.rowCounts.products).toBe(3);
    expect(r.envelope.extractedAt).toBe('2026-12-07T08:55:00.000Z');
  });
  it('allows a missing row_counts and a missing time outside live mode', () => {
    expect(checkSnapshotEnvelope(doc({ row_counts: undefined, extracted_at_utc: undefined }), now, false).ok).toBe(true);
    expect(checkSnapshotEnvelope(doc({ extracted_at_utc: undefined }), now, true).ok).toBe(false);
  });
  it('enforces the age window only when asked', () => {
    const old = doc({ extracted_at_utc: '2026-12-07T05:00:00Z' });
    expect(checkSnapshotEnvelope(old, now, true).ok).toBe(false);
    expect(checkSnapshotEnvelope(old, now, false).ok).toBe(true);
    expect(checkSnapshotEnvelope(doc({ extracted_at_utc: '2026-12-07T09:09:00Z' }), now, true).ok).toBe(true);
    expect(checkSnapshotEnvelope(doc({ extracted_at_utc: '2026-12-07T09:11:00Z' }), now, true).ok).toBe(false);
  });
});
