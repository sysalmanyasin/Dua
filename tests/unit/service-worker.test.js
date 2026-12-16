import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildId,
  computeCritical,
  computeHashes,
  computePrecache,
  currentBuild,
  currentCritical,
  currentHashes,
  currentList,
} from '../../tools/sw-precache.mjs';
import { shellReady } from '../../js/modules/ebill/data/offline.js';

const ROOT = resolve(import.meta.dirname, '../..');
const SW = readFileSync(resolve(ROOT, 'sw.js'), 'utf8');
const BASE = 'https://dua.test/';
// The cache name contains the build, so read both from the worker instead of repeating them here.
const BUILD = currentBuild(SW);
const CACHE = `dua-shell-${BUILD}`;
const RUNTIME = `${CACHE}-rt`;
const PRECACHE = currentHashes(SW);
const CRITICAL = currentCritical(SW);

describe('service worker file list', () => {
  const list = currentList(SW);
  it('the committed template carries no generated file list, so pull requests can never conflict on it', () => {
    const template = readFileSync(resolve(ROOT, 'sw.template.js'), 'utf8');
    expect(currentList(template)).toEqual([]);
    expect(currentCritical(template)).toEqual([]);
    expect(readFileSync(resolve(ROOT, '.gitignore'), 'utf8')).toMatch(/^\/sw\.js$/m);
  });
  it('is up to date: the built sw.js matches the app files (the test setup builds it; run `node tools/sw-precache.mjs` to rebuild by hand)', () => {
    expect(list).toEqual(computePrecache(ROOT));
    expect(PRECACHE).toEqual(computeHashes(list, ROOT));
    expect(CRITICAL).toEqual(computeCritical(ROOT));
    expect(BUILD).toBe(buildId(PRECACHE));
  });
  it('lists every file Emergency Billing needs to open and run offline', () => {
    for (const f of [
      'index.html',
      'js/core/app.js',
      'js/core/offlineContext.js',
      'js/modules/index.js',
      'js/modules/ebill/manifest.js',
      'js/modules/ebill/ui/pos.js',
      'js/modules/ebill/ui/productHelp.js',
      'js/modules/ebill/data/localDb.js',
      'js/modules/ebill/data/sync.js',
      'js/modules/ebill/data/offlineKit.js',
      'js/modules/ebill/data/localPin.js',
      'js/modules/ebill/domain/offline.js',
      'js/modules/inventory/data/local.js',
      'css/ebill.css',
      'vendor/supabase-js-2.45.4.umd.js',
      'assets/icon.svg',
    ]) {
      expect(list, f).toContain(f);
      expect(CRITICAL, `${f} must be installed before the update is accepted`).toContain(f);
    }
    expect(list.some((f) => f.startsWith('vendor/fonts/'))).toBe(true);
  });
  it('treats the shell, the first screen and Emergency Billing as critical, and leaves fonts and other screens to follow', () => {
    for (const f of ['index.html', 'manifest.webmanifest', 'js/core/app.js', 'js/modules/home/ui/page.js', 'js/modules/ebill/ui/pos.js'])
      expect(CRITICAL, f).toContain(f);
    expect(CRITICAL.some((f) => f.startsWith('vendor/fonts/'))).toBe(false);
    expect(CRITICAL.length).toBeLessThan(list.length);
    for (const f of CRITICAL) expect(list, f).toContain(f);
  });
  it('lists only files that exist, never the worker itself', () => {
    for (const f of list) expect(existsSync(resolve(ROOT, f)), f).toBe(true);
    expect(list).not.toContain('sw.js');
  });
  it('gives every file a fingerprint, and the build changes when one file does', () => {
    for (const f of list) expect(PRECACHE[f], f).toMatch(/^[0-9a-f]{10}$/);
    const first = list[0];
    expect(buildId({ ...PRECACHE, [first]: 'changed000' })).not.toBe(BUILD);
  });
});

