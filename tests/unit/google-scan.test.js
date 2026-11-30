import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_SCAN_FORMATS, googleScan, googleScannerReady, resetGoogleScanner } from '../../js/core/googleScan.js';

const app = (scanner, native = true) => ({
  Capacitor: { isNativePlatform: () => native, Plugins: scanner ? { BarcodeScanner: scanner } : {} },
});
const plugin = (over = {}) => ({
  scan: vi.fn(async () => ({ barcodes: [{ rawValue: '5901234123457', format: 'EAN_13' }] })),
  isGoogleBarcodeScannerModuleAvailable: vi.fn(async () => ({ available: true })),
  installGoogleBarcodeScannerModule: vi.fn(async () => {}),
  ...over,
});

beforeEach(() => resetGoogleScanner());

describe('Google scanner availability', () => {
  it('is not available in an ordinary browser, outside the app, or in an APK without the plugin', async () => {
    expect(await googleScannerReady({})).toBe(false);
    expect(await googleScannerReady(app(plugin(), false))).toBe(false);
    expect(await googleScannerReady(app(null))).toBe(false);
    expect(await googleScannerReady(app({ scan: vi.fn() }))).toBe(false); // an old build of the plugin without the module check
  });
  it('is available when Google has the scanner module on this phone', async () => {
    expect(await googleScannerReady(app(plugin()))).toBe(true);
  });
  it('asks Google Play services for the module once, and uses the web camera until it arrives', async () => {
    const p = plugin({ isGoogleBarcodeScannerModuleAvailable: vi.fn(async () => ({ available: false })) });
    expect(await googleScannerReady(app(p))).toBe(false);
    expect(await googleScannerReady(app(p))).toBe(false);
    expect(p.installGoogleBarcodeScannerModule).toHaveBeenCalledTimes(1);
  });
  it('says not available, never throws, when the check or the install fails', async () => {
    const check = plugin({
      isGoogleBarcodeScannerModuleAvailable: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    expect(await googleScannerReady(app(check))).toBe(false);
    const install = plugin({
      isGoogleBarcodeScannerModuleAvailable: vi.fn(async () => ({ available: false })),
      installGoogleBarcodeScannerModule: vi.fn(async () => {
        throw new Error('no play services');
      }),
    });
    expect(await googleScannerReady(app(install))).toBe(false);
  });
  it('gives up on a check that never answers', async () => {
    vi.useFakeTimers();
    const p = plugin({ isGoogleBarcodeScannerModuleAvailable: vi.fn(() => new Promise(() => {})) });
    const answer = googleScannerReady(app(p));
    await vi.advanceTimersByTimeAsync(3100);
    expect(await answer).toBe(false);
    vi.useRealTimers();
  });
});

describe('reading one code with Google scanner', () => {
  it('asks only for the formats a pharmacy uses, with auto zoom, and returns the first code', async () => {
    const p = plugin();
    expect(await googleScan(app(p))).toEqual({ code: '5901234123457', format: 'EAN_13' });
    expect(p.scan).toHaveBeenCalledWith({ formats: GOOGLE_SCAN_FORMATS, autoZoom: true });
    expect(GOOGLE_SCAN_FORMATS).toEqual(['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'CODE_39', 'ITF', 'QR_CODE']);
  });
  it('falls back to the display value, and skips an entry with no value', async () => {
    const p = plugin({ scan: vi.fn(async () => ({ barcodes: [{ format: 'QR_CODE' }, { displayValue: 'AB-1234', format: 'CODE_128' }] })) });
    expect(await googleScan(app(p))).toEqual({ code: 'AB-1234', format: 'CODE_128' });
  });
  it('returns null when nothing was read or the person closed the scanner', async () => {
    expect(await googleScan(app(plugin({ scan: vi.fn(async () => ({ barcodes: [] })) })))).toBeNull();
    expect(await googleScan(app(plugin({ scan: vi.fn(async () => ({})) })))).toBeNull();
    const closed = plugin({
      scan: vi.fn(async () => {
        throw new Error('scan canceled.');
      }),
    });
    expect(await googleScan(app(closed))).toBeNull();
  });
  it('rejects when the scanner itself fails, so the caller can use the web camera', async () => {
    const p = plugin({
      scan: vi.fn(async () => {
        throw new Error('Google Play services missing');
      }),
    });
    await expect(googleScan(app(p))).rejects.toThrow(/Play services/);
    await expect(googleScan(app(null))).rejects.toThrow(/missing/);
  });
});
