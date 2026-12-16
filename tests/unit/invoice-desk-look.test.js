import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Invoice Desk look guard. The slip, its on-screen preview and the print path are PAPER: the owner accepted them as they are.
// tests/fixtures/invoice-desk-paper-blocks.css is a copy of the fenced paper blocks taken before the redesign.
const read = (f) => readFileSync(f, 'utf8');
const css = read('css/invoice-desk.css');
const FENCE = /\/\* paper:begin[\s\S]*?\/\* paper:end \*\//g;
const fenced = (text) => text.match(FENCE) ?? [];
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

describe('Invoice Desk paper is frozen', () => {
  it('keeps every fenced paper block in css/invoice-desk.css exactly as it was', () => {
    expect(fenced(css).join('\n\n') + '\n').toBe(read('tests/fixtures/invoice-desk-paper-blocks.css'));
  });
  it('has the four fences: the slip, its theme isolation, the print set-up and the print measuring and @media print rules', () => {
    expect(css.match(/\/\* paper:begin ([\w-]+) \*\//g)).toEqual([
      '/* paper:begin slip */',
      '/* paper:begin isolation */',
      '/* paper:begin print-setup */',
      '/* paper:begin print-measure */',
    ]);
  });
  it('does not touch the slip renderer or the print path', () => {
    expect(sha('js/modules/invoice-desk/ui/renderers.js')).toBe('0cfd439c5cf232bfd5b047ba53ee31667273004fa82ae377a5ecb6ff02a3fd35');
    expect(sha('js/modules/invoice-desk/ui/print.js')).toBe('08ec25ff4dbf4d94fa323c5303591e63f44ab8fd10b04e453801cbf5b8bf0220');
  });
});

describe('Invoice Desk paper does not follow the theme (owner call 2, 16 Dec 2026)', () => {
  // table-clarity.css paints every table with the theme tokens, so in dark the slip's table turned dark on screen AND in print.
  // The slip pins the seven tokens that stylesheet reads to their light values, so dark and light give the same slip.
  const block = fenced(css).find((b) => b.startsWith('/* paper:begin isolation */')) ?? '';
  it('has an isolation fence', () => expect(block).not.toBe(''));
  it.each([
    ['--surface', '#ffffff'],
    ['--text', '#0f2a2b'],
    ['--text-muted', '#4a6361'],
    ['--control-border', '#76908c'],
    ['--dua-grid-line', '#d5dedc'],
    ['--dua-grid-head', '#ffffff'],
    ['--dua-grid-hover', '#e6f4f2'],
  ])('pins %s to its light value', (token, value) => {
    expect(block).toMatch(new RegExp(`\\.id-paper\\s*\\{[^}]*${token}:\\s*${value}\\s*;`));
  });
});
