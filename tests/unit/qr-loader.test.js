// @vitest-environment jsdom
// The QR code maker is loaded on first use from the vendored file and reused after that.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('QR loader', () => {
  afterEach(() => {
    globalThis.qrcode = undefined;
  });
  it('adds the vendored script once and builds a matrix from it', async () => {
    const sandbox = {};
    vm.runInNewContext(readFileSync('vendor/qrcode-generator-1.4.4.js', 'utf8') + '\nthis.qrcode = qrcode;', sandbox);
    const added = [];
    const orig = document.head.append.bind(document.head);
    document.head.append = (s) => {
      added.push(s.getAttribute('src'));
      globalThis.qrcode = sandbox.qrcode;
      s.onload();
    };
    try {
      const { qrMatrix } = await import('../../js/shared/qr.js');
      const m = await qrMatrix('https://dua.example/enrol.html#t=abc');
      expect(m.count).toBeGreaterThanOrEqual(21);
      expect(typeof m.isDark(0, 0)).toBe('boolean');
      expect(m.isDark(0, 0)).toBe(true); // the finder pattern's corner
      await qrMatrix('again');
      expect(added).toEqual(['vendor/qrcode-generator-1.4.4.js']);
    } finally {
      document.head.append = orig;
    }
  });
  it('reports a missing library plainly', async () => {
    vi.resetModules();
    document.head.append = (s) => s.onerror();
    const { loadQrcode } = await import('../../js/shared/qr.js');
    await expect(loadQrcode()).rejects.toThrow(/could not be loaded/);
  });
});
