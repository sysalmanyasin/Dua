// Handler tests for gateway-requests: only a device token gets in, and only well-formed claim/submit calls reach the database.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ENV, fakeDb, loadHandler } from '../helpers/edgeHarness.js';

const TOKEN = 'cd'.repeat(32);
const DEVICE = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';

async function setup(rpc = {}) {
  const db = fakeDb({ rpc: { gw_auth_device: { data: DEVICE, error: null }, ...rpc } });
  const handler = await loadHandler('gateway-requests', { env: ENV, clients: { serviceClient: () => db } });
  const call = async (body, token = TOKEN, method = 'POST') => {
    const res = await handler(
      new Request('https://example.test/functions/v1/gateway-requests', {
        method,
        headers: token ? { 'x-gateway-token': token } : {},
        body: method === 'POST' ? JSON.stringify(body) : undefined,
      }),
    );
    return { status: res.status, body: await res.json() };
  };
  const called = (name) => db.calls.filter((c) => c.name === name);
  return { call, called };
}

describe('gateway-requests', () => {
  it('refuses a missing, malformed or unknown token without touching the queue', async () => {
    const a = await setup();
    expect((await a.call({ action: 'claim' }, '')).status).toBe(401);
    expect((await a.call({ action: 'claim' }, 'x'.repeat(64))).status).toBe(401);
    const b = await setup({ gw_auth_device: { data: null, error: null } });
    expect((await b.call({ action: 'claim' })).status).toBe(401);
    expect([...a.called('gw_request_claim'), ...b.called('gw_request_claim')]).toEqual([]);
  });

  it('sends only the hash of the token to the database', async () => {
    const t = await setup();
    await t.call({ action: 'claim' });
    expect(t.called('gw_auth_device')[0].args).toEqual({ p_token_hash: createHash('sha256').update(TOKEN).digest('hex') });
  });

  it('claim returns the job, or null when there is none', async () => {
    const job = { id: ID, query_id: 'sales_range', params: {}, row_cap: 400, schema_version: 1 };
    const t = await setup({ gw_request_claim: { data: job, error: null } });
    expect((await t.call({ action: 'claim' })).body).toEqual({ job });
    expect(t.called('gw_request_claim')[0].args).toEqual({ p_device: DEVICE });
    const none = await setup();
    expect((await none.call({ action: 'claim' })).body).toEqual({ job: null });
  });

  it('submit passes rows with their time, or the error alone', async () => {
    const t = await setup({ gw_request_submit: { data: true, error: null } });
    const at = '2026-12-09T05:00:00Z';
    expect((await t.call({ action: 'submit', id: ID, rows: [{ a: 1 }], extracted_at_utc: at })).body).toEqual({ accepted: true });
    await t.call({ action: 'submit', id: ID, error: 'timeout', rows: [1] });
    const [ok, bad] = t.called('gw_request_submit').map((c) => c.args);
    expect(ok).toEqual({ p_device: DEVICE, p_id: ID, p_result: [{ a: 1 }], p_extracted_at: at, p_error: null });
    expect(bad).toEqual({ p_device: DEVICE, p_id: ID, p_result: null, p_extracted_at: null, p_error: 'timeout' });
  });

  it('refuses badly formed calls', async () => {
    const t = await setup();
    for (const body of [{}, { action: 'sql' }, { action: 'submit', id: 'x', rows: [] }, { action: 'submit', id: ID }]) {
      expect((await t.call(body)).status).toBe(422);
    }
    expect((await t.call(null, TOKEN, 'GET')).status).toBe(405);
    expect(t.called('gw_request_submit')).toEqual([]);
  });
});
