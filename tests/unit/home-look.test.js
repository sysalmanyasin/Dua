import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// How Home looks, pinned as CSS text. css/home.css is a layered file (Home 3.0, then 4.0 overrides); the redesign rewrites it
// section by section so that every selector is defined once. Later tasks add their own describe blocks below.
export const css = readFileSync('css/home.css', 'utf8');

const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

// Splits CSS into its top-level rules (outside any at-rule block) as { selectors: string[], body: string }.
export function topLevelRules(text) {
  const src = stripComments(text);
  const rules = [];
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open === -1) break;
    const head = src.slice(i, open).trim();
    let depth = 0;
    let j = open;
    do {
      depth += src[j] === '{' ? 1 : src[j] === '}' ? -1 : 0;
      j += 1;
    } while (depth > 0 && j < src.length);
    if (!head.startsWith('@')) {
      rules.push({ selectors: head.split(',').map((s) => s.replace(/\s+/g, ' ').trim()), body: src.slice(open + 1, j - 1) });
    }
    i = j;
  }
  return rules;
}

// How many top-level rules (not inside @media or @keyframes) list exactly this selector.
export const ruleCount = (text, selector) => topLevelRules(text).filter((r) => r.selectors.includes(selector)).length;
// The declarations of every such rule, joined.
export const bodyOf = (text, selector) =>
  topLevelRules(text)
    .filter((r) => r.selectors.includes(selector))
    .map((r) => r.body)
    .join(';');

describe('ruleCount', () => {
  it('counts top-level rules for exactly one selector and ignores at-rule blocks', () => {
    const sample = '.a{x:1}.a{y:2}@media (min-width:1px){.a{z:3}}.b,.a{w:4}.x .a{v:5}';
    expect(ruleCount(sample, '.a')).toBe(3);
    expect(ruleCount(sample, '.x .a')).toBe(1);
    expect(ruleCount(sample, '.c')).toBe(0);
  });
  it('bodyOf joins the declarations of those rules', () => {
    expect(bodyOf('.a{x:1}/* c */.a{y:2}', '.a')).toBe('x:1;y:2');
  });
});

// Task 3: the page frame and the pieces every Home section shares.
describe('page frame and shared pieces', () => {
  it.each(['.home-top', '.home-section-head', '.home-count', '.home-skel', '.home-fold'])('%s is defined once', (selector) => {
    expect(ruleCount(css, selector)).toBe(1);
  });
  it('the header is ruled off with a double rule, like every module header', () => {
    expect(bodyOf(css, '.home-top')).toMatch(/border-bottom:\s*4px double var\(--control-border\)/);
  });
  it('the greeting is set in the display serif', () => {
    expect(bodyOf(css, '.home-top h1')).toMatch(/font-family:\s*var\(--font-display\)/);
  });
  it('has no eyebrow labels: neither the styles nor the markup', () => {
    expect(css).not.toContain('.home-kicker');
    for (const file of readdirSync('js/modules/home/ui')) {
      expect(readFileSync(`js/modules/home/ui/${file}`, 'utf8'), file).not.toContain('home-kicker');
    }
  });
  it('the count badge has an ok, a warning and a critical state on tokens', () => {
    for (const state of ['is-ok', 'is-warn', 'is-bad']) expect(ruleCount(css, `.home-count.${state}`), state).toBe(1);
    expect(bodyOf(css, '.home-count.is-bad')).toMatch(/var\(--danger\)/);
  });
  it('loading placeholders pulse in opacity (no gradient shimmer) and stand still when motion is reduced', () => {
    expect(css).toContain('@keyframes home-pulse');
    expect(css).not.toContain('home-shimmer');
    expect(bodyOf(css, '.home-skel')).toMatch(/animation:\s*home-pulse/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.home-skel\s*\{[^}]*animation:\s*none/);
  });
});

