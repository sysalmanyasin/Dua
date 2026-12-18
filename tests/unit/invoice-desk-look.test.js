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

describe('Invoice Desk page CSS follows the design system', () => {
  const page = css.replace(FENCE, '');
  const rules = [...page.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const pageJs = ['create', 'history', 'products', 'parts'].map((n) => read(`js/modules/invoice-desk/ui/${n}.js`)).join('\n');

  it('scopes every page rule under .idk or an idk- class', () => {
    const bad = rules.flatMap((r) => r.sel.split(',').map((s) => s.trim())).filter((s) => s.startsWith('@') === false && !/idk/.test(s));
    expect(bad).toEqual([]);
  });
  it('has no id- page classes outside the paper', () => expect(page).not.toMatch(/\.id-/));
  it('uses tokens only: no colour literals, gradients, pill radius or px/rem font sizes', () => {
    expect(page).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(page).not.toMatch(/gradient\(/);
    expect(page).not.toMatch(/border-radius:\s*(999|9999|50%)/);
    expect(page).not.toMatch(/font-size:\s*[\d.]+(px|rem|em)/);
    expect(page).not.toMatch(/text-transform:\s*uppercase/);
  });
  it('keeps the small button at 44 px inside .idk', () => expect(page).toMatch(/\.idk \.btn-sm\s*\{[^}]*min-height:\s*44px/));
  it('keeps the other touch targets at 44 px or more', () => {
    const minH = (sel) => Number(new RegExp(String.raw`${sel}\s*\{[^}]*?min-height:\s*(\d+)px`).exec(page)?.[1] ?? 0);
    expect(minH(String.raw`\.idk-seg`)).toBeGreaterThanOrEqual(44);
    expect(minH(String.raw`\.idk-hrow`)).toBeGreaterThanOrEqual(44);
    expect(minH(String.raw`\.idk-fig`)).toBeGreaterThanOrEqual(44);
  });
  it('has no inline style, innerHTML or storage in the page modules', () => {
    expect(pageJs).not.toMatch(/\sstyle=|innerHTML|localStorage|sessionStorage/);
  });
  it('defines every idk- class the pages use, and uses every one it defines', () => {
    const used = new Set([...pageJs.matchAll(/\bidk-[a-z0-9-]+/g)].map((m) => m[0]));
    const defined = new Set([...page.matchAll(/\.(idk-[a-z0-9-]+)/g)].map((m) => m[1]));
    // ids such as #idk-saved-h are not classes
    const ids = new Set([...pageJs.matchAll(/id="(idk-[a-z0-9-]+)"/g)].map((m) => m[1]));
    const usedClasses = [...used].filter((u) => !ids.has(u));
    expect(usedClasses.filter((c) => !defined.has(c))).toEqual([]);
    expect([...defined].filter((c) => !used.has(c))).toEqual([]);
  });
});
