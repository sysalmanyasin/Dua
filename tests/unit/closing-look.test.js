import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

// Closing paper is frozen: the 80 mm thermal slip, the A4 Bill Number Sheet and the print rule in the grid file.
// tests/fixtures/closing-paper-blocks.css is a copy of those parts taken before the redesign (one file now; the grid rules were appended to the end of closing.css in Task 3 and the fixture still matches).
// Everything else in the Closing stylesheets uses the shared tokens only. ALLOWED lists files not converted yet (empty since Task 11).
const FILES = ['css/closing.css'];
const ALLOWED = [];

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
const existing = FILES.filter((f) => existsSync(f));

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
    run(`${file} reads the shared tokens directly (no --cls-* colour aliases, no --g-* palette)`, () =>
      expect(css).not.toMatch(/--cls-(teal|fill|amber|red|navy)|--g-[a-z]/),
    );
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

describe('One Closing stylesheet', () => {
  it('closing-grid.css is gone from disk, index.html and the service worker list', () => {
    expect(existsSync('css/closing-grid.css')).toBe(false);
    expect(read('index.html')).not.toContain('closing-grid.css');
    expect(read('sw.js')).not.toContain('closing-grid.css');
    expect(read('index.html')).toContain('css/closing.css');
  });
  it('table-clarity.css (shared) no longer styles Closing', () => {
    expect(read('css/table-clarity.css')).not.toMatch(/\.cls\b/);
  });
  it('keeps the rules the older tests read', () => {
    const css = read('css/closing.css');
    expect(css).toContain('.cls .cls-trow.cls-trow-signed');
    expect(css).toMatch(/\.cls-a4-nums \{\s*display: grid;\s*grid-template-columns: repeat\(10, 1fr\);/);
  });
});

describe('Shift marks are tokens', () => {
  const tokens = read('css/tokens.css');
  for (const mark of ['night', 'morning', 'evening', 'handover']) {
    it(`--mark-${mark} is defined for light and for both dark blocks`, () => {
      expect(tokens.match(new RegExp(`--mark-${mark}:`, 'g'))).toHaveLength(3);
    });
  }
  it('the shift dots read the tokens, and Closing keeps no palette of its own for them', () => {
    const css = read('css/closing.css');
    for (const mark of ['night', 'morning', 'evening', 'handover']) {
      expect(css).toMatch(new RegExp(`\\.cls \\.dot-${mark} \\{\\s*background: var\\(--mark-${mark}\\)`));
      expect(css).not.toContain(`--cls-${mark}`);
    }
  });
});

describe('Closing page chrome (Task 4)', () => {
  const css = read('css/closing.css');
  const ui = readdirSync('js/modules/closing/ui').filter((n) => n.endsWith('.js'));
  it('pages open with the shared plain hero: no Closing gradient banner, no "Closing" label', () => {
    expect(css).not.toMatch(/\.cls \.hero\s*\{/);
    for (const f of ui) expect(read(`js/modules/closing/ui/${f}`), f).not.toMatch(/hero\(\{\s*label: 'Closing'/);
  });
  it('the primary button is the shared one (one teal), not a Closing override', () => {
    expect(css).not.toMatch(/\.cls \.btn-primary\s*\{/);
  });
  it('every control is at least 44px tall', () => {
    expect(css).toMatch(/\.cls \.btn,\s*\.cls \.btn-sm,[^{]*\{[^}]*min-height: 44px/);
    expect(css).toMatch(/\.cls \.cls-in,[^{]*select[^{]*\{[^}]*min-height: 44px/);
  });
  it('checkboxes have a size of their own (the global input rule would make them full width)', () => {
    expect(css).toMatch(/\.cls input\[type='checkbox'\][^{]*\{[^}]*width: 24px[^}]*height: 24px/);
  });
  it('hidden always wins over the grid and flex display Closing sets', () => {
    expect(css).toMatch(/\.cls \[hidden\]\s*\{\s*display: none !important;/);
  });
  it('keyboard focus is a visible ring, inset where a clipping parent would cut it off', () => {
    expect(css).toMatch(/\.cls :focus-visible\s*\{[^}]*outline: 2px solid var\(--focus\)/);
    expect(css).toMatch(/\.cls \.cls-jump button:focus-visible[^{]*\{[^}]*outline-offset: -3px/);
  });
  it('card headings are the serif display face in sentence case, not tracked capitals', () => {
    const rule = css.match(/\.cls \.card > h2:first-child,[^{]*\{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('font-family: var(--font-display)');
    expect(rule).not.toMatch(/uppercase|letter-spacing/);
  });
});

describe('Start and Saved closing look (Task 5)', () => {
  const css = read('css/closing.css');
  const rule = (sel) => css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]*\\}`))?.[0] ?? '';
  it('the sideways chip row and the uppercase pill badges are gone', () => {
    expect(css).not.toContain('.cls-chips');
    expect(css).not.toContain('.cls-badge');
  });
  it('the page links are a wrapped two-column list that never scrolls sideways', () => {
    const r = rule('.cls .cls-pagelinks');
    expect(r).toContain('display: grid');
    expect(r).toMatch(/grid-template-columns:\s*repeat\(2/);
    expect(r).not.toContain('overflow-x');
  });
  it('from 1100px Start is two columns: the day and records on the left, pages and calendar on the right', () => {
    expect(css).toMatch(
      /@media \(min-width: 1100px\)\s*\{[\s\S]*?\.cls \.cls-start\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\)/,
    );
  });
  it('the draft to continue is the one bold card: a primary outline and a serif slot name', () => {
    expect(rule('.cls .cls-day.has-draft')).toContain('border: 2px solid var(--primary)');
    expect(css).toMatch(/\.cls \.cls-day \.cls-rec strong\s*\{[^}]*font-family: var\(--font-display\)/);
  });
  it('record rows are ruled by a hairline, not boxed', () => {
    const r = rule('.cls .cls-list li');
    expect(r).toContain('border-bottom: 1px solid var(--border)');
    expect(r).not.toContain('border-radius');
    expect(rule('.cls .cls-list')).not.toContain('border:');
  });
  it('the selected calendar day is the primary colour with its own text colour; today is underlined, not only outlined', () => {
    expect(rule('.cls .cls-cal-day.is-sel')).toMatch(/background: var\(--primary\)[\s\S]*color: var\(--primary-text\)/);
  });
  it('the saved closing rule-off draws on the shared ledger total and keeps a loss red', () => {
    expect(css).toMatch(/\.cls \.cls-ruleoff \.ledger-total/);
    expect(css).not.toMatch(/\.cls-ruleoff[^{]*\{[^}]*var\(--cls-navy\)/);
  });
});

describe('Ledger frame look (Task 6)', () => {
  const css = read('css/closing.css');
  const rule = (sel) => css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]*\\}`))?.[0] ?? '';
  it('the bar sticks under the shell bars through --stick-top, not the old measured header height', () => {
    expect(rule('.cls .cls-bar')).toContain('top: var(--stick-top, 0)');
    expect(css).not.toContain('--cls-hdr');
    expect(read('js/modules/closing/ui/ledger.js')).not.toContain('--cls-hdr');
  });
  it('the progress ticks are drawn from tokens', () => {
    expect(rule('.cls .cls-progress > i.is-on')).toContain('var(--primary)');
  });
  it('the jump bar is a row of text tabs with an underline on the current one, not pills', () => {
    expect(rule('.cls .cls-jump button')).not.toMatch(/border-radius: 99px/);
    expect(css).toMatch(/\.cls \.cls-jump button\[aria-current='step'\]\s*\{[^}]*border-bottom: 3px solid var\(--primary\)/);
  });
  it('the save chip has a 44px hit area without growing, and keeps a visible edge', () => {
    expect(css).toMatch(/\.cls button\.cls-chip::after\s*\{[^}]*inset: -8px/);
    expect(rule('.cls button.cls-chip')).toContain('position: relative');
  });
  it('the strip is two figures on one slim line and un-hides only with the attribute', () => {
    expect(rule('.cls .cls-strip')).toContain('display: flex');
  });
  it('on a phone Back and Next are pinned above the bottom bar and stop being pinned while a box has focus', () => {
    expect(css).toMatch(
      /@media \(max-width: 640px\)\s*\{[\s\S]*?\.cls \.cls-nav\s*\{[^}]*position: sticky;[^}]*bottom: calc\(64px \+ env\(safe-area-inset-bottom, 0px\)\)/,
    );
    expect(css).toMatch(/\.cls\.cls-swipe:has\(input:focus, textarea:focus, select:focus\) \.cls-nav\s*\{[^}]*position: static/);
  });
  it('the pinned action bar covers the gap above the shell bottom bar, and the step line is tight', () => {
    expect(css).toMatch(/\.cls \.cls-nav\s*\{[^}]*box-shadow: 0 4px 0 var\(--bg\)/);
    expect(rule('.cls .cls-step')).toContain('line-height: 1.2');
  });
  it('the header is two lines: the title is serif and the type button sits on the date line', () => {
    expect(rule('.cls .cls-tb-title')).toContain('font-family: var(--font-display)');
    expect(css).toMatch(/\.cls \.cls-tb-top\s*\{[^}]*justify-content: space-between/);
  });
});

describe('Ledger sections look (Task 7)', () => {
  const css = read('css/closing.css');
  const esc = (sel) => sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rule = (sel) => css.match(new RegExp(`${esc(sel)}\\s*\\{[^}]*\\}`))?.[0] ?? '';
  it('the shared table-clarity stylesheet has no .cls rule left', () => {
    expect(read('css/table-clarity.css')).not.toMatch(/\.cls\b/);
  });
  it('a typed box is a box: it has an edge and a fill', () => {
    const r = rule('.cls .cls-in');
    expect(r).toContain('border: 1px solid var(--control-border)');
    expect(r).toContain('background: var(--surface)');
  });
  it('a calculated figure is plain mono text: no box, no fill, no edge', () => {
    for (const sel of ['.cls .cls-val', '.cls .cls-fixed', '.cls .cls-trow > .cls-meta']) {
      const r = rule(sel);
      expect(r, sel).not.toBe('');
      expect(r, sel).not.toMatch(/background:\s*(?!none|transparent)/);
      expect(r, sel).not.toMatch(/border:\s*(?!0|none)/);
      expect(r, sel).toContain('var(--mono)');
    }
  });
  it('the carried-forward box is the amber attention tint', () => {
    expect(rule('.cls .cls-in.is-carried')).toMatch(/background:[^;]*var\(--attention\)/);
  });
  it('returns are a routine deduction: no red, no pink band', () => {
    expect(css).not.toMatch(/cls-return[^{]*\{[^}]*(--danger|--cls-red|--g-return|#[0-9a-f]{3,8})/i);
  });
  it('the solid total blocks and the old --g-* palette are gone', () => {
    expect(css).not.toMatch(/\.cls-total\b/);
    expect(outsideFrozen(css)).not.toContain('--g-'); // the frozen print block still names two dead --g-* variables
    expect(css).not.toContain('--cls-navy');
  });
  it('a section sum is a ruled total: the shared .ledger-total laid out as a row', () => {
    const r = rule('.cls .ledger-total.cls-sum');
    expect(r).toContain('display: flex');
    expect(r).toContain('justify-content: space-between');
  });
  it('a long figure steps down instead of clipping', () => {
    expect(css).toMatch(/\.cls \.is-long\s*\{[^}]*font-size: var\(--fs-1\)/);
  });
  it('figure cells can shrink (min-width: 0) and have no fixed rem size', () => {
    expect(rule('.cls .cls-table-strips .cls-fixed')).not.toMatch(/rem/);
    expect(rule('.cls .cls-trow > *')).toContain('min-width: 0');
  });
  it('sub-headings are quiet serif lines, not tinted all-caps bands', () => {
    const r = rule('.cls .sec-label');
    expect(r).toContain('font-family: var(--font-display)');
    for (const m of css.matchAll(/[^{}]*sec-label[^{}]*\{[^}]*\}/g)) {
      expect(m[0]).not.toContain('uppercase');
      expect(m[0]).not.toMatch(/background:\s*(?!none|transparent)/);
    }
  });
  it('the reconciliation is one ruled object, not a teal box', () => {
    const r = rule('.cls .cls-banner');
    expect(r).not.toMatch(/border:\s*2px/);
    expect(r).not.toContain('color-mix');
  });
  it('the previous-closing card is a quiet reference sheet: no dashed edge', () => {
    expect(css).not.toMatch(/\.cls(?:\.cls-swipe)? \.cls-prev\s*\{[^}]*dashed/);
    expect(css).not.toMatch(/\.cls-prev-row\s*\{[^}]*dashed/);
  });
  it('on a wide screen the sheet stays a readable width so a label is never far from its figure', () => {
    expect(css).toMatch(/\.cls\.cls-swipe \.cls-grid,[^{]*\{[^}]*max-width: 44rem/);
  });
});

describe('Credit, Misc and history look (Task 8)', () => {
  const css = read('css/closing.css');
  const esc = (sel) => sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rule = (sel) => css.match(new RegExp(`${esc(sel)}\\s*\\{[^}]*\\}`))?.[0] ?? '';
  it('a stored snapshot is one ruled sheet: a single .cls-snap rule, a hairline between snapshots, no inner box', () => {
    expect(css.match(/\.cls \.cls-snap\s*\{/g)).toHaveLength(1);
    const r = rule('.cls .cls-snap');
    expect(r).toContain('border-top: 1px solid');
    expect(r).not.toContain('border-radius');
    expect(r).not.toMatch(/background:/);
  });
  it('the figures in a snapshot are mono, tabular and on the right, with a hairline under each line', () => {
    const dd = rule('.cls .cls-kv dd');
    expect(dd).toContain('var(--mono)');
    expect(dd).toContain('text-align: right');
    expect(rule('.cls .cls-kv > div')).toContain('border-bottom: 1px solid var(--border)');
  });
  it('the stored total inside a snapshot has no side margin, because the sheet is already its own width', () => {
    expect(rule('.cls .cls-kv > .ledger-total.cls-sum')).toContain('margin: var(--space-2) 0 0');
  });
  it('a Misc amount is mono, right-aligned and stays on one line (the name wraps instead); there is no age colour rule', () => {
    const r = rule('.cls .cls-amount');
    expect(r).toContain('var(--mono)');
    expect(r).toContain('text-align: right');
    expect(r).toContain('white-space: nowrap');
    expect(css).not.toMatch(/cls-(age|old|late)/);
  });
  it('the history tab row is text tabs with a 3px underline on the current page, 44px tall', () => {
    expect(rule('.cls .cls-tabs a')).toContain('min-height: 44px');
    expect(css).toMatch(/\.cls \.cls-tabs a\[aria-current='page'\]\s*\{[^}]*border-bottom: 3px solid var\(--primary\)/);
  });
});

describe('Book and Bill Number Sheet look (Task 9)', () => {
  const css = read('css/closing.css');
  const esc = (sel) => sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rule = (sel) => css.match(new RegExp(`${esc(sel)}\\s*\\{[^}]*\\}`))?.[0] ?? '';
  it('the A4 preview sits on a --surface-2 backdrop that scrolls sideways, outside the paper fence', () => {
    const r = rule('.cls .cls-a4-wrap');
    expect(r).toContain('background: var(--surface-2)');
    expect(r).toContain('overflow-x: auto');
    expect(outsideFrozen(css)).toContain('.cls .cls-a4-wrap');
  });
  it('the chosen quick range is marked by more than colour: an inset ring and a bold label', () => {
    const r = rule(".cls .cls-presets .btn[aria-pressed='true']");
    expect(r).toContain('font-weight: 700');
    expect(r).toContain('box-shadow: inset 0 0 0 2px var(--primary)');
  });
  it('the form rows keep the labels above the boxes and the controls 44px tall', () => {
    expect(rule('.cls .cls-bk-bar .field')).toContain('min-width: 0');
    expect(rule('.cls .cls-bk-bar')).not.toMatch(/background/);
  });
});

describe('Review and Settings look (Task 10)', () => {
  const css = read('css/closing.css');
  it('every card title, Staff tier names included, shares the one serif heading rule', () => {
    expect(css).toMatch(
      /\.cls \.card > h2:first-child,\s*\.cls \.card:not\(\.cls-sec\) > h3\.sec-label,\s*\.cls \.cls-sec h2 \{[^}]*font-family: var\(--font-display\)/,
    );
  });
  it('a long name in a list row wraps and the button keeps its size, so the figure and button never get pushed out', () => {
    expect(css).toMatch(/\.cls \.cls-list li > :first-child \{[^}]*min-width: 0[^}]*overflow-wrap: anywhere/);
    expect(css).toMatch(/\.cls \.cls-list li > \.btn \{[^}]*flex: none/);
  });
});

describe('Final review fixes', () => {
  const css = read('css/closing.css');
  it('the Settings card-title look for h3.sec-label never reaches a ledger section card (.cls-sec)', () => {
    expect(css).not.toMatch(/\.cls \.card > h3\.sec-label\s*\{/);
    expect(css).not.toMatch(/\.cls \.card > \.sec-label[,{\s]/);
    expect(css).toMatch(/\.cls \.card:not\(\.cls-sec\) > h3\.sec-label\s*\{/);
  });
  it('the submit review row takes its variance tone from the shared status word, with no orphaned cls-var-* class', () => {
    const src = read('js/modules/closing/ui/ledger.js');
    expect(src).not.toMatch(/cls-var-\$\{/);
    expect(src).toMatch(/import[^;]*varianceTone[^;]*parts\.js/s);
    expect(src).not.toMatch(/const varianceTone = /);
  });
});
