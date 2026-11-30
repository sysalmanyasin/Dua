import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callAdminFunction, callFunction } from '../../js/core/supabase.js';

const session = { access_token: 'test-token' };
beforeEach(() => {
  globalThis.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session } }) } }) };
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete globalThis.supabase;
});
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('callFunction (public Edge Functions)', () => {
  it('posts JSON with the publishable key and no user token', async () => {
    const fetchMock = vi.fn(async () => reply(200, { ok: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await callFunction('staff-login', { username: 'ali' });
    expect(r).toEqual({ ok: true, status: 200, body: { ok: 1 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/functions\/v1\/staff-login$/);
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"username":"ali"}');
    expect(Object.keys(init.headers).sort()).toEqual(['Content-Type', 'apikey']);
  });
  it('says there is no connection, with advice', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const r = await callFunction('staff-login', {});
    expect(r).toEqual({ ok: false, status: 0, body: { message: 'No connection. Check your internet and try again.' } });
  });
  it('turns a bare 401 into the sign-in-ended sentence', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => reply(401, {})),
    );
    const r = await callFunction('x', {});
    expect(r.ok).toBe(false);
    expect(r.body.message).toMatch(/sign in again/i);
  });
  it('keeps the server’s own message when it sends one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => reply(403, { message: 'Wrong PIN.' })),
    );
    expect((await callFunction('x', {})).body.message).toBe('Wrong PIN.');
  });
});

describe('callAdminFunction (signed-in owner)', () => {
  it('sends the signed-in token as a Bearer header, as well as the key', async () => {
    const fetchMock = vi.fn(async () => reply(200, {}));
    vi.stubGlobal('fetch', fetchMock);
    await callAdminFunction('admin-users', { action: 'list' });
    const { headers } = fetchMock.mock.calls[0][1];
    expect(headers.Authorization).toBe('Bearer test-token');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.apikey).toBeTruthy();
  });
  it('sends an empty Bearer when there is no session, and the server decides', async () => {
    globalThis.supabase = { createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) };
    // a new client is only built once per page, so call through a fresh module instance
    vi.resetModules();
    const { callAdminFunction: fresh } = await import('../../js/core/supabase.js');
    const fetchMock = vi.fn(async () => reply(401, {}));
    vi.stubGlobal('fetch', fetchMock);
    const r = await fresh('admin-users', {});
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer ');
    expect(r.body.message).toMatch(/sign in again/i);
  });
  it('uses the short no-connection message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await callAdminFunction('admin-users', {})).toEqual({ ok: false, status: 0, body: { message: 'No connection.' } });
  });
});
