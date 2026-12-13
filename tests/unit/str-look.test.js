import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

// STR paper is frozen: the printed pages (Detail, Report, Zero Dispatch) are the rules between paper:begin print and paper:end
// in css/str.css, which include the whole @media print block. tests/fixtures/str-paper-blocks.css is a copy taken before the redesign.
// Everything else in css/str.css uses the shared tokens only. ALLOWED lists files not converted yet (emptied in Task 7).
const FILES = ['css/str.css'];
const ALLOWED = ['css/str.css'];

// The print helper and the print header are paper too: pinned by hash.
const PAPER_JS = { 'js/modules/str/ui/print.js': 'be7406886b000c9880aa0ef61ab50b90a210c46edc64d215bea7a292d715e32f' };
const PRINT_HEAD_HASH = '8ac8f650a2058b28993326cff039e8b616aa87777d61fe39e24197fdff3c5496';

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
const sha = (text) => createHash('sha256').update(text).digest('hex');
const existing = FILES.filter((f) => existsSync(f));

describe('STR paper is frozen', () => {
  it('keeps every print rule and paper region exactly as it was', () => {
    const now = existing.flatMap((f) => frozenParts(read(f))).join('\n\n') + '\n';
    expect(now).toBe(read('tests/fixtures/str-paper-blocks.css'));
  });
  it('has one print region', () => {
    expect(
      existing
        .map(read)
        .join('\n')
        .match(/\/\* paper:begin print/g),
    ).toHaveLength(1);
  });
  for (const [file, hash] of Object.entries(PAPER_JS)) {
    it(`${file} is unchanged`, () => {
      expect(sha(readFileSync(file))).toBe(hash);
    });
  }
  it('printHead (the printed page heading) is unchanged', () => {
    const src = read('js/modules/str/ui/parts.js');
    expect(sha(src.slice(src.indexOf('export const printHead')))).toBe(PRINT_HEAD_HASH);
  });
  it('the splitter keeps what is outside a paper region and a print block', () => {
    const css = 'a{color:#fff}/* paper:begin x */.p{color:#000}/* paper:end */b{color:red}@media print{.x{color:#000}}c{margin:0}';
    expect(outsideFrozen(css)).toBe('a{color:#fff}b{color:red}c{margin:0}');
  });
});

describe('STR CSS uses tokens only', () => {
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

describe('STR UI markup', () => {
  const dir = 'js/modules/str/ui';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    it(`${f} has no inline style attribute (the production CSP blocks it)`, () => {
      expect(read(`${dir}/${f}`)).not.toMatch(/\sstyle="/);
    });
    it(`${f} does not use innerHTML`, () => {
      expect(read(`${dir}/${f}`)).not.toMatch(/innerHTML/);
    });
  }
});
