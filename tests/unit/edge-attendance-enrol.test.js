// Handler-level tests for attendance-enrol (iPhone setup, migration 1406; Audit 0). Public endpoint (verify_jwt = false): its own checks are the
// only gate. The one-time code is hashed before it reaches the database, and every kind of "no" looks the same.
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { ENV, loadHandler, post } from '../helpers/edgeHarness.js';

const TOKEN = 'a1'.repeat(32);
const sha = (s) => createHash('sha256').update(s).digest('hex');

async function setup(impl = async () => ({ data: { first_name: 'Test' }, error: null })) {
  const rpc = vi.fn(impl);
  const handler = await loadHandler('attendance-enrol', { env: ENV, clients: { serviceClient: () => ({ rpc }) } });
  return { rpc, handler };
}

describe('attendance-enrol handler', () => {
  it('refuses GET and answers the preflight', async () => {
    const { handler } = await setup();
    expect((await handler(new Request('https://x/fn', { method: 'GET' }))).status).toBe(405);
    expect((await handler(new Request('https://x/fn', { method: 'OPTIONS', headers: { origin: ENV.ALLOWED_ORIGIN } }))).status).toBe(204);
  });

  it.each([
    ['a missing token', { action: 'peek' }],
    ['a short token', { action: 'peek', token: 'abcd' }],
    ['a 63-character token', { action: 'peek', token: 'a'.repeat(63) }],
    ['a 65-character token', { action: 'peek', token: 'a'.repeat(65) }],
    ['a non-hex token', { action: 'peek', token: 'z'.repeat(64) }],
    ['a token sent as a number', { action: 'peek', token: 12345 }],
    ['an unknown action', { action: 'wipe', token: TOKEN }],
    ['no action', { token: TOKEN }],
    ['a device name that is not text', { action: 'consume', token: TOKEN, device_name: 42 }],
  ])('refuses %s with 400 and never calls the database', async (_n, body) => {
    const { handler, rpc } = await setup();
    expect((await handler(post(body))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('peek sends only the hash of the code, accepts upper case, and returns what the database says', async () => {
    const { handler, rpc } = await setup();
    const res = await handler(post({ action: 'peek', token: TOKEN.toUpperCase() }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ first_name: 'Test' });
    expect(rpc).toHaveBeenCalledWith('app_ios_enrol_peek', { p_token_hash: sha(TOKEN) });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(TOKEN);
  });

  it('consume sends the hash and a cleaned device name, and returns the device id and secret as the database gave them', async () => {
    const secretAnswer = { device_id: 'd-1', secret: 'once-only-secret' };
    const { handler, rpc } = await setup(async () => ({ data: secretAnswer, error: null }));
    const res = await handler(post({ action: 'consume', token: TOKEN, device_name: '  Ali\u0007\u0000 iPhone\n 15  ' }));
    expect(await res.json()).toEqual(secretAnswer);
    expect(rpc).toHaveBeenCalledWith('app_ios_enrol_consume', { p_token_hash: sha(TOKEN), p_device_name: 'Ali   iPhone  15' });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain(TOKEN);
  });

  it('a device name is cut to 60 characters, and an empty, blank or missing one becomes null', async () => {
    let s = await setup();
    await s.handler(post({ action: 'consume', token: TOKEN, device_name: 'x'.repeat(200) }));
    expect(s.rpc.mock.calls[0][1].p_device_name).toHaveLength(60);
    for (const device_name of ['', '   ', null, undefined]) {
      s = await setup();
      await s.handler(post({ action: 'consume', token: TOKEN, device_name }));
      expect(s.rpc.mock.calls[0][1].p_device_name).toBeNull();
    }
  });

  it('a wrong, used, expired or cancelled code (no row) is 401 with one plain message', async () => {
    const { handler } = await setup(async () => ({ data: null, error: null }));
    for (const action of ['peek', 'consume']) {
      const res = await handler(post({ action, token: TOKEN }));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'code not valid' });
    }
  });

  it('a database error and a thrown error are plain 500s that leak nothing', async () => {
    let s = await setup(async () => ({ data: null, error: { message: 'internal detail', code: 'XX000' } }));
    let res = await s.handler(post({ action: 'peek', token: TOKEN }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('internal detail');
    s = await setup(async () => {
      throw new Error('boom');
    });
    res = await s.handler(post({ action: 'consume', token: TOKEN }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('boom');
  });
});
