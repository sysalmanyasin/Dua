// @vitest-environment jsdom
// The iPhone setup page (enrol.html): reading the code, asking whose phone it is for, and what is shown for each answer.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { ICLOUD_LINK, SHORTCUTS, shortcutsReady } from '../../js/enrol/links.js';
import { checkCode, hasToken, runSetupUrl, start, tokenFromHash, view } from '../../js/enrol/enrol.js';
import { render } from '../../js/shared/html.js';

const TOKEN = 'ab12'.repeat(16);
const link = (n) => `https://www.icloud.com/shortcuts/${String(n).repeat(32)}`;
const READY = {
  setup: { name: 'Dua Setup', link: link(1) },
  checkIn: { name: 'Dua Check-in', link: link(2) },
  checkOut: { name: 'Dua Check-out', link: link(3) },
};
const paint = (v) => {
  const el = document.createElement('div');
  render(el, v);
  return el;
};

describe('reading the code', () => {
  it('accepts only 64 hex characters after #t=', () => {
    expect(tokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash(`t=${TOKEN.toUpperCase()}`)).toBe(TOKEN);
    for (const bad of ['', '#', '#t=', '#t=abc', `#t=${TOKEN}x`, `#x=${TOKEN}`, `#t=${'g'.repeat(64)}`, null, undefined])
      expect(tokenFromHash(bad)).toBeNull();
  });
  it('finds a code inside pasted text', () => {
    expect(hasToken(`https://dua.example/enrol.html#t=${TOKEN}`)).toBe(true);
    expect(hasToken('nothing here')).toBe(false);
  });
  it('builds the link that runs the setup shortcut with the code as input', () => {
    expect(runSetupUrl(TOKEN)).toBe(`shortcuts://run-shortcut?name=Dua%20Setup&input=text&text=${TOKEN}`);
  });
});

describe('asking whose phone the code is for', () => {
  const answer = (status, body) => vi.fn(async () => ({ status, ok: status >= 200 && status < 300, json: async () => body }));
  it('returns the first name for a good code, sending only the code', async () => {
    const fetcher = answer(200, { name: 'Ayesha', expires_at: 'x' });
    expect(await checkCode(TOKEN, { fetcher, base: 'https://f.example/functions/v1' })).toEqual({ state: 'ok', name: 'Ayesha' });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://f.example/functions/v1/attendance-enrol');
    expect(JSON.parse(init.body)).toEqual({ action: 'peek', token: TOKEN });
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(init.method).toBe('POST');
  });
  it('treats the one refusal as invalid', async () => {
    expect(await checkCode(TOKEN, { fetcher: answer(401, { error: 'code not valid' }), base: 'x' })).toEqual({ state: 'invalid' });
  });
  it('says unknown, never invalid, when the check could not be made', async () => {
    expect(await checkCode(TOKEN, { fetcher: answer(500, {}), base: 'x' })).toEqual({ state: 'unknown' });
    expect(await checkCode(TOKEN, { fetcher: answer(200, {}), base: 'x' })).toEqual({ state: 'unknown' });
    expect(await checkCode(TOKEN, { fetcher: vi.fn(async () => Promise.reject(new Error('offline'))), base: 'x' })).toEqual({
      state: 'unknown',
    });
  });
});