// Task 4: the sheet and takings. Home's own rules are scoped by .home-kpis (the bare .kpi/.kv are shared with Sales).
describe('the sheet and takings', () => {
  it.each(['.home-sheet', '.home-kpis .kpi', '.home-kpis .kv', '.home-kpis .kpfill'])('%s is defined once', (selector) => {
    expect(ruleCount(css, selector)).toBe(1);
  });
  it('a sheet with no section in it is not drawn (an empty frame would be noise)', () => {
    expect(bodyOf(css, '.home-sheet:not(:has(.home-section))')).toMatch(/display:\s*none/);
  });
  it('the day total is ruled like a register total: a hairline above, a double rule below', () => {
    const body = bodyOf(css, '.home-kpis .kpi-latest .kv');
    expect(body).toMatch(/border-top:\s*1px solid/);
    expect(body).toMatch(/border-bottom:\s*4px double/);
  });
  it('a long figure steps down one size', () => {
    expect(bodyOf(css, '.home-kpis .kv.is-long')).toMatch(/font-size:\s*var\(--fs-/);
  });
  it('the target bar is teal below 100% and green at 100%: no red or amber by percentage', () => {
    expect(css).not.toMatch(/\.kpfill\.(r|a)\b/);
    expect(bodyOf(css, '.home-kpis .kpfill')).toMatch(/background:\s*var\(--primary\)/);
    expect(bodyOf(css, '.home-kpis .kpfill.g')).toMatch(/background:\s*var\(--ok\)/);
  });
  it('no hero card is left: no ring, no rising animation, no hero colours', () => {
    expect(css).not.toMatch(/--h-hero|home-rise|\.kpi::after/);
  });
});

// The older responsive layer must not reach back into Home's takings: it squeezed them to two columns on a phone.
describe('Home takings are styled by home.css alone', () => {
  it('responsive-fixes.css has no .home-kpis rule', () => {
    const fixes = readFileSync(new URL('../../css/responsive-fixes.css', import.meta.url), 'utf8');
    expect(fixes).not.toMatch(/\.home-kpis/);
  });
});

describe('Home: closing summary and stock row', () => {
  for (const selector of ['.cs-grid', '.cs-cell', '.cs-value', '.home-stock', '.home-stock-chip'])
    it(`defines ${selector} once`, () => expect(ruleCount(css, selector)).toBe(1));
  it('sets the closing figures in the mono face', () => expect(bodyOf(css, '.cs-value')).toContain('var(--mono)'));
  it('has no coloured dots, shadows or radii above the token scale on the closing figures', () => {
    expect(css).not.toMatch(/\.cs-label::before/);
    expect(css).not.toMatch(/\.cs-cell:nth-child\((2|3|4|5)\)\s*\{/);
    expect(bodyOf(css, '.cs-grid')).not.toContain('box-shadow');
  });
});

describe('Home: Needs attention and the Action Centre', () => {
  const once = [
    '.home-priority-body',
    '.home-attention-list',
    '.home-attention-row',
    '.home-attention-dot',
    '.ops-status',
    '.ops-counts',
    '.ops-filters',
    '.ops-issue',
    '.ops-badge',
    '.ops-when',
  ];
  for (const selector of once) it(`defines ${selector} once`, () => expect(ruleCount(css, selector)).toBe(1));
  // .home-priority shares its panel rule with .home-fold, so on its own it may carry at most one rule (its marker is on > summary::before).
  it('has no second stand-alone .home-priority rule', () => expect(ruleCount(css, '.home-priority')).toBeLessThanOrEqual(1));

  it('lists issues as ledger rows: no left bar on a row, no tinted row', () => {
    for (const selector of ['.ops-issue', '.home-attention-row']) expect(bodyOf(css, selector), selector).not.toContain('border-left');
    const severity = topLevelRules(css).filter((r) => r.selectors.some((s) => /\.ops-sev-/.test(s)));
    expect(severity.length).toBeGreaterThan(0);
    for (const rule of severity) expect(rule.body, rule.selectors.join(',')).not.toContain('background');
  });
  it('writes the severity word in its status colour, and nothing else about the row', () => {
    expect(bodyOf(css, '.ops-sev-critical .ops-badge')).toContain('color: var(--danger)');
    expect(bodyOf(css, '.ops-sev-warning .ops-badge')).toContain('color: var(--attention-text)');
  });
  it('draws the marker as a square, not a dot', () => {
    expect(bodyOf(css, '.home-attention-dot')).not.toContain('border-radius: 50%');
    expect(bodyOf(css, '.home-attention-dot')).toContain('var(--attention)');
  });
  it('no longer uses the old per-area colours --h-bad and --h-stock', () => {
    expect(css).not.toMatch(/--h-bad|--h-stock/);
  });
});

describe('Home: business intelligence', () => {
  for (const selector of ['.bi-card', '.bi-grid', '.bi-periods', '.bi-big', '.bi-compare', '.bi-small', '.bi-trend'])
    it(`defines ${selector} once`, () => expect(ruleCount(css, selector)).toBe(1));
  it('has no coloured top edge on a card', () => expect(bodyOf(css, '.bi-card')).not.toMatch(/border-top/));
  it('sets the trend bars on a hairline baseline, in the primary colour', () => {
    expect(bodyOf(css, '.bi-trend')).toContain('border-bottom: 1px solid');
    expect(bodyOf(css, '.bi-trend rect')).toContain('fill: var(--primary)');
  });
  it('is three columns on a wide screen and one on a phone', () => {
    expect(bodyOf(css, '.bi-grid')).toContain('grid-template-columns: 1fr');
    expect(css).toMatch(/@media \(min-width: \d+px\) \{\s*\.bi-grid \{\s*grid-template-columns: repeat\(3,/);
  });
  it('styles the period choice with the small radius, selected by aria-pressed', () => {
    expect(bodyOf(css, '.bi-periods')).toContain('var(--r-1)');
    expect(css).toMatch(/\.bi-periods \.btn\[aria-pressed='true'\]/);
  });
  it('has no uppercase labels or letter-spacing on a card title', () => {
    expect(bodyOf(css, '.bi-card h3')).not.toMatch(/text-transform|letter-spacing/);
  });
});

describe('Home: messages, work snapshot, My tasks, Staff and team', () => {
  // These sections share Task Master's .tk-* and Inbox's .ib-* classes with their own pages, so Home only styles them by its own ids.
  const mentions = (rule) => rule.selectors.filter((s) => /\.(tk|ib)-/.test(s));
  it('scopes every .tk-/.ib- rule by #home-messages, #home-staff-work or #home-team', () => {
    for (const rule of topLevelRules(css))
      for (const selector of mentions(rule)) expect(selector, selector).toMatch(/^#home-(messages|staff-work|team)\b/);
  });
  it('keeps the team table within a 390 px phone', () => {
    const body = bodyOf(css, '#home-team .tk-table');
    const widths = [...body.matchAll(/min-width:\s*(\d+)px/g)].map((m) => Number(m[1]));
    for (const w of widths) expect(w).toBeLessThanOrEqual(320);
    expect(body).toContain('width: 100%');
  });
  it('sets the team figures right-aligned in the mono face', () => {
    const body = bodyOf(css, '#home-team .tk-table td');
    expect(body).toContain('text-align: right');
    expect(body).toContain('var(--mono)');
  });
  it('marks an unread message with a dot, not a bar', () => {
    expect(bodyOf(css, '#home-messages .ib-unread')).not.toContain('border-left');
    expect(bodyOf(css, '#home-messages .ib-unread::before')).toContain('border-radius: 50%');
    expect(bodyOf(css, '#home-messages .ib-unread::before')).toContain('var(--primary)');
  });
  it('lists My tasks as ledger rows: no card border, no left bar on an overdue one', () => {
    const row = bodyOf(css, '#home-staff-work .tk-card');
    expect(row).not.toContain('border-left');
    expect(row).toContain('border-top: 1px solid');
    expect(bodyOf(css, '#home-staff-work .tk-card.tk-overdue')).not.toContain('border-left');
  });
  it('colours the Overdue figure only through the existing bad state, and never the others', () => {
    expect(bodyOf(css, '#home-staff-work .tk-count.tk-bad strong')).toContain('var(--danger)');
  });
});

describe('Home: folds, favourites, quick search, and tokens only', () => {
  for (const selector of ['.home-chips', '.home-chip', '.home-unpin', '.qs-box', '.qs-input', '.qs-item', '.qs-list', '.qs-status'])
    it(`defines ${selector} once`, () => expect(ruleCount(css, selector)).toBe(1));
  it('declares no per-area --h- colour variables any more', () => {
    expect(css).not.toMatch(/--h-[a-z]+\s*:/);
    expect(css).not.toMatch(/var\(--h-/);
  });
  it('gives favourite chips the small radius, and folds and panels a serif heading', () => {
    expect(bodyOf(css, '.home-chip')).toContain('var(--r-1)');
    expect(bodyOf(css, '.home-fold > summary')).toContain('var(--font-display)');
  });
  it('sets quick search on the type scale and radius tokens, with no raw rem or px sizes on text', () => {
    for (const selector of ['.qs-input', '.qs-status', '.qs-figure b', '.qs-item-qty span, .qs-figure span'])
      expect(bodyOf(css, selector), selector).not.toMatch(/font-size:\s*[\d.]+(rem|px)/);
    expect(bodyOf(css, '.qs-input')).toContain('var(--r-2)');
  });
  it('has no leftover "Home 3.0" or "Home 4.0" layering', () => {
    expect(css).not.toMatch(/Home [34]\.0/);
  });
});

describe('Home: findings of the whole-branch review', () => {
  it('draws the target bar with a visible track, not only a pale fill behind the sheet', () => {
    expect(bodyOf(css, '.home-kpis .kpbar')).toContain('border: 1px solid var(--control-border)');
  });
});
