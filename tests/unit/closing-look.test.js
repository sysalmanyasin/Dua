import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

// Closing paper is frozen: the 80 mm thermal slip, the A4 Bill Number Sheet and the print rule in the grid file.
// tests/fixtures/closing-paper-blocks.css is a copy of those parts taken before the redesign (closing.css first, then closing-grid.css).
// Everything else in the Closing stylesheets uses the shared tokens only. ALLOWED lists files not converted yet; Task 11 empties it.
const FILES = ['css/closing.css', 'css/closing-grid.css'];
const ALLOWED = ['css/closing.css', 'css/closing-grid.css'];

// The Closing Book PDF layout and the thermal printer code are paper too: pinned by hash. The PDF writer itself is js/shared/pdf.js (shared, pinned by closing-sheet.test.js).
const PAPER_JS = {
  'js/modules/closing/domain/sheet.js': 'ad240980ba114dfa8149e61942da0ff7dfb51c151697cd4aed6d1172fee33f69',
  'js/modules/closing/ui/print.js': 'c5e7d0f32d67f2e37bb8a473f13ebd0c0820e002f4fb19642178d27d87ec1240',
};

function balanced(css, from) {
  let depth = 0;
  let i = css.indexOf('{', from);
  do {
    depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    i += 1;
  } while (depth > 0 && i < css.length);
  return i;
}
// [start, end) of every @media print block, @page rule and paper:begin ... paper:end region.
function frozenSpans(css) {
  const spans = [];
  for (const m of css.matchAll(/@media print|@page/g)) spans.push([m.index, balanced(css, m.index)]);
  for (const m of css.matchAll(/\/\* paper:begin[\s\S]*?\/\* paper:end \*\//g)) spans.push([m.index, m.index + m[0].length]);
  return spans.sort((a, b) => a[0] - b[0]);
}
const frozenParts = (css) => frozenSpans(css).map(([a, b]) => css.slice(a, b));
function outsideFrozen(css) {
  let out = '';
  let at = 0;
  for (const [a, b] of frozenSpans(css)) {
    if (a >= at) out += css.slice(at, a);
    at = Math.max(at, b);
  }
  return out + css.slice(at);
}
const read = (f) => readFileSync(f, 'utf8');
const existing = FILES.filter((f) => existsSync(f)); // closing-grid.css is merged away in Task 3

describe('Closing paper is frozen', () => {
  it('keeps every print rule and paper region exactly as it was', () => {
    const now = existing.flatMap((f) => frozenParts(read(f))).join('\n\n') + '\n';
    expect(now).toBe(read('tests/fixtures/closing-paper-blocks.css'));
  });
  it('has one thermal region and one A4 region', () => {
    const all = existing.map(read).join('\n');
    expect(all.match(/\/\* paper:begin thermal/g)).toHaveLength(1);
    expect(all.match(/\/\* paper:begin a4/g)).toHaveLength(1);
  });
  for (const [file, hash] of Object.entries(PAPER_JS)) {
    it(`${file} is unchanged`, () => {
      expect(createHash('sha256').update(readFileSync(file)).digest('hex')).toBe(hash);
    });
  }
  it('the splitter keeps what is outside a paper region and a print block', () => {
    const css = 'a{color:#fff}/* paper:begin x */.p{color:#000}/* paper:end */b{color:red}@media print{.x{color:#000}}c{margin:0}';
    expect(outsideFrozen(css)).toBe('a{color:#fff}b{color:red}c{margin:0}');
  });
});

describe('Closing CSS uses tokens only', () => {
  for (const file of FILES) {
    const run = ALLOWED.includes(file) ? it.skip : it;
    const css = existsSync(file) ? outsideFrozen(read(file)) : '';
    run(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase/));
    run(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    run(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
    run(`${file} has no pill radius`, () => expect(css).not.toMatch(/border-radius:\s*99+px/));
    run(`${file} sets type sizes from the scale only`, () => expect(css.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]));
  }
});

describe('Closing UI markup', () => {
  const dir = 'js/modules/closing/ui';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    it(`${f} has no inline style attribute (the production CSP blocks it)`, () => {
      expect(read(`${dir}/${f}`)).not.toMatch(/\sstyle="/);
    });
  }
});
