// Handler-level tests for the restore-drill Edge Function: who may start the restore test, what it asks GitHub for, and that the token
// is never returned. The Supabase clients and GitHub are fakes (tests/helpers/edgeHarness.js).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENV, fakeDb, loadHandler, post } from '../helpers/edgeHarness.js';

const BEARER = { authorization: 'Bearer user-jwt' };
const TOKEN = 'github_pat_TESTTOKEN_do_not_leak';

async function setup({ user = { id: 'owner-1' }, allowed = true, recent = 0, env = { ...ENV, GITHUB_DISPATCH_TOKEN: TOKEN } } = {}) {
  const db = fakeDb({ counts: () => recent });
  const caller = { auth: { getUser: vi.fn(async () => ({ data: { user } })) }, rpc: vi.fn(async () => ({ data: allowed })) };
  const handler = await loadHandler('restore-drill', { env, clients: { serviceClient: () => db, userClient: () => caller } });
  return { handler, db, caller };
}
const logs = (db) => db.calls.filter((c) => c.table === 'activity_log' && c.kind === 'insert');
const github = (status = 204) => {
  const fn = vi.fn(async () => new Response(status === 204 ? null : JSON.stringify({ message: 'secret detail' }), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
};
afterEach(() => vi.unstubAllGlobals());

describe('restore-drill: who may call it', () => {
  it('refuses a call without a bearer token, and a GET', async () => {
    const { handler, caller } = await setup();
    const fn = github();
    expect((await handler(post({}))).status).toBe(401);
    expect((await handler(new Request('https://x/fn', { method: 'GET' }))).status).toBe(405);
    expect(caller.rpc).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });
  it('refuses anyone without tools.view, an unclear answer, or an invalid token', async () => {
    for (const opts of [{ allowed: false }, { allowed: null }, { user: null }]) {
      const { handler, db } = await setup(opts);
      const fn = github();
      expect((await handler(post({}, BEARER))).status).toBe(403);
      expect(fn).not.toHaveBeenCalled();
      expect(logs(db)).toHaveLength(0);
    }
  });
  it('asks the database for tools.view specifically', async () => {
    const { handler, caller } = await setup();
    github();
    await handler(post({}, BEARER));
    expect(caller.rpc).toHaveBeenCalledWith('has_perm', { p_key: 'tools.view' });
  });
});

describe('restore-drill: starting the run', () => {
  it('asks GitHub to run the fixed workflow on main, with the token, and records who asked', async () => {
    const { handler, db } = await setup();
    const fn = github();
    const res = await handler(post({}, BEARER));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe('https://api.github.com/repos/sysalmanyasin/Dua/actions/workflows/restore-drill.yml/dispatches');
    expect(JSON.parse(init.body)).toEqual({ ref: 'main' });
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    // the cooldown must filter on activity_log's real time column, which is `at` (a wrong name fails silently and never blocks anything)
    const lookup = db.calls.find((c) => c.table === 'activity_log' && c.kind === 'select');
    expect(lookup.filters).toMatchObject({ action: 'ops.restore_drill_requested' });
    expect(Object.keys(lookup.filters)).toContain('at>=');
    expect(Object.keys(lookup.filters)).not.toContain('created_at>=');
    expect(logs(db)).toHaveLength(1);
    expect(logs(db)[0].payload).toMatchObject({ user_id: 'owner-1', action: 'ops.restore_drill_requested' });
  });
  it('ignores anything the caller sends: the workflow and branch are fixed', async () => {
    const { handler } = await setup();
    const fn = github();
    await handler(post({ workflow: 'evil.yml', ref: 'attacker-branch', repo: 'x/y' }, BEARER));
    expect(fn.mock.calls[0][0]).toContain('/sysalmanyasin/Dua/actions/workflows/restore-drill.yml/');
    expect(JSON.parse(fn.mock.calls[0][1].body)).toEqual({ ref: 'main' });
  });
  it('refuses a second start inside the cooldown, without calling GitHub', async () => {
    const { handler, db } = await setup({ recent: 1 });
    const fn = github();
    const res = await handler(post({}, BEARER));
    expect(res.status).toBe(429);
    expect(fn).not.toHaveBeenCalled();
    expect(logs(db)).toHaveLength(0);
  });
  it('says plainly when the token is not set up, and does not call GitHub', async () => {
    const { handler } = await setup({ env: { ...ENV } });
    const fn = github();
    const res = await handler(post({}, BEARER));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe('not_set_up');
    expect(fn).not.toHaveBeenCalled();
  });
  it('explains a refused token, a missing workflow, and an unreachable GitHub, never leaking the token or GitHub text', async () => {
    const cases = [
      [401, 'github_refused'],
      [403, 'github_refused'],
      [404, 'github_no_workflow'],
      [422, 'github_no_workflow'],
      [500, 'github_error'],
    ];
    for (const [status, code] of cases) {
      const { handler, db } = await setup();
      github(status);
      const res = await handler(post({}, BEARER));
      const text = await res.text();
      expect(res.status).toBe(502);
      expect(JSON.parse(text).error).toBe(code);
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain('secret detail');
      expect(logs(db)).toHaveLength(0); // a failed start does not lock out the retry
    }
    const { handler } = await setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    expect((await (await handler(post({}, BEARER))).json()).error).toBe('github_unreachable');
  });
});