// ── run sw.js against a fake browser ──
function load({ files = {}, net } = {}) {
  const handlers = {};
  const stores = new Map();
  const keyOf = (r, ignoreSearch) => {
    const u = new URL(typeof r === 'string' ? r : r.url, BASE);
    if (ignoreSearch) u.search = '';
    return u.href;
  };
  const cacheObj = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (r, o = {}) => {
        const k = keyOf(r, o.ignoreSearch);
        for (const [mk, v] of m) if (keyOf(mk, o.ignoreSearch) === k) return v.clone();
        return undefined;
      },
      put: async (r, res) => {
        m.set(keyOf(r), res);
      },
    };
  };
  const caches = {
    open: async (n) => cacheObj(n),
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
  };
  const fetched = [];
  let inFlight = 0;
  let peak = 0;
  const fetch = vi.fn(async (r) => {
    fetched.push(typeof r === 'string' ? r : r.url);
    inFlight++;
    peak = Math.max(peak, inFlight);
    try {
      await Promise.resolve();
      return await net(typeof r === 'string' ? r : r);
    } finally {
      inFlight--;
    }
  });
  class Req {
    constructor(p, init = {}) {
      this.url = new URL(p, BASE).href;
      this.method = init.method || 'GET';
      this.mode = init.mode || 'cors';
      this.cache = init.cache;
    }
  }
  const self = {
    location: { origin: 'https://dua.test' },
    addEventListener: (t, f) => (handlers[t] = f),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
    registration: { update: vi.fn(async () => {}) },
  };
  new Function('self', 'caches', 'fetch', 'Request', 'URL', 'setTimeout', 'Promise', SW)(
    self,
    caches,
    fetch,
    Req,
    URL,
    setTimeout,
    Promise,
  );
  for (const [path, body] of Object.entries(files))
    stores.set(CACHE, (stores.get(CACHE) ?? new Map()).set(new URL(path, BASE).href, new Response(body)));
  const event = (extra) => ({
    waits: [],
    waitUntil(p) {
      this.waits.push(p);
    },
    respondWith(p) {
      this.response = p;
    },
    ...extra,
  });
  const req = (path, init = {}) => new Req(path, init);
  return { handlers, stores, caches, fetch, fetched, event, req, self, peak: () => peak };
}
// a real same-origin response has type "basic"; the fake one does not, so say so
const basic = (r) => Object.defineProperty(r, 'type', { value: 'basic' });
const ok =
  (body = 'live') =>
  async () =>
    basic(new Response(body, { status: 200 }));
const offline = async () => {
  throw new TypeError('Failed to fetch');
};
const never = () => new Promise(() => {});
const text = async (p) => (await p).text();
const install = async (w) => {
  const e = w.event({});
  w.handlers.install(e);
  await Promise.all(e.waits);
  return e;
};

describe('serving files', () => {
  it('a file in the build is served from the saved copy at once, never waiting for the network', async () => {
    const w = load({ net: never, files: { 'js/app.js': 'saved' } });
    const e = w.event({ request: w.req('js/app.js') });
    w.handlers.fetch(e);
    expect(await text(e.response)).toBe('saved');
    expect(w.fetch).not.toHaveBeenCalled(); // no per-file check at all: the browser's check of sw.js is the update check
  });
  it('the page itself opens from the saved shell, with or without a query string, with no network call', async () => {
    const w = load({ net: never, files: { 'index.html': '<shell>', './': '<shell>' } });
    for (const path of ['./', 'index.html', 'index.html?recovery=1']) {
      const e = w.event({ request: w.req(path, { mode: 'navigate' }) });
      w.handlers.fetch(e);
      expect(await text(e.response), path).toBe('<shell>');
    }
    expect(w.fetch).not.toHaveBeenCalled();
  });
  it('a file that is not in the build is fetched live and the copy is kept for offline', async () => {
    const w = load({ net: ok('live') });
    const e = w.event({ request: w.req('js/new.js') });
    w.handlers.fetch(e);
    expect(await text(e.response)).toBe('live');
    await Promise.all(e.waits);
    const rt = await w.caches.open(RUNTIME);
    expect(await text(rt.match('js/new.js'))).toBe('live');
    const build = await w.caches.open(CACHE);
    expect(await build.match('js/new.js')).toBeUndefined(); // the build itself stays exactly what was fingerprinted
  });
  it('offline: a file that is not in the build comes from the saved copy', async () => {
    const w = load({ net: offline });
    const rt = await w.caches.open(RUNTIME);
    await rt.put('js/new.js', new Response('kept'));
    const e = w.event({ request: w.req('js/new.js') });
    w.handlers.fetch(e);
    expect(await text(e.response)).toBe('kept');
  });
  it('offline with nothing saved: a script gets a clear 503 instead of a crash in the worker', async () => {
    const w = load({ net: offline });
    const e = w.event({ request: w.req('js/new.js') });
    w.handlers.fetch(e);
    const res = await e.response;
    expect(res.status).toBe(503);
  });
  it('offline: a page address nobody saved falls back to the app shell', async () => {
    const w = load({ net: offline, files: { 'index.html': '<shell>' } });
    const e = w.event({ request: w.req('some/where', { mode: 'navigate' }) });
    w.handlers.fetch(e);
    expect(await text(e.response)).toBe('<shell>');
  });
  it('offline with no shell at all: the failure is passed on, not hidden', async () => {
    const w = load({ net: offline });
    const e = w.event({ request: w.req('some/where', { mode: 'navigate' }) });
    w.handlers.fetch(e);
    await expect(e.response).rejects.toThrow('Failed to fetch');
  });
  it('does not keep an error page or a redirect as a saved copy', async () => {
    for (const make of [
      () => new Response('nope', { status: 404 }),
      () => Object.defineProperty(new Response('moved', { status: 200 }), 'redirected', { value: true }),
    ]) {
      const w = load({ net: async () => basic(make()) });
      const e = w.event({ request: w.req('js/new.js') });
      w.handlers.fetch(e);
      await e.response;
      await Promise.all(e.waits);
      const rt = await w.caches.open(RUNTIME);
      expect(await rt.match('js/new.js')).toBeUndefined();
    }
  });
  it('leaves other sites (Supabase, Google) and non-GET requests entirely alone', () => {
    const w = load({ net: ok() });
    const cross = w.event({ request: { method: 'GET', url: 'https://abc.supabase.co/rest/v1/x', mode: 'cors' } });
    w.handlers.fetch(cross);
    expect(cross.response).toBeUndefined();
    const post = w.event({ request: { method: 'POST', url: BASE + 'api', mode: 'cors' } });
    w.handlers.fetch(post);
    expect(post.response).toBeUndefined();
  });
});

