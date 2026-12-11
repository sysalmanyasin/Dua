import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Inventory paper (the print root and every print rule) is frozen: it is what people print with the PDF button.
// tests/fixtures/inventory-paper-blocks.css is a copy of those parts of css/inventory.css taken before the redesign.
// Everything else in css/inventory.css uses the shared tokens only. ALLOWED lists files not converted yet; the last task empties it.
const FILES = ['css/inventory.css'];
const ALLOWED = [];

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

describe('Inventory paper is frozen', () => {
  it('keeps every print rule and paper region of css/inventory.css exactly as it was', () => {
    const now = frozenParts(readFileSync('css/inventory.css', 'utf8')).join('\n\n') + '\n';
    expect(now).toBe(readFileSync('tests/fixtures/inventory-paper-blocks.css', 'utf8'));
  });
  it('has the print-root paper region once', () => {
    expect(readFileSync('css/inventory.css', 'utf8').match(/\/\* paper:begin/g)).toHaveLength(1);
  });
  it('the splitter keeps what is outside a paper region and a print block', () => {
    const css = 'a{color:#fff}/* paper:begin x */.p{color:#000}/* paper:end */b{color:red}@media print{.x{color:#000}}c{margin:0}';
    expect(outsideFrozen(css)).toBe('a{color:#fff}b{color:red}c{margin:0}');
  });
});

describe('Inventory CSS uses tokens only', () => {
  for (const file of FILES) {
    const run = ALLOWED.includes(file) ? it.skip : it;
    const css = outsideFrozen(readFileSync(file, 'utf8'));
    run(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase/));
    run(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    run(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
    run(`${file} has no pill radius`, () => expect(css).not.toMatch(/border-radius:\s*999px/));
    run(`${file} sets type sizes from the scale only`, () => expect(css.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]));
  }
});

describe('Inventory page furniture', () => {
  const open = outsideFrozen(readFileSync('css/inventory.css', 'utf8'));
  it('pins the search under the shell bars, not behind them', () => {
    expect(open).toMatch(/\.inv-top \{[^}]*top:\s*var\(--stick-top, 0px\)/);
  });
  it('draws products as one ruled sheet, not a box each', () => {
    expect(open).toMatch(/\.inv-list \{[^}]*border:\s*1px solid var\(--border\)/);
    expect(open).not.toMatch(/\.inv-row \{[^}]*border-radius/);
    expect(open).toMatch(/\.inv-row \{[^}]*border-top:\s*1px solid var\(--border\)/);
  });
  it('lays a row out as a grid from 900 px, only for rows built with an id block', () => {
    expect(open).toMatch(/@media \(min-width: 900px\) \{[\s\S]*\.inv-main:has\(> \.inv-id\)/);
  });
  it('does not fill the selected tab with solid teal, so its focus ring still shows', () => {
    const on = open.match(/\.inv-chip\.on[^{]*\{([^}]*)\}/)?.[1] ?? '';
    expect(on).not.toMatch(/background:\s*var\(--primary\);/);
    expect(on).toMatch(/background:\s*var\(--primary-soft\)/);
    expect(open).toMatch(/\.inv-chip \{[^}]*min-height:\s*40px/);
  });
  it('draws a checkbox as a small square, not at the global input size', () => {
    expect(open).toMatch(/\.inv-check input\[type='checkbox'\] \{[^}]*width:\s*24px[^}]*min-height:\s*0/);
  });
  it('sets card headings in the display face', () => {
    expect(open).toMatch(/\.inv-card-title \{[^}]*font-family:\s*var\(--font-display\)/);
  });
  it('does not draw a box inside a card: a list in a card is hairline rows only', () => {
    expect(open).toMatch(/\.card \.inv-list \{[^}]*border:\s*0[^}]*box-shadow:\s*none/);
  });
  it('hides a hidden control: a [hidden] field is display none although .field is a grid', () => {
    expect(open).toMatch(/\.inv-controls \.field\[hidden\] \{[^}]*display:\s*none/);
  });
  it('insets the focus ring on the menu links, which fill an overflow-hidden box', () => {
    expect(open).toMatch(/\.inv-menu a:focus-visible \{[^}]*outline-offset:\s*-3px/);
  });
  it('folds the stock worth away while searching (the class alone does nothing without this rule)', () => {
    expect(open).toMatch(/\.inv-register\.is-searching \.ledger-total-label \{[^}]*display:\s*none/);
    expect(open).toMatch(/\.inv-register\.is-searching \.ledger-total,\s*\.inv-register\.is-searching/);
  });
  it('writes a loss in red in the note under a figure too, not only in the figure', () => {
    expect(open).toMatch(/\.inv-qty\.neg span \{[^}]*color:\s*var\(--danger\)/);
  });
  it('keeps a long figure on one line', () => {
    expect(open).toMatch(/\.inv-qty \{[^}]*white-space:\s*nowrap/);
  });
});

describe('Inventory screens use the plain page header', () => {
  const dir = 'js/modules/inventory/ui';
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(`${dir}/${f}`, 'utf8')]);
  it('passes no label to the page header', () => {
    for (const [f, text] of sources) expect(text, f).not.toMatch(/hero\(\{[^}]*label:/s);
    expect(readFileSync(`${dir}/frame.js`, 'utf8')).not.toMatch(/label = 'Inventory'/);
  });
});

describe('Inventory screens carry no inline style and no colour of their own', () => {
  const dir = 'js/modules/inventory/ui';
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(`${dir}/${f}`, 'utf8')]);
  it('has no style attribute in any screen (the page policy forbids them)', () => {
    for (const [f, text] of sources) expect(text, f).not.toMatch(/\sstyle=/);
  });
  it('has no hex colour in any screen', () => {
    for (const [f, text] of sources) expect(text, f).not.toMatch(/#[0-9a-fA-F]{6}\b/);
  });
});
