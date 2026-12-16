import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

// Emergency Billing paper is frozen: the printed slip (#eb-print-root, .eb-rc*, @page eb58/eb80, the @media print block) and the
// Settings preview (.eb-rc-preview, the same markup) are the rules between paper:begin and paper:end in css/ebill.css, plus every
// @media print and @page block. tests/fixtures/ebill-paper-blocks.css is a copy taken before the redesign.
// Everything else in css/ebill.css uses the shared tokens only. PENDING lists the guards the stylesheet does not pass yet;
// each is removed as its parts are converted and the list is empty after Task 15.
const FILES = ['css/ebill.css'];
const PENDING = ['caps', 'gradients', 'literals', 'pill', 'sizes', 'important', 'aliases', 'dead', 'hidden', 'checkbox'];

// The slip, its printer and the report files are paper too: pinned by hash.
const PAPER_JS = {
  'js/modules/ebill/domain/receipt.js': 'd4b8115f477d97bdb3dcde622f8d0e3031767eaf95dd82ed00140a899be67e9e',
  'js/modules/ebill/ui/receiptPrint.js': '875162695e0be644338b67407d21c5c7bbb7ed4a05f6b5d6627c64204548654f',
  'js/modules/ebill/domain/reportFile.js': '6ccc70d020ffea32544b6e9c0aed2f5507a141fcd677a12f4dfcd1b1c68e3859',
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
const sha = (text) => createHash('sha256').update(text).digest('hex');
const existing = FILES.filter((f) => existsSync(f));
const guard = (name) => (PENDING.includes(name) ? it.skip : it);

describe('Emergency Billing paper is frozen', () => {
  it('keeps every print rule and paper region exactly as it was', () => {
    const now = existing.flatMap((f) => frozenParts(read(f))).join('\n\n') + '\n';
    expect(now).toBe(read('tests/fixtures/ebill-paper-blocks.css'));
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
  it('the splitter keeps what is outside a paper region and a print block', () => {
    const css = 'a{color:#fff}/* paper:begin x */.p{color:#000}/* paper:end */b{color:red}@media print{.x{color:#000}}c{margin:0}';
    expect(outsideFrozen(css)).toBe('a{color:#fff}b{color:red}c{margin:0}');
  });
});

describe('Emergency Billing CSS uses tokens only', () => {
  for (const file of FILES) {
    const css = existsSync(file) ? outsideFrozen(read(file)) : '';
    guard('caps')(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase|letter-spacing/));
    guard('gradients')(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    guard('literals')(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
    guard('pill')(`${file} has no pill radius`, () => expect(css).not.toMatch(/border-radius:\s*(99+px|50%)/));
    guard('sizes')(`${file} sets type sizes from the scale only`, () =>
      expect(css.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]),
    );
    guard('important')(`${file} does not use !important`, () => expect(css).not.toMatch(/!important/));
    guard('aliases')(`${file} uses no retired colour aliases`, () => expect(css).not.toMatch(/--blue-|--navy-|--primary-soft-border/));
  }
});

describe('Emergency Billing CSS has no dead classes', () => {
  // A class in the stylesheet that no markup uses is a rule nobody can see. Grep js/ (the whole tree) before deleting one.
  const walk = (d) =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : [],
    );
  const source = walk('js').map(read).join('\n');
  const classes = [...new Set([...outsideFrozen(read('css/ebill.css')).matchAll(/\.((?:eb|ebs)-[a-z0-9-]+)/g)].map((m) => m[1]))];
  guard('dead')('every eb- and ebs- class in the stylesheet appears in the markup', () => {
    // A class the markup builds from a value (`eb-st-${status}`) counts as used when its prefix is written with `${` after it.
    const used = (c) => {
      if (new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(source)) return true;
      const parts = c.split('-');
      return parts.slice(1, -1).some((_, i) => source.includes(`${parts.slice(0, i + 2).join('-')}-\${`));
    };
    expect(classes.filter((c) => !used(c))).toEqual([]);
  });
});

describe('Emergency Billing screen rules', () => {
  const css = outsideFrozen(read('css/ebill.css'));
  it('no rule removes the focus ring without giving one back', () => {
    const bare = [...css.matchAll(/([^{}]+)\{[^}]*outline:\s*(none|0)\b[^}]*\}/g)].map((m) => m[1].trim());
    const given = (sel) => css.includes(`${sel.replace(/:focus(?!-visible)/, ':focus-visible')}`) || /:focus-visible/.test(sel);
    expect(bare.filter((s) => !given(s))).toEqual([]);
  });
  guard('hidden')('a grid field cannot beat the hidden attribute', () =>
    expect(css).toMatch(/\.eb[^{]*\[hidden\][^{]*\{\s*display:\s*none/),
  );
  guard('checkbox')('checkboxes have a size of their own (the global input rule would make them full width)', () =>
    expect(css).toMatch(/input\[type=['"]?checkbox['"]?\][^{]*\{[^}]*width:\s*\d+px[^}]*height:\s*\d+px/),
  );
});

describe('Emergency Billing UI markup', () => {
  const dir = 'js/modules/ebill/ui';
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    it(`${f} has no inline style attribute (the production CSP blocks it)`, () => {
      expect(read(`${dir}/${f}`)).not.toMatch(/\sstyle="/);
    });
    it(`${f} does not use innerHTML`, () => {
      expect(read(`${dir}/${f}`)).not.toMatch(/innerHTML/);
    });
  }
});