describe('installing a build', () => {
  const allPaths = Object.keys(PRECACHE);
  const answer =
    (fail = () => false) =>
    async (r) =>
      fail(String(r.url)) ? new Response('x', { status: 404 }) : basic(new Response(`body:${r.url}`));

  it('downloads every file once, skipping the browser cache, and saves the shell under the bare address too', async () => {
    const w = load({ net: answer() });
    await install(w);
    expect(w.fetched.length).toBe(allPaths.length);
    expect(w.fetch.mock.calls.every(([r]) => r.cache === 'reload')).toBe(true);
    const c = await w.caches.open(CACHE);
    expect(await c.match('index.html')).toBeTruthy();
    expect(await c.match('./')).toBeTruthy();
    expect(await c.match('__manifest').then((r) => r.json())).toEqual(PRECACHE);
  });
  it('downloads only a few files at a time', async () => {
    const w = load({ net: answer() });
    await install(w);
    expect(w.peak()).toBeGreaterThan(1);
    expect(w.peak()).toBeLessThanOrEqual(6);
  });
  it('is not installed at all if a critical file cannot be downloaded (the previous build keeps running)', async () => {
    const w = load({ net: answer((u) => u.endsWith('js/core/app.js')) });
    const e = w.event({});
    w.handlers.install(e);
    await expect(Promise.all(e.waits)).rejects.toThrow('js/core/app.js');
    const c = await w.caches.open(CACHE);
    expect(await c.match('__manifest')).toBeUndefined(); // never marked as a finished build
  });
  it('still installs when a non-critical file (a font) fails; it is fetched when first needed', async () => {
    const font = allPaths.find((p) => p.startsWith('vendor/fonts/'));
    const w = load({ net: answer((u) => u.endsWith(font)) });
    await install(w);
    const c = await w.caches.open(CACHE);
    expect(await c.match(font)).toBeUndefined();
    expect(await c.match('__manifest')).toBeTruthy();
  });
  it('resumes an interrupted install of the same build instead of downloading everything again', async () => {
    const w = load({ net: answer() });
    const c = await w.caches.open(CACHE);
    for (const p of allPaths.slice(0, 100)) await c.put(p, new Response('already'));
    await install(w);
    expect(w.fetched.length).toBe(allPaths.length - 100);
  });
  it('an update downloads only the files whose fingerprint changed and copies the rest from the previous build', async () => {
    const w = load({ net: answer() });
    const [changed, removed] = [allPaths[10], allPaths[20]];
    const oldFingerprints = { ...PRECACHE, [changed]: 'oldoldold0', 'js/gone.js': 'gone000000' };
    delete oldFingerprints[removed]; // a file that is new in this build
    const old = await w.caches.open('dua-shell-0123456789');
    for (const p of Object.keys(oldFingerprints)) await old.put(p, new Response(`old:${p}`));
    await old.put('__manifest', new Response(JSON.stringify(oldFingerprints)));
    await install(w);
    expect(w.fetched.map((u) => u.replace(BASE, '')).sort()).toEqual([changed, removed].sort());
    const c = await w.caches.open(CACHE);
    expect(await text(c.match(allPaths[0]))).toBe(`old:${allPaths[0]}`); // reused, not downloaded
    expect(await text(c.match(changed))).toBe(`body:${BASE}${changed}`);
  });
  it('ignores an earlier build that never finished (no manifest) and runtime-only caches', async () => {
    const w = load({ net: answer() });
    const half = await w.caches.open('dua-shell-aaaaaaaaaa');
    await half.put(allPaths[0], new Response('half'));
    await w.caches.open('dua-shell-bbbbbbbbbb-rt');
    await install(w);
    expect(w.fetched.length).toBe(allPaths.length);
  });
  it('waits for the "Reload" tap, so nobody loses a half-typed form', async () => {
    const w = load({ net: answer() });
    await install(w);
    expect(w.self.skipWaiting).not.toHaveBeenCalled();
    w.handlers.message(w.event({ data: { type: 'SKIP_WAITING' } }));
    expect(w.self.skipWaiting).toHaveBeenCalledTimes(1);
  });
  it('takes over by itself only when moving off the old v3 worker, which has no "Reload" prompt', async () => {
    const w = load({ net: answer() });
    w.stores.set('dua-shell-v3', new Map());
    await install(w);
    expect(w.self.skipWaiting).toHaveBeenCalledTimes(1);
  });
});

