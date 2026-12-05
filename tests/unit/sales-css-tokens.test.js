import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Sales paper (the Sale Report card, the Sale Book, the thermal slip and every print rule) is frozen: it is what staff print, copy and e-mail.
// tests/fixtures/sales-paper-blocks.css is a copy of those parts of css/sales.css taken before the redesign.
// Everything else in the Sales stylesheets uses the shared tokens only. ALLOWED lists files not converted yet; each Sales task removes its file.
const FILES = ['css/sales.css', 'css/checklist.css'];
const ALLOWED = ['css/sales.css', 'css/checklist.css'];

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

describe('Sales paper is frozen', () => {
  it('keeps every print rule and paper region of css/sales.css exactly as it was', () => {
    const now = frozenParts(readFileSync('css/sales.css', 'utf8')).join('\n\n') + '\n';
    expect(now).toBe(readFileSync('tests/fixtures/sales-paper-blocks.css', 'utf8'));
  });
  it('still has the two paper regions', () => {
    expect(readFileSync('css/sales.css', 'utf8').match(/\/\* paper:begin/g)).toHaveLength(2);
  });
  it('the splitter keeps what is outside a paper region and a print block', () => {
    const css = 'a{color:#fff}/* paper:begin x */.p{color:#000}/* paper:end */b{color:red}@media print{.x{color:#000}}c{margin:0}';
    expect(outsideFrozen(css)).toBe('a{color:#fff}b{color:red}c{margin:0}');
  });
});

describe('Sales CSS uses tokens only', () => {
  for (const file of FILES) {
    const run = ALLOWED.includes(file) ? it.skip : it;
    const css = outsideFrozen(readFileSync(file, 'utf8'));
    run(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase/));
    run(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    run(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]));
  }
});

// The shared widgets at the top of css/sales.css (total card, chip, table, accordions, dialog, toast) are used by several modules and are already converted.
describe('Sales shared widgets are on tokens', () => {
  const head = readFileSync('css/sales.css', 'utf8').split('#print-root {')[0];
  it('has no all-caps labels, gradients or colour literals', () => {
    expect(head).not.toMatch(/text-transform:\s*uppercase/);
    expect(head).not.toMatch(/linear-gradient|radial-gradient/);
    expect(head.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
  it('pins the running total under the page tabs', () => {
    expect(head).toMatch(/\.card\.total-card\s*\{[^}]*top:\s*var\(--stick-top, 0\)/);
  });
});
