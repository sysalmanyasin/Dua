import { readFileSync } from 'node:fs';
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
