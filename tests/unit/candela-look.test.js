// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { html, render } from '../../js/shared/html.js';
import { printAmount, signedAmount, statusWord } from '../../js/modules/candela-sales/ui/parts.js';

// Candela paper is the Reports printout (css/candela.css) and the Gateway guide sheet (css/components.css).
// tests/fixtures/candela-paper-blocks.css is a copy of those blocks taken before the redesign.
// ALLOWED lists screens not converted yet; the last task empties it.
const ALLOWED = [];
const css = readFileSync('css/candela.css', 'utf8');
const FENCE = /\/\* paper:begin[\s\S]*?\/\* paper:end \*\//g;
const fenced = (text) => text.match(FENCE) ?? [];
const PAPER_HELPER = /@media print \{\s*\.candela-scr \{\s*display: none;\s*\}\s*\}/;

// The text of every block at the top level of a stylesheet: [header, whole].
function topBlocks(text) {
  const out = [];
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let start = 0;
  let head = '';
  for (let i = 0; i < bare.length; i += 1) {
    if (bare[i] === '{') {
      if (depth === 0) head = bare.slice(start, i).trim();
      depth += 1;
    } else if (bare[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        out.push([head, bare.slice(start, i + 1).trim()]);
        start = i + 1;
      }
    }
  }
  return out;
}
const open = css.replace(FENCE, '');

describe('Candela paper is frozen', () => {
  it('keeps the Reports print block and the guide print block exactly as they were', () => {
    const now = [...fenced(css), ...fenced(readFileSync('css/components.css', 'utf8'))].join('\n\n') + '\n';
    expect(now).toBe(readFileSync('tests/fixtures/candela-paper-blocks.css', 'utf8'));
  });
});

describe('Candela screen CSS', () => {
  it('cannot reach paper: every rule outside the fence is for screens, except the one that hides the screen figure', () => {
    for (const [head, whole] of topBlocks(open)) {
      if (!PAPER_HELPER.test(whole)) expect(head, whole.slice(0, 80)).toMatch(/^@media screen/);
    }
  });
  it('uses tokens and the type scale only, with no capitals, gradients or pills', () => {
    expect(open.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]);
    expect(open.match(/font-size:\s*[\d.]+(rem|px|em)/g) ?? []).toEqual([]);
    expect(open).not.toMatch(/text-transform:\s*uppercase|gradient\(|border-radius:\s*999px/);
  });
});

describe('Candela screens', () => {
  const dir = 'js/modules/candela-sales/ui';
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(`${dir}/${f}`, 'utf8')]);
  for (const [f, text] of sources) {
    const run = ALLOWED.includes(f) ? it.skip : it;
    run(`${f} borrows no Sales tile or chip class`, () => expect(text).not.toMatch(/["' ](kpis|kpi|kl|kv|ks|kchip|chip|chip-warn)["' $]/));
    it(`${f} has no style attribute and no innerHTML`, () => expect(text).not.toMatch(/\sstyle=|innerHTML/));
  }
});

const draw = (part) => {
  const box = document.createElement('div');
  render(box, html`${part}`);
  return box;
};

describe('Candela shared pieces', () => {
  it('writes a negative amount in brackets and red on screen, with no minus sign', () => {
    const box = draw(signedAmount(-12500));
    expect(box.textContent).toBe('(12,500)');
    expect(box.querySelector('.neg')).not.toBeNull();
    expect(draw(signedAmount(12500)).textContent).toBe('12,500');
    expect(draw(signedAmount(null)).textContent).toBe('–');
    expect(draw(signedAmount(-450.5)).textContent).toBe('(450.50)');
  });
  it('keeps the minus sign for paper', () => {
    const box = draw(printAmount(-450));
    expect(box.querySelector('.candela-ppr').textContent).toBe('−450');
    expect(box.querySelector('.candela-scr.neg').textContent).toBe('(450)');
  });
  it('says a state in a word, with a mark a screen reader skips', () => {
    const box = draw(statusWord('ok', '✓', 'Online'));
    const word = box.querySelector('.status-word.is-ok');
    expect(word.textContent).toBe('✓ Online');
    expect(word.querySelector('[aria-hidden="true"]').textContent.trim()).toBe('✓');
  });
});

describe('Candela page furniture', () => {
  const rule = (selector) => open.split(`\n  ${selector} {`)[1]?.split('}')[0] ?? '';
  it('lets a pinned product name wrap within half the screen, so it cannot cover the figures', () => {
    const pinned = rule('.candela-scroll .candela-pin-wrap tr > :first-child');
    expect(pinned).toMatch(/white-space: normal/);
    expect(pinned).toMatch(/max-width: 45vw/);
    expect(pinned).toMatch(/overflow-wrap: anywhere/);
  });
  it('keeps a one-digit bill number or a two-letter name wide enough to tap', () => {
    expect(rule('.candela-name,\n  .candela-page [data-open-bill]')).toMatch(/min-width: 44px/);
  });
  it('wraps a long computer name instead of widening the page', () => {
    expect(rule('.candela-state > span')).toMatch(/min-width: 0;\s*overflow-wrap: anywhere/);
  });
  it('stacks the guide’s prose tables on a phone, so no column is cut to a sliver', () => {
    const phone = /@media \(max-width: 600px\) \{([\s\S]*?)\n {2}\}/.exec(open)?.[1] ?? '';
    expect(phone).toMatch(/\.candela-scroll\.is-stack tr,\s*\.candela-scroll\.is-stack td \{[^}]*display: block/);
  });
  it('scrolls a wide table inside its box, with the first column pinned', () => {
    expect(open).toMatch(/\.candela-scroll \{[^}]*overflow-x:\s*auto/);
    expect(open).toMatch(/\.candela-scroll tr > :first-child \{[^}]*position:\s*sticky[^}]*left:\s*0/);
  });
  it('lets a grid or flex parent shrink, so a wide table cannot widen the page', () => {
    expect(open).toMatch(/\.candela-page > \*,[^{]*\{[^}]*min-width:\s*0/);
  });
  it('hides the module label above the title on screen only', () => {
    expect(open).toMatch(/\.candela-page \.hlabel[^{]*\{\s*display:\s*none/);
  });
  it('shows the screen figure on screen and the paper figure on paper', () => {
    expect(open).toMatch(/\.candela-ppr \{\s*display:\s*none/);
    expect(css).toMatch(PAPER_HELPER);
  });
  it('gives the name button, the bill buttons and the switches a 44 px target', () => {
    expect(open).toMatch(/\.candela-name,[^{]*\{[^}]*min-height:\s*44px/);
    expect(open).toMatch(/\.candela-page \.btn-sm[^{]*\{[^}]*min-height:\s*44px/);
  });
  it('insets the focus ring inside a scroll box, which clips anything outside', () => {
    expect(open).toMatch(/\.candela-scroll :focus-visible[^{]*\{[^}]*outline-offset:\s*-3px/);
  });
});

describe('Reports on screen', () => {
  it("makes the month's Total column the one that stands out", () => {
    expect(open).toMatch(/\.candela-print td:nth-child\(6\) \{[^}]*font-weight:\s*700/);
  });
});
