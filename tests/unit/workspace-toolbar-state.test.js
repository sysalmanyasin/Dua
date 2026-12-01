import { describe, expect, it } from 'vitest';
import { FONT_STACKS } from '../../js/modules/workspace/domain/grid.js';
import { FONT_KEYS, styleValid } from '../../js/modules/workspace/domain/spreadsheet.js';
import {
  NUMBER_FORMATS,
  numberFormatKey,
  PALETTE,
  stepDecimals,
  toolbarState,
  FONT_SIZES,
  FONTS,
} from '../../js/modules/workspace/domain/toolbarState.js';

describe('the number format list', () => {
  it('only offers formats the database accepts', () => {
    for (const f of NUMBER_FORMATS) if (f.numfmt) expect(styleValid({ numfmt: f.numfmt }), f.key).toBe(true);
  });
  it('recognises every entry it offers, and nothing else is confused with them', () => {
    for (const f of NUMBER_FORMATS) expect(numberFormatKey(f.numfmt), f.key).toBe(f.key);
    expect(numberFormatKey(undefined)).toBe('general');
    expect(numberFormatKey({ type: 'general' })).toBe('general');
  });
  it('shows a number with other decimals as the plain entry of its kind', () => {
    expect(numberFormatKey({ type: 'number', decimals: 5 })).toBe('number');
    expect(numberFormatKey({ type: 'percent', decimals: 1 })).toBe('percent');
    expect(numberFormatKey({ type: 'currency', currency: 'USD', decimals: 0 })).toBe('currency');
    expect(numberFormatKey({ type: 'date', pattern: 'yyyy-mm-dd' })).toBe('date-iso');
  });
});

describe('decimals', () => {
  it('increase and decrease from the defaults of each kind', () => {
    expect(stepDecimals({ numfmt: { type: 'number' } }, 1)).toEqual({ type: 'number', decimals: 3 });
    expect(stepDecimals({ numfmt: { type: 'number' } }, -1)).toEqual({ type: 'number', decimals: 1 });
    expect(stepDecimals({ numfmt: { type: 'percent' } }, 1)).toEqual({ type: 'percent', decimals: 1 });
    expect(stepDecimals({ numfmt: { type: 'currency', currency: 'PKR', decimals: 2 } }, -1)).toEqual({
      type: 'currency',
      currency: 'PKR',
      decimals: 1,
    });
  });
  it('General becomes a Number with one decimal; a General cell has none to remove', () => {
    expect(stepDecimals({}, 1)).toEqual({ type: 'number', decimals: 1 });
    expect(stepDecimals({}, -1)).toBeNull();
  });
  it('stop at 0 and at 10, and do nothing for dates', () => {
    expect(stepDecimals({ numfmt: { type: 'number', decimals: 0 } }, -1)).toBeNull();
    expect(stepDecimals({ numfmt: { type: 'number', decimals: 10 } }, 1)).toBeNull();
    expect(stepDecimals({ numfmt: { type: 'number', decimals: 9 } }, 1)).toEqual({ type: 'number', decimals: 10 });
    expect(stepDecimals({ numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } }, 1)).toBeNull();
  });
  it('whatever it returns is a format the database accepts', () => {
    for (const type of ['general', 'number', 'currency', 'percent']) {
      for (let d = 0; d <= 10; d += 1) {
        for (const delta of [1, -1]) {
          const nf = stepDecimals({ numfmt: { type, decimals: d } }, delta);
          if (nf) expect(styleValid({ numfmt: nf }), JSON.stringify([type, d, delta])).toBe(true);
        }
      }
    }
  });
});

describe('what the toolbar shows', () => {
  it("reads the active cell's style", () => {
    expect(
      toolbarState({
        weight: 'bold',
        size: 16,
        color: '#ff0000',
        bg: '#ffff00',
        halign: 'center',
        valign: 'top',
        numfmt: { type: 'percent' },
        borders: { top: 'thin' },
      }),
    ).toEqual({
      bold: true,
      italic: false,
      underline: false,
      strike: false,
      wrap: false,
      font: null,
      size: 16,
      color: '#ff0000',
      bg: '#ffff00',
      halign: 'center',
      valign: 'top',
      numberFormat: 'percent',
      canStepDecimals: true,
      borders: { top: 'thin' },
    });
  });
  it('shows an empty cell as plain, and ignores a stored value the database should never have accepted', () => {
    expect(toolbarState(undefined)).toMatchObject({ bold: false, size: null, color: null, halign: null, numberFormat: 'general' });
    expect(toolbarState({ size: 3, color: 'red', halign: 'diagonal' })).toMatchObject({ size: null, color: null, halign: null });
  });
  it('cannot step the decimals of a date', () => {
    expect(toolbarState({ numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } }).canStepDecimals).toBe(false);
  });
});

describe('choices', () => {
  it('every size is one the database accepts, and every palette colour is a hex colour it accepts', () => {
    for (const size of FONT_SIZES) expect(styleValid({ size }), String(size)).toBe(true);
    for (const row of PALETTE) for (const c of row) expect(styleValid({ color: c, bg: c }), c).toBe(true);
    expect(new Set(PALETTE.flat()).size).toBe(PALETTE.flat().length);
  });
});

describe('fonts and the on/off keys', () => {
  it('every font of the list is one the database accepts and has a CSS stack; the library has no font the list lacks', () => {
    const keys = FONTS.map((f) => f.key).filter(Boolean);
    expect(keys.sort()).toEqual([...FONT_KEYS].sort());
    for (const k of keys) {
      expect(styleValid({ font: k })).toBe(true);
      expect(FONT_STACKS[k]).toMatch(/^'/);
    }
    expect(FONTS[0].key).toBeNull(); // the first entry is "no font chosen"
  });
  it('the toolbar reads italic, underline, strike, wrap and font from the style', () => {
    expect(toolbarState({ italic: true, underline: true, strike: true, wrap: true, font: 'naskh' })).toMatchObject({
      italic: true,
      underline: true,
      strike: true,
      wrap: true,
      font: 'naskh',
    });
    expect(toolbarState({ italic: false })).toMatchObject({ italic: false, font: null });
    expect(toolbarState({ font: 'arial', italic: 'yes' })).toMatchObject({ font: null, italic: false });
  });
});
