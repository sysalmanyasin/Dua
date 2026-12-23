// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../js/modules/ebill/ui/thermalPrint.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, thermalReady: vi.fn(), printThermal: vi.fn() };
});
vi.mock('../../js/modules/ebill/ui/receiptPrint.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, printReceipts: vi.fn(async () => true) };
});
vi.mock('../../js/shared/toast.js', () => ({ toast: vi.fn() }));

const { packBits, thermalReady: realReady, toBase64 } = await vi.importActual('../../js/modules/ebill/ui/thermalPrint.js');
import * as thermal from '../../js/modules/ebill/ui/thermalPrint.js';
import { toast } from '../../js/shared/toast.js';
import { printReceipts as printBox } from '../../js/modules/ebill/ui/receiptPrint.js';
import { printReceipts } from '../../js/modules/ebill/ui/receiptOut.js';

const model = {
  width: 80,
  title: 'Purchase Slip',
  shop: 'Shop',
  address: [],
  phone: '',
  flags: [],
  info: [],
  rows: null,
  totals: [],
  itemsLine: 'Total No. of Items : 0',
  footer: [],
  temporary: '',
  duplicate: false,
  showPrices: true,
  logo: '',
};

describe('packBits', () => {
  it('packs black dots as 1, left to right, most significant bit first', () => {
    // 8 dots wide, 2 rows: row 1 = black, white, black, white, white, white, white, black; row 2 all white
    const px = (v) => [v, v, v, 255];
    const row1 = [0, 255, 0, 255, 255, 255, 255, 0].flatMap(px);
    const row2 = Array(8).fill(255).flatMap(px);
    expect([...packBits(Uint8ClampedArray.from([...row1, ...row2]), 8, 2)]).toEqual([0b10100001, 0]);
  });
  it('treats transparent dots as white and light grey as white', () => {
    const rgba = Uint8ClampedArray.from([
      0, 0, 0, 0, 200, 200, 200, 255, 100, 100, 100, 255, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
      255, 255, 255,
    ]);
    expect(packBits(rgba, 8, 1)[0]).toBe(0b00110000);
  });
  it('encodes bytes as base64', () => {
    expect(toBase64(Uint8Array.from([0xff, 0x00, 0x0f]))).toBe('/wAP');
  });
});

describe('the bridge', () => {
  afterEach(() => {
    delete globalThis.__TAURI_INTERNALS__;
  });
  it('is not ready in an ordinary browser', async () => {
    expect(await realReady()).toBe(false);
  });
  it('is ready only when the app says a printer is chosen, and never throws', async () => {
    globalThis.__TAURI_INTERNALS__ = { invoke: vi.fn().mockResolvedValue(true) };
    expect(await realReady()).toBe(true);
    globalThis.__TAURI_INTERNALS__ = { invoke: vi.fn().mockResolvedValue(false) };
    expect(await realReady()).toBe(false);
    globalThis.__TAURI_INTERNALS__ = { invoke: vi.fn().mockRejectedValue('not allowed') };
    expect(await realReady()).toBe(false);
  });
});

describe('printReceipts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('goes straight to the receipt printer when one is chosen, with no print box', async () => {
    thermal.thermalReady.mockResolvedValue(true);
    thermal.printThermal.mockResolvedValue(undefined);
    expect(await printReceipts([model])).toBe(true);
    expect(thermal.printThermal).toHaveBeenCalledTimes(1);
    expect(printBox).not.toHaveBeenCalled();
  });
  it('uses the normal print box when no receipt printer is chosen', async () => {
    thermal.thermalReady.mockResolvedValue(false);
    expect(await printReceipts([model])).toBe(true);
    expect(thermal.printThermal).not.toHaveBeenCalled();
    expect(printBox).toHaveBeenCalledWith([model]);
  });
  it('tells the person and falls back to the print box when the printer fails', async () => {
    thermal.thermalReady.mockResolvedValue(true);
    thermal.printThermal.mockRejectedValue('cannot open the printer "X"');
    expect(await printReceipts([model])).toBe(true);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(String(toast.mock.calls[0][0])).toContain('cannot open the printer');
    expect(printBox).toHaveBeenCalledTimes(1);
  });
  it('does nothing for an empty list, and a second print can start after the first', async () => {
    expect(await printReceipts([])).toBe(false);
    thermal.thermalReady.mockResolvedValue(false);
    expect(await printReceipts([model])).toBe(true);
    expect(await printReceipts([model])).toBe(true);
  });
  it('ignores a second press while the first is still printing', async () => {
    let release;
    thermal.thermalReady.mockResolvedValue(true);
    thermal.printThermal.mockReturnValue(new Promise((r) => (release = r)));
    const first = printReceipts([model]);
    await new Promise((r) => setTimeout(r));
    expect(await printReceipts([model])).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(thermal.printThermal).toHaveBeenCalledTimes(1);
  });
});
