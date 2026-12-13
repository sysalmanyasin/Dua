import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

// STR paper is frozen: the printed pages (Detail, Report, Zero Dispatch) are the rules between paper:begin print and paper:end
// in css/str.css, which include the whole @media print block. tests/fixtures/str-paper-blocks.css is a copy taken before the redesign.
// Everything else in css/str.css uses the shared tokens only. ALLOWED lists files not converted yet (empty since Task 2: css/str.css is converted).
const FILES = ['css/str.css'];
const ALLOWED = [];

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

describe('STR screen look (Task 2)', () => {
  const css = outsideFrozen(read('css/str.css'));
  const selectors = [...css.matchAll(/(?:^|[}{])\s*([^{}@]+?)\s*\{/g)]
    .flatMap((m) =>
      m[1]
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(',')
        .map((s) => s.trim()),
    )
    .filter(Boolean);
  // Class names the printed pages use: a screen rule for any of them must sit under .str (the paper is outside it).
  const PAPER_CLASSES = [
    'str-title',
    'str-fields',
    'str-table',
    'str-badge',
    'str-diff',
    'str-word',
    'str-comments',
    'str-scroll',
    'str-group',
    'str-sub',
    'str-entry',
    'str-sr',
    'str-product',
    'num',
  ];
  it('no screen rule for a class the printed pages use reaches outside .str', () => {
    for (const name of PAPER_CLASSES) {
      const loose = selectors.filter((s) => new RegExp(`\\.${name}\\b`).test(s) && !s.startsWith('.str '));
      expect(loose, name).toEqual([]);
    }
  });
  it('the stage control is one bar of segments, not pills, with focus rings inside the clipped edge', () => {
    expect(css).toMatch(/\.str-stages \{[^}]*overflow: hidden/);
    expect(css).toMatch(/\.str-stage:focus-visible \{\s*outline-offset: -3px/);
    expect(css).not.toMatch(/border-radius:\s*999px/);
  });
  it('chips and list rows are 44px targets', () => {
    for (const sel of ['\\.str-stage', '\\.str-chip', '\\.str-row']) expect(css).toMatch(new RegExp(`${sel} \\{[^}]*min-height: 44px`));
  });
  it('a grid field cannot beat the hidden attribute', () => expect(css).toMatch(/\.str \[hidden\] \{\s*display: none !important/));
  it('checkboxes have a size of their own (the global input rule would make them full width)', () =>
    expect(css).toMatch(/\.str-check input\[type='checkbox'\] \{[^}]*width: 24px;[^}]*height: 24px/));
  it('tables have hairline rows and no vertical lines or zebra', () => {
    expect(css).toMatch(/\.str \.str-table th,\s*\.str \.str-table td \{[^}]*border: 0;[^}]*border-bottom: 1px solid var\(--border\)/);
    expect(css).not.toMatch(/nth-child\((even|odd)\)/);
  });
  it('the grand total is ruled off with a hairline and a double rule', () =>
    expect(css).toMatch(
      /\.str-table tfoot td \{[^}]*border-top: 1px solid var\(--control-border\);[^}]*4px double var\(--control-border\)/,
    ));
  it('difference keeps red short and green over (R5)', () => {
    expect(css).toMatch(/\.str-diff-short \{\s*color: var\(--danger\)/);
    expect(css).toMatch(/\.str-diff-over \{\s*color: var\(--ok\)/);
  });
  it('the old hand-made stage badge is gone from the screen look', () =>
    expect(css).not.toMatch(/\.str-badge|\.str-dispatched|\.str-awaited|\.str-received/));
});

describe('STR keyboard (Task 3 to 6)', () => {
  const css = outsideFrozen(read('css/str.css'));
  it('a scrolling table box keeps its focus ring inside', () =>
    expect(css).toMatch(/\.str-scroll:focus-visible \{\s*outline-offset: -3px/));
  it('a row of the list keeps its focus ring inside', () => expect(css).toMatch(/\.str-row:focus-visible \{\s*outline-offset: -3px/));
});

describe('STR stylesheet has no dead classes (Task 7)', () => {
  // Classes the markup builds from a template (str-diff-${tone}) are listed here by hand.
  const BUILT = ['str-diff-short', 'str-diff-over', 'str-diff-even', 'str-diff-none'];
  it('every .str-* class on screen is used by the STR markup', () => {
    const screen = outsideFrozen(read('css/str.css'));
    const used = readdirSync('js/modules/str/ui')
      .map((f) => read(`js/modules/str/ui/${f}`))
      .join('\n');
    const dead = [...new Set(screen.match(/\.str-[a-z0-9-]+/g))]
      .map((c) => c.slice(1))
      .filter((c) => !used.includes(c) && !BUILT.includes(c));
    expect(dead).toEqual([]);
  });
});