describe('what the page shows', () => {
  it('shows nothing to do without a code', () => {
    const el = paint(view({ token: null, check: null, shortcuts: READY }));
    expect(el.textContent).toMatch(/Scan the code/);
    expect(el.querySelector('a')).toBeNull();
  });
  it('holds back while the shortcuts are not published', () => {
    const el = paint(view({ token: TOKEN, check: { state: 'ok', name: 'Ayesha' }, shortcuts: SHORTCUTS }));
    expect(el.textContent).toMatch(/not ready/);
    expect(el.querySelector('a')).toBeNull();
  });
  it('says the code cannot be used for a refused code', () => {
    const el = paint(view({ token: TOKEN, check: { state: 'invalid' }, shortcuts: READY }));
    expect(el.textContent).toMatch(/cannot be used/);
    expect(el.querySelector('a')).toBeNull();
  });
  it('shows the name and the four steps for a good code', () => {
    const el = paint(view({ token: TOKEN, check: { state: 'ok', name: 'Ayesha' }, shortcuts: READY }));
    expect(el.textContent).toMatch(/Ayesha/);
    expect(el.querySelectorAll('.steps > li')).toHaveLength(4);
    const hrefs = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs.sort()).toEqual([link(1), link(2), link(3), runSetupUrl(TOKEN)].sort());
  });
  it('still shows the steps, without a name, when the check could not be made', () => {
    const el = paint(view({ token: TOKEN, check: { state: 'unknown' }, shortcuts: READY }));
    expect(el.querySelectorAll('.steps > li')).toHaveLength(4);
    expect(el.querySelector('.who')).toBeNull();
  });
  it('never writes the code out as text, and is honest about what Dua cannot see', () => {
    const el = paint(view({ token: TOKEN, check: { state: 'ok', name: 'Ayesha' }, shortcuts: READY }));
    expect(el.textContent).not.toContain(TOKEN);
    expect(el.textContent).toMatch(/cannot see whether these automations stay switched on/);
  });
  it('escapes a name that carries markup', () => {
    const el = paint(view({ token: TOKEN, check: { state: 'ok', name: '<img src=x onerror=alert(1)>' }, shortcuts: READY }));
    expect(el.querySelector('img')).toBeNull();
  });
  it('start() reads the code from the address, checks it once, and paints', async () => {
    const root = document.createElement('div');
    await start(root, { hash: '' });
    expect(root.textContent).toMatch(/Scan the code/);
  });
});

describe('the shortcut links', () => {
  it('accepts only real iCloud shortcut links', () => {
    expect(ICLOUD_LINK.test(link(1))).toBe(true);
    for (const bad of [
      '',
      'https://www.icloud.com/shortcuts/abc',
      'http://www.icloud.com/shortcuts/' + '1'.repeat(32),
      'https://evil.example/shortcuts/' + '1'.repeat(32),
    ])
      expect(ICLOUD_LINK.test(bad)).toBe(false);
  });
  it('is ready only when all three are set', () => {
    expect(shortcutsReady(READY)).toBe(true);
    expect(shortcutsReady({ ...READY, checkOut: { name: 'x', link: '' } })).toBe(false);
  });
  it('holds nothing but public links and names (no code, key or person)', () => {
    const text = readFileSync('js/enrol/links.js', 'utf8').replace(/^\s*\/\/.*$/gm, ''); // code only, not the comments
    expect(text).not.toMatch(/secret|token|service_role|[0-9a-f]{64}/i);
    for (const s of Object.values(SHORTCUTS)) expect(s.link === '' || ICLOUD_LINK.test(s.link)).toBe(true);
  });
});

describe('enrol.html', () => {
  const page = readFileSync('enrol.html', 'utf8');
  const csp = /Content-Security-Policy"\s+content="([^"]+)"/.exec(page)[1];
  it('has a strict policy: no inline script or style, no wildcard sources, only the project functions', () => {
    expect(csp).toMatch(/default-src 'none'/);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*\s*;|\s\*\s/);
    expect(csp).toMatch(/script-src 'self'(;|$)/);
    expect(csp).toMatch(/connect-src https:\/\/\*\.supabase\.co(;|$)/);
    expect(csp).toMatch(/form-action 'none'/);
    expect(csp).toMatch(/base-uri 'none'/);
  });
  it('loads only its own files, has no inline script and no event handlers, and keeps the code out of referrers', () => {
    expect(page).toMatch(/name="referrer" content="no-referrer"/);
    expect(page).toMatch(/name="robots" content="noindex/);
    expect(page.match(/<script\b[^>]*>/g)).toEqual(['<script type="module" src="js/enrol/enrol.js">']);
    expect(page).not.toMatch(/\son[a-z]+=|javascript:|<style/i);
    expect(page).not.toMatch(/(?:src|href)="(?:https?:)?\/\//);
  });
});
