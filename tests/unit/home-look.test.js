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
