// Handler-level tests for the staff-login Edge Function (Audit 0, T2): lockout, IP limit, disabled/admin/expired accounts,
// generic errors, and what a successful sign-in changes. The Supabase clients are fakes (tests/helpers/edgeHarness.js).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ENV, fakeDb, loadHandler, post } from '../helpers/edgeHarness.js';

const GOOD = { username: 'ali.khan', pin: '4827' };
const SESSION = { access_token: 'at', refresh_token: 'rt', expires_in: 3600 };
const future = new Date(Date.now() + 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();

async function setup({
  locked = false,
  reserveError = null,
  profile = { user_id: 'u1', role_template: 'junior', disabled_at: null, expires_at: null },
  signIn,
} = {}) {
  const db = fakeDb({
    // The database does the counting under a lock (migration 1409); here it simply answers "reserved as attempt 101", "locked" or an error.
    rpc: { login_attempt_reserve: () => (reserveError ? { data: null, error: reserveError } : { data: locked ? null : 101, error: null }) },
    single: { profiles: () => ({ data: profile, error: null }) },
  });
  const signInWithPassword = vi.fn(signIn ?? (async () => ({ data: { session: SESSION }, error: null })));
  const handler = await loadHandler('staff-login', {
    env: ENV,
    clients: { serviceClient: () => db, anonClient: () => ({ auth: { signInWithPassword } }) },
  });
  return { handler, db, signInWithPassword };
}
const rpcs = (db, name) => db.calls.filter((c) => c.kind === 'rpc' && c.name === name);
// Nothing may write to login_attempts directly any more: every count goes through the two locked database functions.
const directWrites = (db) => db.calls.filter((c) => c.table === 'login_attempts');

describe('staff-login handler', () => {
  beforeEach(() => vi.resetModules());

  it('answers the CORS preflight and refuses other methods', async () => {
    const { handler } = await setup();
    const pre = await handler(new Request('https://x/fn', { method: 'OPTIONS', headers: { origin: ENV.ALLOWED_ORIGIN } }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Origin')).toBe(ENV.ALLOWED_ORIGIN);
    expect((await handler(new Request('https://x/fn', { method: 'GET' }))).status).toBe(405);
  });

  it('allows only the configured origin', async () => {
    const { handler } = await setup();
    const res = await handler(post(GOOD, { origin: 'https://evil.example' }));
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull(); // not even the text "null"
    const sandboxed = await handler(post(GOOD, { origin: 'null' }));
    expect(sandboxed.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it.each([
    ['a bad username', { username: 'A!', pin: '4827' }],
    ['a short PIN', { username: 'ali.khan', pin: '482' }],
    ['a non-numeric PIN', { username: 'ali.khan', pin: 'abcd' }],
    ['a 5-digit PIN', { username: 'ali.khan', pin: '48271' }],
    ['a PIN sent as a number', { username: 'ali.khan', pin: 4827 }],
    ['an empty body', {}],
  ])('rejects %s with the generic message and never signs in', async (_n, body) => {
    const { handler, signInWithPassword, db } = await setup();
    const res = await handler(post(body));
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Invalid username or PIN.');
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(rpcs(db, 'login_attempt_reserve')).toHaveLength(0);
    expect(directWrites(db)).toHaveLength(0);
  });

  it('rejects a body that is not JSON', async () => {
    const { handler } = await setup();
    expect((await handler(post('not json'))).status).toBe(400);
  });

  it('refuses an oversized body before reading it all: 400, no attempt counted, no PIN tried', async () => {
    const { handler, signInWithPassword, db } = await setup();
    const res = await handler(post({ ...GOOD, pad: 'x'.repeat(40 * 1024) }));
    expect(res.status).toBe(400);
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(rpcs(db, 'login_attempt_reserve')).toHaveLength(0);
  });
  it('still accepts a normal small body', async () => {
    const { handler } = await setup();
    expect((await handler(post(GOOD))).status).toBe(200);
  });

  it('an older 6-digit PIN still signs in (until the owner resets it), and its attempt is reserved and counted like any other', async () => {
    const { handler, db, signInWithPassword } = await setup();
    const res = await handler(post({ username: 'ali.khan', pin: '482719' }));
    expect(res.status).toBe(200);
    expect(rpcs(db, 'login_attempt_reserve')).toHaveLength(1);
    expect(signInWithPassword.mock.calls[0][0].password).toBe('482719'); // legacy: stored as typed; retiring it is the separate A2 change
  });

  it('reserves the attempt BEFORE it tries the PIN, with the 5 / 30 / 60-minute limits', async () => {
    const { handler, db, signInWithPassword } = await setup();
    signInWithPassword.mockImplementationOnce(async () => {
      expect(rpcs(db, 'login_attempt_reserve')).toHaveLength(1); // already counted when Auth is called
      return { data: { session: SESSION }, error: null };
    });
    expect((await handler(post(GOOD))).status).toBe(200);
    expect(rpcs(db, 'login_attempt_reserve')[0].args).toMatchObject({
      p_username: 'ali.khan',
      p_max_user: 5,
      p_max_ip: 30,
      p_window_min: 60,
    });
    expect(rpcs(db, 'login_attempt_reserve')[0].args.p_ip_hash).toMatch(/^[0-9a-f]{32}$/);
  });

  it('answers 429 when the database says locked, and does not even try the PIN', async () => {
    const { handler, signInWithPassword, db } = await setup({ locked: true });
    const res = await handler(post(GOOD));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toBe('locked');
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(rpcs(db, 'login_attempt_succeed')).toHaveLength(0);
  });

  it('fails closed when attempts cannot be counted: no PIN is tried', async () => {
    const { handler, signInWithPassword } = await setup({ reserveError: { message: 'db down' } });
    const res = await handler(post(GOOD));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain('db down');
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('a burst of parallel requests cannot outrun the limit (only 5 PINs are ever tried)', async () => {
    let reserved = 0;
    const db = fakeDb({
      // Stands in for the database: reservations are serialised by its lock, so the 6th and later are refused.
      rpc: {
        login_attempt_reserve: async () => {
          await new Promise((r) => setTimeout(r, 1)); // let the 40 requests interleave
          reserved += 1;
          return { data: reserved <= 5 ? reserved : null, error: null };
        },
      },
      single: { profiles: () => ({ data: { user_id: 'u1', role_template: 'junior', disabled_at: null, expires_at: null }, error: null }) },
    });
    const signInWithPassword = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5)); // Auth is slow; this is the window the old code left open
      return { data: { session: null }, error: { message: 'Invalid login' } };
    });
    const handler = await loadHandler('staff-login', {
      env: ENV,
      clients: { serviceClient: () => db, anonClient: () => ({ auth: { signInWithPassword } }) },
    });
    const answers = await Promise.all(Array.from({ length: 40 }, () => handler(post(GOOD))));
    expect(signInWithPassword).toHaveBeenCalledTimes(5);
    expect(answers.filter((r) => r.status === 401)).toHaveLength(5);
    expect(answers.filter((r) => r.status === 429)).toHaveLength(35);
  });

  it.each([
    ['unknown', null],
    ['disabled', { user_id: 'u', role_template: 'junior', disabled_at: past, expires_at: null }],
    ['expired', { user_id: 'u', role_template: 'junior', disabled_at: null, expires_at: past }],
    ['an admin (admins sign in with email, MFA)', { user_id: 'u', role_template: 'admin', disabled_at: null, expires_at: null }],
  ])('refuses %s accounts with the same generic answer; the reserved attempt stays a failure', async (_n, profile) => {
    const { handler, signInWithPassword, db } = await setup({ profile });
    const res = await handler(post(GOOD));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'invalid', message: 'Invalid username or PIN.' });
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(rpcs(db, 'login_attempt_reserve')).toHaveLength(1);
    expect(rpcs(db, 'login_attempt_succeed')).toHaveLength(0);
  });

  it('a wrong PIN and an unknown user cannot be told apart by the response', async () => {
    const wrong = await setup({ signIn: async () => ({ data: { session: null }, error: { message: 'Invalid login' } }) });
    const unknown = await setup({ profile: null });
    const a = await wrong.handler(post(GOOD));
    const b = await unknown.handler(post(GOOD));
    expect(a.status).toBe(b.status);
    expect(await a.json()).toEqual(await b.json());
  });

  it('counts a wrong PIN as a failure (the reservation) and never marks a success', async () => {
    const { handler, db } = await setup({ signIn: async () => ({ data: { session: null }, error: { message: 'x' } }) });
    expect((await handler(post(GOOD))).status).toBe(401);
    expect(rpcs(db, 'login_attempt_reserve')).toHaveLength(1);
    expect(rpcs(db, 'login_attempt_succeed')).toHaveLength(0);
    expect(directWrites(db)).toHaveLength(0);
  });

  it('a still-valid expiry date does not block sign-in', async () => {
    const { handler } = await setup({ profile: { user_id: 'u', role_template: 'senior', disabled_at: null, expires_at: future } });
    expect((await handler(post(GOOD))).status).toBe(200);
  });

  it('signs in with a derived password, never the PIN itself, and clears earlier failures', async () => {
    const { handler, db, signInWithPassword } = await setup();
    const res = await handler(post(GOOD));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SESSION);
    const arg = signInWithPassword.mock.calls[0][0];
    expect(arg.email).toBe('ali.khan@staff.dua.invalid');
    expect(arg.password).toMatch(/^[0-9a-f]{64}$/);
    expect(arg.password).not.toContain('4827');
    expect(rpcs(db, 'login_attempt_succeed')[0].args).toEqual({ p_id: 101, p_username: 'ali.khan' });
    expect(directWrites(db)).toHaveLength(0);
  });

  it('normalises the username (case, spaces)', async () => {
    const { handler, signInWithPassword } = await setup();
    await handler(post({ username: '  ALI.Khan ', pin: '4827' }));
    expect(signInWithPassword.mock.calls[0][0].email).toBe('ali.khan@staff.dua.invalid');
  });

  it('a missing or short PIN_PEPPER is a server error and returns no session', async () => {
    const db = fakeDb({
      single: { profiles: () => ({ data: { user_id: 'u', role_template: 'junior', disabled_at: null, expires_at: null }, error: null }) },
    });
    const signIn = vi.fn();
    const handler = await loadHandler('staff-login', {
      env: { ...ENV, PIN_PEPPER: 'short' },
      clients: { serviceClient: () => db, anonClient: () => ({ auth: { signInWithPassword: signIn } }) },
    });
    const res = await handler(post(GOOD));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/token|short/);
    expect(signIn).not.toHaveBeenCalled();
    expect(rpcs(db, 'login_attempt_reserve')).toHaveLength(0); // a set-up problem must not use up anyone's attempts
  });

  it('never caches the answer and never echoes the PIN', async () => {
    const { handler } = await setup();
    const res = await handler(post(GOOD));
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const bad = await (await setup({ profile: null })).handler(post(GOOD));
    expect(JSON.stringify(await bad.json())).not.toContain('4827');
  });
});

describe('staff-login: caller address', () => {
  const hashFor = async (headers) => {
    const db = fakeDb({ rpc: { login_attempt_reserve: { data: null, error: null } } });
    const handler = await loadHandler('staff-login', { env: ENV, clients: { serviceClient: () => db } });
    await handler(post({ username: 'ali.khan', pin: '4827' }, headers));
    return db.calls.find((c) => c.name === 'login_attempt_reserve').args.p_ip_hash;
  };

  it('uses the address header the platform sets', async () => {
    const one = await hashFor({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '10.0.0.1, 203.0.113.7' });
    const two = await hashFor({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '10.0.0.2, 203.0.113.7' });
    expect(one).toBe(two);
  });

  it('falls back to the forwarded list when that header is absent', async () => {
    const one = await hashFor({ 'x-forwarded-for': '203.0.113.7' });
    const two = await hashFor({ 'x-forwarded-for': '203.0.113.8' });
    expect(one).not.toBe(two);
  });
});
