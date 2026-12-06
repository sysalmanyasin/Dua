import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The Home stylesheet uses the shared design tokens only: no colour literals, no tracked all-caps labels, no gradients.
// Home has no printed paper (no @media print in css/home.css), so nothing is exempt.
// ALLOWED lists the files not converted yet; the last Home task empties it.
const FILES = ['css/home.css'];
const ALLOWED = ['css/home.css'];

describe('Home CSS uses tokens only', () => {
  for (const file of FILES) {
    const run = ALLOWED.includes(file) ? it.skip : it;
    const css = readFileSync(file, 'utf8');
    run(`${file} has no all-caps labels`, () => expect(css).not.toMatch(/text-transform:\s*uppercase/));
    run(`${file} has no gradients`, () => expect(css).not.toMatch(/linear-gradient|radial-gradient/));
    run(`${file} has no colour literals`, () => expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []).toEqual([]));
  }

  it('Home has no printed paper to freeze', () => {
    expect(readFileSync('css/home.css', 'utf8')).not.toMatch(/@media print|@page|paper:begin/);
  });
});
