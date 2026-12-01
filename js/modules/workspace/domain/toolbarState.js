// What the toolbar shows for the selected cell, and the choices it offers. Pure: no DOM. The style keys are the ones the database
// accepts (workspace_style_valid); see domain/spreadsheet.js styleValid.
import { sanitizeStyle } from './spreadsheet.js';

// The fonts of the font library (vendor/fonts). key null means "the default font". The labels say what each looks like.
export const FONTS = Object.freeze([
  { key: null, label: 'Font' },
  { key: 'inter', label: 'Inter' },
  { key: 'carlito', label: 'Carlito (like Calibri)' },
  { key: 'caladea', label: 'Caladea (like Cambria)' },
  { key: 'cousine', label: 'Cousine (like Courier New)' },
  { key: 'plex-mono', label: 'IBM Plex Mono' },
  { key: 'comic-neue', label: 'Comic Neue' },
  { key: 'naskh', label: 'Noto Naskh Arabic' },
]);

export const FONT_SIZES = Object.freeze([8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72]);
export const DEFAULT_SIZE = 13; // what a cell without a size is drawn at (the grid's own text size, in pixels)
export const CURRENCY = 'PKR';

// The choices of the number format list. `numfmt` null means "no number format" (General).
export const NUMBER_FORMATS = Object.freeze([
  { key: 'general', label: 'General', numfmt: null },
  { key: 'number', label: 'Number  1,234.50', numfmt: { type: 'number', decimals: 2 } },
  { key: 'integer', label: 'Whole number  1,235', numfmt: { type: 'number', decimals: 0 } },
  { key: 'currency', label: `Currency  ${CURRENCY} 1,234.50`, numfmt: { type: 'currency', currency: CURRENCY, decimals: 2 } },
  { key: 'percent', label: 'Percent  12%', numfmt: { type: 'percent', decimals: 0 } },
  { key: 'percent2', label: 'Percent  12.34%', numfmt: { type: 'percent', decimals: 2 } },
  { key: 'date-dmy', label: 'Date  31/12/2026', numfmt: { type: 'date', pattern: 'dd/mm/yyyy' } },
  { key: 'date-iso', label: 'Date  2026-12-31', numfmt: { type: 'date', pattern: 'yyyy-mm-dd' } },
  { key: 'date-long', label: 'Date  31 Dec 2026', numfmt: { type: 'date', pattern: 'dd mmm yyyy' } },
]);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The key of the list entry that matches a stored number format (or 'custom' when it matches none: the list then shows that).
export function numberFormatKey(numfmt) {
  if (!numfmt || numfmt.type === 'general') return 'general';
  const exact = NUMBER_FORMATS.find((f) => same(f.numfmt, numfmt));
  if (exact) return exact.key;
  // the same kind with other decimals reads as the plain entry of that kind
  const kind = NUMBER_FORMATS.find(
    (f) => f.numfmt && f.numfmt.type === numfmt.type && (numfmt.type !== 'date' || f.numfmt.pattern === numfmt.pattern),
  );
  return kind ? kind.key : 'custom';
}

const DEFAULT_DECIMALS = { general: 0, number: 2, currency: 2, percent: 0 };

// "Increase decimal" (+1) and "Decrease decimal" (-1). Returns the new number format, or null when nothing can change (dates,
// and General with no decimals to remove).
export function stepDecimals(style, delta) {
  const nf = style?.numfmt;
  const type = nf?.type ?? 'general';
  if (type === 'date') return null;
  const now = Number.isInteger(nf?.decimals) ? nf.decimals : (DEFAULT_DECIMALS[type] ?? 0);
  const next = Math.min(10, Math.max(0, now + delta));
  if (type === 'general') return delta > 0 ? { type: 'number', decimals: next } : null;
  if (next === now && Number.isInteger(nf?.decimals)) return null;
  return { ...nf, decimals: next };
}

// What every control of the toolbar should show, from the active cell's style.
export function toolbarState(style) {
  const s = sanitizeStyle(style ?? {});
  return {
    bold: s.weight === 'bold',
    italic: s.italic === true,
    underline: s.underline === true,
    strike: s.strike === true,
    wrap: s.wrap === true,
    font: s.font ?? null,
    size: s.size ?? null,
    color: s.color ?? null,
    bg: s.bg ?? null,
    halign: s.halign ?? null,
    valign: s.valign ?? null,
    numberFormat: numberFormatKey(s.numfmt),
    canStepDecimals: s.numfmt?.type !== 'date',
    borders: s.borders ?? {},
  };
}

// Colours of the palette: greys, then bright and soft colours. Hex only (that is all the database takes).
export const PALETTE = Object.freeze([
  ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#efefef', '#ffffff'],
  ['#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#9900ff'],
  ['#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#d9d2e9'],
  ['#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#b4a7d6'],
  ['#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#8e7cc3'],
  ['#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#674ea7'],
  ['#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#20124d'],
]);
