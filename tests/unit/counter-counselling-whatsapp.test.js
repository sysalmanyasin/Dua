import { describe, it, expect, vi } from 'vitest';
import {
  normalizeWhatsAppNumber,
  buildWaMeUrl,
  createManualWaMeProvider,
  assertWhatsAppProvider,
  getWhatsAppProvider,
  setWhatsAppProvider,
} from '../../js/modules/counter-counselling/domain/whatsapp.js';
import { validateCompany } from '../../js/modules/counter-counselling/domain/validation.js';

describe('wa.me links', () => {
  it('normalises numbers to digits with the country code', () => {
    expect(normalizeWhatsAppNumber('+92 300 1234567')).toBe('923001234567');
    expect(normalizeWhatsAppNumber('0300-1234567')).toBe('923001234567');
    expect(normalizeWhatsAppNumber('00923001234567')).toBe('923001234567');
  });
  it('encodes the message', () => {
    const url = buildWaMeUrl('923001234567', "Assalam-o-Alaikum! Tomorrow, Monday & more? 50% yes/no #1 'quoted' سلام");
    expect(url.startsWith('https://wa.me/923001234567?text=')).toBe(true);
    const text = url.split('?text=')[1];
    expect(text).not.toMatch(/[ &#?/]/);
    expect(decodeURIComponent(text)).toBe("Assalam-o-Alaikum! Tomorrow, Monday & more? 50% yes/no #1 'quoted' سلام");
  });
  it('refuses a bad number instead of building a wrong link', () => {
    expect(() => buildWaMeUrl('123', 'hi')).toThrow('Invalid WhatsApp number');
    expect(() => buildWaMeUrl('', 'hi')).toThrow();
  });
});

describe('provider interface', () => {
  it('the manual provider satisfies the contract and opens the link on deliver', async () => {
    const open = vi.fn();
    const p = createManualWaMeProvider({ open });
    expect(assertWhatsAppProvider(p)).toBe(p);
    expect(p.mode).toBe('manual');
    const prepared = p.prepare({ number: '03001234567', message: 'Hello there' });
    expect(prepared.url).toBe('https://wa.me/923001234567?text=Hello%20there');
    expect(open).not.toHaveBeenCalled(); // prepare has no side effects
    expect(await p.deliver(prepared)).toEqual({ status: 'opened' });
    expect(open).toHaveBeenCalledWith(prepared.url);
  });
  it('rejects objects that do not implement it', () => {
    expect(() => assertWhatsAppProvider({})).toThrow(TypeError);
    expect(() => assertWhatsAppProvider({ id: 'x', mode: 'weird', prepare() {}, deliver() {} })).toThrow(/mode/);
  });
  it('another provider can be plugged in without changing callers', async () => {
    const calls = [];
    setWhatsAppProvider({
      id: 'cloud-test',
      mode: 'automatic',
      prepare: (m) => m,
      deliver: async (m) => (calls.push(m), { status: 'queued' }),
    });
    const p = getWhatsAppProvider();
    expect(await p.deliver(p.prepare({ number: '923001234567', message: 'x' }))).toEqual({ status: 'queued' });
    setWhatsAppProvider(null);
    expect(getWhatsAppProvider().id).toBe('wa-me-manual');
  });
  it('keeps provider credentials out of the frontend module', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = new URL('../../js/modules/counter-counselling/', import.meta.url);
    const walk = (u) =>
      readdirSync(u, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(new URL(`${e.name}/`, u)) : [new URL(e.name, u)]));
    for (const f of walk(dir))
      expect(readFileSync(f, 'utf8'), f.pathname).not.toMatch(/(token|secret|api[_-]?key|password)\s*[:=]\s*['"`]/i);
  });
});

describe('company form validation', () => {
  it('accepts a good company and returns the normalised number', () => {
    expect(validateCompany({ name: 'A', representative_name: 'B', whatsapp_number: '0300 1234567' })).toMatchObject({
      ok: true,
      number: '923001234567',
    });
  });
  it('lists every problem', () => {
    expect(validateCompany({}).errors).toHaveLength(3);
  });
});