describe('worker housekeeping', () => {
  it('a REFRESH message asks the browser to look for a newer build', async () => {
    const w = load({ net: ok() });
    const e = w.event({ data: { type: 'REFRESH' } });
    w.handlers.message(e);
    await Promise.all(e.waits);
    expect(w.self.registration.update).toHaveBeenCalledTimes(1);
    expect(w.fetch).not.toHaveBeenCalled();
  });
  it('activate removes old Dua caches (and their run-time copies) only, then claims the open pages', async () => {
    const w = load({ net: ok() });
    w.stores.set('dua-shell-v3', new Map());
    w.stores.set('dua-shell-0123456789', new Map());
    w.stores.set('dua-shell-0123456789-rt', new Map());
    w.stores.set(CACHE, new Map());
    w.stores.set(RUNTIME, new Map());
    w.stores.set('someone-elses', new Map());
    const e = w.event({});
    w.handlers.activate(e);
    await Promise.all(e.waits);
    expect([...w.stores.keys()].sort()).toEqual([CACHE, RUNTIME, 'someone-elses'].sort());
    expect(w.self.clients.claim).toHaveBeenCalled();
  });
});

describe('Emergency Billing readiness check', () => {
  const nav = { serviceWorker: { controller: {} } };
  const storage = (builds) => ({
    keys: async () => Object.keys(builds),
    open: async (name) => ({ match: async (p) => (builds[name].includes(p) ? {} : undefined) }),
  });
  const both = ['index.html', 'js/modules/ebill/ui/pos.js'];
  it('finds the screens in whichever build is saved, whatever its name', async () => {
    expect(await shellReady({ nav, cacheStorage: storage({ [CACHE]: both }) })).toBe(true);
    expect(await shellReady({ nav, cacheStorage: storage({ 'dua-shell-v3': both }) })).toBe(true);
  });
  it('is not fooled by run-time copies, other caches, a half-saved build or an uncontrolled page', async () => {
    expect(await shellReady({ nav, cacheStorage: storage({ [RUNTIME]: both }) })).toBe(false);
    expect(await shellReady({ nav, cacheStorage: storage({ other: both }) })).toBe(false);
    expect(await shellReady({ nav, cacheStorage: storage({ [CACHE]: ['index.html'] }) })).toBe(false);
    expect(await shellReady({ nav: { serviceWorker: {} }, cacheStorage: storage({ [CACHE]: both }) })).toBe(false);
  });
});
